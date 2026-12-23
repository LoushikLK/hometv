package backend

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// BuildStreamProxyURL creates a tokenized loopback URL for proxying IPTV / HLS streams (bypassing CORS).
func (ms *MediaServer) BuildStreamProxyURL(rawStreamURL string) string {
	info := ms.Info()
	if info.BaseURL == "" || rawStreamURL == "" {
		return ""
	}
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("url", rawStreamURL)
	return info.BaseURL + "/stream-proxy?" + q.Encode()
}

// BuildTranscodeURL creates a tokenized URL for ffmpeg on-the-fly MP4 remux/transcoding.
func (ms *MediaServer) BuildTranscodeURL(path string, startSec float64) string {
	info := ms.Info()
	if info.BaseURL == "" || path == "" {
		return ""
	}
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("path", path)
	if startSec > 0 {
		q.Set("start", fmt.Sprintf("%.1f", startSec))
	}
	return info.BaseURL + "/media-transcode?" + q.Encode()
}

// BuildImageViewURL creates a tokenized URL that transparently converts HEIC/TIFF/etc. for WebView display.
func (ms *MediaServer) BuildImageViewURL(path string) string {
	info := ms.Info()
	if info.BaseURL == "" || path == "" {
		return ""
	}
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("path", path)
	return info.BaseURL + "/image-view?" + q.Encode()
}

var streamProxyClient = &http.Client{
	Timeout: 0, // streaming responses must not time out mid-playback
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 8 {
			return errors.New("too many redirects")
		}
		return nil
	},
}

func (ms *MediaServer) handleStreamProxy(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Headers", "Range, Origin, Accept, Content-Type")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.URL.Query().Get("token") != ms.token {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	rawTarget := strings.TrimSpace(r.URL.Query().Get("url"))
	if rawTarget == "" {
		http.Error(w, "missing url", http.StatusBadRequest)
		return
	}
	targetURL, err := url.Parse(rawTarget)
	if err != nil || (targetURL.Scheme != "http" && targetURL.Scheme != "https") {
		http.Error(w, "invalid stream url", http.StatusBadRequest)
		return
	}

	reqCtx, cancel := context.WithCancel(r.Context())
	defer cancel()
	upReq, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL.String(), nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	upReq.Header.Set("User-Agent", "VLC/3.0.20 LibVLC/3.0.20")
	if rng := r.Header.Get("Range"); rng != "" {
		upReq.Header.Set("Range", rng)
	}

	resp, err := streamProxyClient.Do(upReq)
	if err != nil {
		http.Error(w, "upstream stream failed: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	finalURL := resp.Request.URL
	if finalURL == nil {
		finalURL = targetURL
	}
	isM3U8 := strings.Contains(ct, "mpegurl") || strings.Contains(strings.ToLower(finalURL.Path), ".m3u8")

	if isM3U8 {
		body, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
		if err != nil {
			http.Error(w, "failed to read playlist", http.StatusBadGateway)
			return
		}
		rewritten := rewriteM3U8Playlist(string(body), finalURL, ms.token, ms.Info().BaseURL)
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(resp.StatusCode)
		_, _ = io.WriteString(w, rewritten)
		return
	}

	if origCT := resp.Header.Get("Content-Type"); origCT != "" {
		w.Header().Set("Content-Type", origCT)
	}
	if cl := resp.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := resp.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	if ar := resp.Header.Get("Accept-Ranges"); ar != "" {
		w.Header().Set("Accept-Ranges", ar)
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func rewriteM3U8Playlist(playlist string, baseURL *url.URL, token, proxyBase string) string {
	var out strings.Builder
	scanner := bufio.NewScanner(strings.NewReader(playlist))
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)

	proxyFor := func(ref string) string {
		ref = strings.TrimSpace(ref)
		if ref == "" {
			return ref
		}
		parsed, err := url.Parse(ref)
		if err != nil {
			return ref
		}
		resolved := baseURL.ResolveReference(parsed)
		if resolved.Scheme != "http" && resolved.Scheme != "https" {
			return ref
		}
		q := url.Values{}
		q.Set("token", token)
		q.Set("url", resolved.String())
		return proxyBase + "/stream-proxy?" + q.Encode()
	}

	for scanner.Scan() {
		line := scanner.Text()
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			out.WriteString("\n")
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			// Rewrite URI="..." attributes inside tags like #EXT-X-KEY or #EXT-X-MAP
			if idx := strings.Index(line, `URI="`); idx >= 0 {
				start := idx + len(`URI="`)
				if end := strings.Index(line[start:], `"`); end >= 0 {
					uriVal := line[start : start+end]
					line = line[:start] + proxyFor(uriVal) + line[start+end:]
				}
			}
			out.WriteString(line)
			out.WriteString("\n")
			continue
		}
		out.WriteString(proxyFor(trimmed))
		out.WriteString("\n")
	}
	return out.String()
}

// handleMediaTranscode remuxes/transcodes local video/audio on the fly via ffmpeg into fragmented MP4.
func (ms *MediaServer) handleMediaTranscode(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	p, code, msg := ms.authorize(r)
	if code != 0 {
		http.Error(w, msg, code)
		return
	}
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		http.Error(w, "ffmpeg not installed", http.StatusNotImplemented)
		return
	}

	startStr := strings.TrimSpace(r.URL.Query().Get("start"))
	mode := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("mode")))

	args := []string{"-hide_banner", "-loglevel", "error"}
	if startStr != "" && startStr != "0" {
		args = append(args, "-ss", startStr)
	}
	args = append(args, "-i", p)

	if mode == "copy" {
		args = append(args,
			"-map", "0:v:0?", "-map", "0:a:0?",
			"-c:v", "copy",
			"-c:a", "aac", "-ac", "2", "-b:a", "192k",
		)
	} else {
		// Full compatible H.264 + AAC transcode for MKV/HEVC/AVI/DTS/AC3
		args = append(args,
			"-map", "0:v:0?", "-map", "0:a:0?",
			"-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "23", "-pix_fmt", "yuv420p",
			"-c:a", "aac", "-ac", "2", "-b:a", "192k",
		)
	}

	args = append(args,
		"-movflags", "frag_keyframe+empty_moov+default_base_moof",
		"-f", "mp4",
		"pipe:1",
	)

	cmd := exec.CommandContext(r.Context(), ffmpeg, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := cmd.Start(); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "video/mp4")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, stdout)
	_ = cmd.Wait()
}

// handleImageView serves browser-native images directly, or converts HEIC/TIFF/RAW/etc. to JPEG.
func (ms *MediaServer) handleImageView(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	p, code, msg := ms.authorize(r)
	if code != 0 {
		http.Error(w, msg, code)
		return
	}
	ext := strings.ToLower(filepath.Ext(p))
	if isBrowserNativeImageExt(ext) && ext != ".avif" {
		ms.handleMedia(w, r)
		return
	}

	tctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()

	tmpFile, err := os.CreateTemp("", "hometv-imgview-*.jpg")
	if err != nil {
		ms.handleMedia(w, r)
		return
	}
	tmpPath := tmpFile.Name()
	_ = tmpFile.Close()
	defer os.Remove(tmpPath)

	converted := false
	if runtime.GOOS == "darwin" {
		if sips, err := exec.LookPath("sips"); err == nil {
			if err := exec.CommandContext(tctx, sips, "-s", "format", "jpeg", "-s", "formatOptions", "90", p, "--out", tmpPath).Run(); err == nil {
				if fi, statErr := os.Stat(tmpPath); statErr == nil && fi.Size() > 0 {
					converted = true
				}
			}
		}
	}
	if !converted {
		if ffmpeg, err := exec.LookPath("ffmpeg"); err == nil {
			if err := exec.CommandContext(tctx, ffmpeg, "-y", "-v", "error", "-i", p, "-frames:v", "1", "-q:v", "2", tmpPath).Run(); err == nil {
				if fi, statErr := os.Stat(tmpPath); statErr == nil && fi.Size() > 0 {
					converted = true
				}
			}
		}
	}

	if !converted {
		ms.handleMedia(w, r)
		return
	}
	f, err := os.Open(tmpPath)
	if err != nil {
		ms.handleMedia(w, r)
		return
	}
	defer f.Close()
	fi, _ := f.Stat()
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	http.ServeContent(w, r, filepath.Base(p)+".jpg", fi.ModTime(), f)
}

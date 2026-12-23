package backend

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

// MediaServerInfo describes the loopback media server connection details for the frontend.
type MediaServerInfo struct {
	BaseURL string `json:"baseUrl"`
	Token   string `json:"token"`
}

// MediaServer serves local video, audio, image, and subtitle files over 127.0.0.1 with Range support.
type MediaServer struct {
	mu       sync.Mutex
	listener net.Listener
	server   *http.Server
	baseURL  string
	token    string
	fm       *FileManager
	imgCache *ImageCacheManager
	thumbs   *ThumbCache
}

// AttachImageCache connects the local TMDB image cache to serve cached artwork offline.
func (ms *MediaServer) AttachImageCache(imgCache *ImageCacheManager) {
	ms.mu.Lock()
	defer ms.mu.Unlock()
	ms.imgCache = imgCache
}

// BuildTMDBImageURL creates a tokenized loopback URL for a cached (or lazily downloaded) TMDB image.
func (ms *MediaServer) BuildTMDBImageURL(imageType, size, tmdbPath string) string {
	if tmdbPath == "" {
		return ""
	}
	info := ms.Info()
	if info.BaseURL == "" {
		return ""
	}
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("type", imageType)
	q.Set("size", size)
	q.Set("path", tmdbPath)
	return info.BaseURL + "/tmdb-image?" + q.Encode()
}

// NewMediaServer creates a MediaServer validated against the provided FileManager.
func NewMediaServer(fm *FileManager) (*MediaServer, error) {
	rawToken := make([]byte, 24)
	if _, err := rand.Read(rawToken); err != nil {
		return nil, err
	}
	return &MediaServer{
		token:  hex.EncodeToString(rawToken),
		fm:     fm,
		thumbs: NewThumbCache(""),
	}, nil
}

// Start binds to an ephemeral loopback port and begins serving requests.
func (ms *MediaServer) Start() error {
	ms.mu.Lock()
	defer ms.mu.Unlock()
	if ms.listener != nil {
		return nil
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/media", ms.handleMedia)
	mux.HandleFunc("/thumb", ms.handleThumb)
	mux.HandleFunc("/stream-proxy", ms.handleStreamProxy)
	mux.HandleFunc("/media-transcode", ms.handleMediaTranscode)
	mux.HandleFunc("/image-view", ms.handleImageView)
	mux.HandleFunc("/subtitle", ms.handleSubtitle)
	mux.HandleFunc("/tmdb-image", ms.handleTMDBImage)

	ms.listener = ln
	ms.baseURL = "http://" + ln.Addr().String()
	ms.server = &http.Server{Handler: mux}

	go func() {
		_ = ms.server.Serve(ln)
	}()
	return nil
}

// Close shuts down the loopback media server cleanly.
func (ms *MediaServer) Close() error {
	ms.mu.Lock()
	defer ms.mu.Unlock()
	if ms.server != nil {
		err := ms.server.Close()
		ms.server = nil
		ms.listener = nil
		return err
	}
	return nil
}

// Info returns the base URL and session token.
func (ms *MediaServer) Info() MediaServerInfo {
	ms.mu.Lock()
	defer ms.mu.Unlock()
	return MediaServerInfo{
		BaseURL: ms.baseURL,
		Token:   ms.token,
	}
}

// BuildMediaURL creates a tokenized URL for streaming a local media file.
func (ms *MediaServer) BuildMediaURL(path string) string {
	info := ms.Info()
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("path", path)
	return info.BaseURL + "/media?" + q.Encode()
}

// BuildThumbURL creates a tokenized URL for serving a cached thumbnail preview.
func (ms *MediaServer) BuildThumbURL(path string) string {
	info := ms.Info()
	if info.BaseURL == "" || path == "" {
		return ""
	}
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("path", path)
	return info.BaseURL + "/thumb?" + q.Encode()
}

// BuildSubtitleURL creates a tokenized URL for serving .vtt or converted .srt subtitles.
func (ms *MediaServer) BuildSubtitleURL(path string) string {
	info := ms.Info()
	q := url.Values{}
	q.Set("token", info.Token)
	q.Set("path", path)
	return info.BaseURL + "/subtitle?" + q.Encode()
}

func (ms *MediaServer) authorize(r *http.Request) (string, int, string) {
	if r.URL.Query().Get("token") != ms.token {
		return "", http.StatusForbidden, "forbidden"
	}
	rawPath := r.URL.Query().Get("path")
	if rawPath == "" {
		return "", http.StatusBadRequest, "missing path"
	}
	validated, err := ms.fm.ValidatePath(rawPath, false)
	if err != nil {
		return "", http.StatusForbidden, err.Error()
	}
	return validated, 0, ""
}

func (ms *MediaServer) handleMedia(w http.ResponseWriter, r *http.Request) {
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

	f, err := os.Open(p)
	if err != nil {
		http.Error(w, "file not found", http.StatusNotFound)
		return
	}
	defer f.Close()

	fi, err := f.Stat()
	if err != nil || fi.IsDir() {
		http.Error(w, "invalid file", http.StatusBadRequest)
		return
	}

	ext := strings.ToLower(filepath.Ext(p))
	w.Header().Set("Content-Type", guessMime(fi.Name(), ext))
	w.Header().Set("Accept-Ranges", "bytes")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, fi.Name(), fi.ModTime(), f)
}

func (ms *MediaServer) handleThumb(w http.ResponseWriter, r *http.Request) {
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
	if ms.thumbs == nil {
		ms.thumbs = NewThumbCache("")
	}
	thumbPath, mimeType, err := ms.thumbs.GetOrCreate(r.Context(), p)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	f, err := os.Open(thumbPath)
	if err != nil {
		http.Error(w, "thumbnail not found", http.StatusNotFound)
		return
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil || fi.IsDir() {
		http.Error(w, "invalid thumbnail", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	http.ServeContent(w, r, fi.Name(), fi.ModTime(), f)
}

func (ms *MediaServer) handleSubtitle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	p, code, msg := ms.authorize(r)
	if code != 0 {
		http.Error(w, msg, code)
		return
	}

	data, err := os.ReadFile(p)
	if err != nil {
		http.Error(w, "subtitle not found", http.StatusNotFound)
		return
	}

	ext := strings.ToLower(filepath.Ext(p))
	w.Header().Set("Content-Type", "text/vtt; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if ext == ".vtt" {
		_, _ = w.Write(data)
		return
	}
	_, _ = w.Write([]byte(ConvertSRTToVTT(string(data))))
}

func (ms *MediaServer) handleTMDBImage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if r.URL.Query().Get("token") != ms.token {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	ms.mu.Lock()
	imgCache := ms.imgCache
	ms.mu.Unlock()
	if imgCache == nil {
		http.Error(w, "image cache unavailable", http.StatusServiceUnavailable)
		return
	}
	imgType := r.URL.Query().Get("type")
	size := r.URL.Query().Get("size")
	tmdbPath := r.URL.Query().Get("path")
	if imgType == "" || size == "" || tmdbPath == "" {
		http.Error(w, "missing image parameters", http.StatusBadRequest)
		return
	}

	key := ImageCacheKey(imgType, size, tmdbPath)
	localPath, err := imgCache.GetLocalPath(r.Context(), key)
	if err != nil {
		localPath, err = imgCache.DownloadNow(r.Context(), imgType, size, tmdbPath)
		if err != nil {
			http.Error(w, "image unavailable", http.StatusNotFound)
			return
		}
	}

	f, err := os.Open(localPath)
	if err != nil {
		http.Error(w, "image missing", http.StatusNotFound)
		return
	}
	defer f.Close()

	fi, err := f.Stat()
	if err != nil || fi.IsDir() {
		http.Error(w, "invalid image", http.StatusBadRequest)
		return
	}
	ext := strings.ToLower(filepath.Ext(localPath))
	w.Header().Set("Content-Type", guessMime(fi.Name(), ext))
	w.Header().Set("Cache-Control", "public, max-age=2592000, immutable")
	http.ServeContent(w, r, fi.Name(), fi.ModTime(), f)
}

var srtTimeRe = regexp.MustCompile(`(\d{2}:\d{2}:\d{2}),(\d{3})`)

// ConvertSRTToVTT converts SubRip (.srt) text into valid WebVTT (.vtt) format.
func ConvertSRTToVTT(srt string) string {
	// Strip UTF-8 BOM if present and normalize line endings
	clean := strings.TrimPrefix(srt, "\uFEFF")
	clean = strings.ReplaceAll(clean, "\r\n", "\n")
	clean = strings.ReplaceAll(clean, "\r", "\n")
	clean = srtTimeRe.ReplaceAllString(clean, "$1.$2")
	return fmt.Sprintf("WEBVTT\n\n%s\n", strings.TrimSpace(clean))
}

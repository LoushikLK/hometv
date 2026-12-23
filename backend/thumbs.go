package backend

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

var coverFileCandidates = []string{
	"cover.jpg", "cover.jpeg", "cover.png", "cover.webp",
	"folder.jpg", "folder.jpeg", "folder.png", "folder.webp",
	"poster.jpg", "poster.jpeg", "poster.png", "poster.webp",
	"album.jpg", "album.jpeg", "album.png", "album.webp",
	"front.jpg", "front.jpeg", "front.png", "front.webp",
}

// ThumbCache generates and caches lightweight thumbnails for local images, videos, audio, and folders.
type ThumbCache struct {
	dir  string
	mu   sync.Mutex
	miss map[string]time.Time
}

// NewThumbCache initializes a disk-backed thumbnail cache.
func NewThumbCache(dir string) *ThumbCache {
	if dir == "" {
		if base, err := os.UserCacheDir(); err == nil && base != "" {
			dir = filepath.Join(base, "hometv", "thumbs")
		} else {
			dir = filepath.Join(os.TempDir(), "hometv-thumbs")
		}
	}
	_ = os.MkdirAll(dir, 0o755)
	return &ThumbCache{
		dir:  dir,
		miss: make(map[string]time.Time),
	}
}

func thumbKey(p string, fi os.FileInfo) string {
	raw := fmt.Sprintf("v1|%s|%d|%d", filepath.Clean(p), fi.Size(), fi.ModTime().UnixNano())
	sum := sha1.Sum([]byte(raw))
	return hex.EncodeToString(sum[:12])
}

func (tc *ThumbCache) isRecentMiss(key string) bool {
	tc.mu.Lock()
	defer tc.mu.Unlock()
	t, ok := tc.miss[key]
	if !ok {
		return false
	}
	if time.Since(t) > 2*time.Minute {
		delete(tc.miss, key)
		return false
	}
	return true
}

func (tc *ThumbCache) markMiss(key string) {
	tc.mu.Lock()
	defer tc.mu.Unlock()
	tc.miss[key] = time.Now()
}

// GetOrCreate returns the path and MIME type of a thumbnail image for targetPath.
func (tc *ThumbCache) GetOrCreate(ctx context.Context, targetPath string) (string, string, error) {
	fi, err := os.Stat(targetPath)
	if err != nil {
		return "", "", err
	}

	if fi.IsDir() {
		cover := findFolderCoverImage(targetPath, true)
		if cover == "" {
			return "", "", errors.New("no cover image in folder")
		}
		return tc.GetOrCreate(ctx, cover)
	}

	ext := strings.ToLower(filepath.Ext(targetPath))
	cat := ClassifyExtension(ext)
	key := thumbKey(targetPath, fi)
	cachedJPG := filepath.Join(tc.dir, key+".jpg")
	cachedPNG := filepath.Join(tc.dir, key+".png")

	if _, err := os.Stat(cachedJPG); err == nil {
		return cachedJPG, "image/jpeg", nil
	}
	if _, err := os.Stat(cachedPNG); err == nil {
		return cachedPNG, "image/png", nil
	}
	if tc.isRecentMiss(key) {
		return "", "", errors.New("no thumbnail available")
	}

	switch cat {
	case CatImage:
		if ext == ".svg" {
			return targetPath, "image/svg+xml", nil
		}
		if fi.Size() <= 180*1024 && isBrowserNativeImageExt(ext) {
			return targetPath, guessMime(fi.Name(), ext), nil
		}
		if err := generateImageThumb(ctx, targetPath, cachedJPG); err == nil {
			return cachedJPG, "image/jpeg", nil
		}
		if isBrowserNativeImageExt(ext) {
			return targetPath, guessMime(fi.Name(), ext), nil
		}
		tc.markMiss(key)
		return "", "", errors.New("failed to generate image thumbnail")

	case CatVideo:
		if sidecar := findSidecarImage(targetPath); sidecar != "" {
			return tc.GetOrCreate(ctx, sidecar)
		}
		if err := generateVideoThumb(ctx, targetPath, cachedJPG, cachedPNG); err == nil {
			if _, statErr := os.Stat(cachedJPG); statErr == nil {
				return cachedJPG, "image/jpeg", nil
			}
			if _, statErr := os.Stat(cachedPNG); statErr == nil {
				return cachedPNG, "image/png", nil
			}
		}
		tc.markMiss(key)
		return "", "", errors.New("no video thumbnail available")

	case CatAudio:
		if sidecar := findSidecarImage(targetPath); sidecar != "" {
			return tc.GetOrCreate(ctx, sidecar)
		}
		if cover := findFolderCoverImage(filepath.Dir(targetPath), false); cover != "" {
			return tc.GetOrCreate(ctx, cover)
		}
		if err := generateAudioCoverThumb(ctx, targetPath, cachedJPG); err == nil {
			return cachedJPG, "image/jpeg", nil
		}
		tc.markMiss(key)
		return "", "", errors.New("no audio cover available")

	default:
		tc.markMiss(key)
		return "", "", errors.New("unsupported thumbnail category")
	}
}

func isBrowserNativeImageExt(ext string) bool {
	switch strings.ToLower(ext) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg", ".avif":
		return true
	default:
		return false
	}
}

func findSidecarImage(mediaPath string) string {
	dir := filepath.Dir(mediaPath)
	base := strings.TrimSuffix(filepath.Base(mediaPath), filepath.Ext(mediaPath))
	candidates := []string{
		base + ".jpg", base + ".jpeg", base + ".png", base + ".webp",
		base + "-poster.jpg", base + "-poster.png",
		base + "-thumb.jpg", base + "-thumb.png",
		base + "-cover.jpg", base + "-cover.png",
	}
	for _, name := range candidates {
		full := filepath.Join(dir, name)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			return full
		}
	}
	return ""
}

func findFolderCoverImage(dir string, allowFirstImage bool) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	nameMap := make(map[string]string, len(entries))
	firstImage := ""
	for _, e := range entries {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		lower := strings.ToLower(e.Name())
		nameMap[lower] = filepath.Join(dir, e.Name())
		if allowFirstImage && firstImage == "" && ClassifyExtension(filepath.Ext(lower)) == CatImage {
			firstImage = filepath.Join(dir, e.Name())
		}
	}
	for _, cand := range coverFileCandidates {
		if full, ok := nameMap[cand]; ok {
			return full
		}
	}
	return firstImage
}

func generateImageThumb(ctx context.Context, src, dstJPG string) error {
	tctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	tmp := strings.TrimSuffix(dstJPG, ".jpg") + ".tmp.jpg"
	defer os.Remove(tmp)

	if runtime.GOOS == "darwin" {
		if sips, err := exec.LookPath("sips"); err == nil {
			cmd := exec.CommandContext(tctx, sips, "-s", "format", "jpeg", "-s", "formatOptions", "82", "-Z", "420", src, "--out", tmp)
			if err := cmd.Run(); err == nil {
				if info, statErr := os.Stat(tmp); statErr == nil && info.Size() > 0 {
					return os.Rename(tmp, dstJPG)
				}
			}
		}
	}

	if ffmpeg, err := exec.LookPath("ffmpeg"); err == nil {
		cmd := exec.CommandContext(tctx, ffmpeg, "-y", "-v", "error", "-i", src, "-vf", "scale=420:-2:force_original_aspect_ratio=decrease", "-frames:v", "1", "-q:v", "4", tmp)
		if err := cmd.Run(); err == nil {
			if info, statErr := os.Stat(tmp); statErr == nil && info.Size() > 0 {
				return os.Rename(tmp, dstJPG)
			}
		}
	}

	return errors.New("no image thumbnailer available")
}

func generateVideoThumb(ctx context.Context, src, dstJPG, dstPNG string) error {
	tctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()

	if ffmpeg, err := exec.LookPath("ffmpeg"); err == nil {
		tmp := strings.TrimSuffix(dstJPG, ".jpg") + ".tmp.jpg"
		defer os.Remove(tmp)
		for _, seek := range []string{"00:00:02", "00:00:00"} {
			cmd := exec.CommandContext(tctx, ffmpeg, "-y", "-v", "error", "-ss", seek, "-i", src, "-vf", "scale=420:-2:force_original_aspect_ratio=decrease", "-frames:v", "1", "-q:v", "5", tmp)
			if err := cmd.Run(); err == nil {
				if info, statErr := os.Stat(tmp); statErr == nil && info.Size() > 0 {
					return os.Rename(tmp, dstJPG)
				}
			}
		}
	}

	if runtime.GOOS == "darwin" {
		if ql, err := exec.LookPath("qlmanage"); err == nil {
			tmpDir, err := os.MkdirTemp("", "hometv-ql-*")
			if err == nil {
				defer os.RemoveAll(tmpDir)
				cmd := exec.CommandContext(tctx, ql, "-t", "-s", "420", "-o", tmpDir, src)
				if err := cmd.Run(); err == nil {
					matches, _ := filepath.Glob(filepath.Join(tmpDir, "*.png"))
					if len(matches) > 0 {
						data, readErr := os.ReadFile(matches[0])
						if readErr == nil && len(data) > 0 {
							return os.WriteFile(dstPNG, data, 0o644)
						}
					}
				}
			}
		}
	}

	return errors.New("no video thumbnailer available")
}

func generateAudioCoverThumb(ctx context.Context, src, dstJPG string) error {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		return err
	}
	tctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	tmp := strings.TrimSuffix(dstJPG, ".jpg") + ".tmp.jpg"
	defer os.Remove(tmp)
	cmd := exec.CommandContext(tctx, ffmpeg, "-y", "-v", "error", "-i", src, "-an", "-vcodec", "mjpeg", "-vf", "scale=420:-2:force_original_aspect_ratio=decrease", "-frames:v", "1", tmp)
	if err := cmd.Run(); err != nil {
		return err
	}
	if info, statErr := os.Stat(tmp); statErr == nil && info.Size() > 0 {
		return os.Rename(tmp, dstJPG)
	}
	return errors.New("no embedded cover art")
}

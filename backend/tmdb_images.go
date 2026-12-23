package backend

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// ImageCacheManager downloads, stores, serves, prefetches, and LRU-evicts TMDB artwork locally.
type ImageCacheManager struct {
	mu           sync.Mutex
	store        *DiscoveryStore
	baseDir      string
	imageBaseURL string
	maxBytes     int64
	ttlSeconds   int64
	concurrency  int
	httpClient   *http.Client

	inFlight map[string]bool
	queue    chan imageJob
	highQ    chan imageJob
	ctx      context.Context
	cancel   context.CancelFunc
	wg       sync.WaitGroup
}

type imageJob struct {
	key       string
	imageType string
	size      string
	tmdbPath  string
}

// NewImageCacheManager creates the local cache directory layout and starts bounded download workers.
func NewImageCacheManager(store *DiscoveryStore, cacheDir string, settings DiscoverySettings) (*ImageCacheManager, error) {
	if store == nil {
		return nil, errors.New("discovery store is required")
	}
	subdirs := []string{"posters", "backdrops", "logos", "providers", "profiles"}
	for _, sd := range subdirs {
		if err := os.MkdirAll(filepath.Join(cacheDir, sd), 0o750); err != nil {
			return nil, err
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	concurrency := settings.ImageConcurrency
	if concurrency < 1 {
		concurrency = 4
	}
	if concurrency > 12 {
		concurrency = 12
	}
	maxMB := settings.MaxImageCacheMB
	if maxMB < 64 {
		maxMB = 512
	}
	ttl := settings.TTLs.ImageSeconds
	if ttl <= 0 {
		ttl = 30 * 24 * 3600
	}
	imgBase := strings.TrimRight(settings.ImageBaseURL, "/")
	if imgBase == "" {
		imgBase = DefaultTMDBImageBaseURL
	}

	m := &ImageCacheManager{
		store:        store,
		baseDir:      cacheDir,
		imageBaseURL: imgBase,
		maxBytes:     int64(maxMB) * 1024 * 1024,
		ttlSeconds:   ttl,
		concurrency:  concurrency,
		httpClient:   &http.Client{Timeout: 15 * time.Second},
		inFlight:     map[string]bool{},
		queue:        make(chan imageJob, 256),
		highQ:        make(chan imageJob, 64),
		ctx:          ctx,
		cancel:       cancel,
	}

	for i := 0; i < m.concurrency; i++ {
		m.wg.Add(1)
		go m.worker()
	}
	return m, nil
}

// UpdateConfig refreshes mutable image cache settings safely.
func (m *ImageCacheManager) UpdateConfig(settings DiscoverySettings) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if settings.ImageBaseURL != "" {
		m.imageBaseURL = strings.TrimRight(settings.ImageBaseURL, "/")
	}
	if settings.MaxImageCacheMB >= 64 {
		m.maxBytes = int64(settings.MaxImageCacheMB) * 1024 * 1024
	}
	if settings.TTLs.ImageSeconds > 0 {
		m.ttlSeconds = settings.TTLs.ImageSeconds
	}
}

// BaseDir returns the local root directory for cached images.
func (m *ImageCacheManager) BaseDir() string {
	return m.baseDir
}

// MaxBytes returns the configured LRU cache ceiling in bytes.
func (m *ImageCacheManager) MaxBytes() int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.maxBytes
}

// Close stops background download workers cleanly.
func (m *ImageCacheManager) Close() {
	m.cancel()
	m.wg.Wait()
}

// ImageCacheKey generates a deterministic key for a TMDB image asset.
func ImageCacheKey(imageType, size, tmdbPath string) string {
	cleanPath := strings.TrimSpace(tmdbPath)
	if !strings.HasPrefix(cleanPath, "/") {
		cleanPath = "/" + cleanPath
	}
	sum := sha256.Sum256([]byte(imageType + "|" + size + "|" + cleanPath))
	return fmt.Sprintf("%s_%s_%s", imageType, size, hex.EncodeToString(sum[:12]))
}

// BuildRemoteURL builds a full TMDB image CDN URL.
func (m *ImageCacheManager) BuildRemoteURL(size, tmdbPath string) string {
	if tmdbPath == "" {
		return ""
	}
	if strings.HasPrefix(tmdbPath, "http://") || strings.HasPrefix(tmdbPath, "https://") {
		return tmdbPath
	}
	clean := tmdbPath
	if !strings.HasPrefix(clean, "/") {
		clean = "/" + clean
	}
	m.mu.Lock()
	base := m.imageBaseURL
	m.mu.Unlock()
	return fmt.Sprintf("%s/%s%s", base, size, clean)
}

func (m *ImageCacheManager) targetDir(imageType string) string {
	switch imageType {
	case "poster", "posters":
		return "posters"
	case "backdrop", "backdrops":
		return "backdrops"
	case "logo", "logos":
		return "logos"
	case "provider", "providers":
		return "providers"
	case "profile", "profiles":
		return "profiles"
	default:
		return "posters"
	}
}

// GetLocalPath returns an existing cached image file path if valid, otherwise ErrCacheMiss.
func (m *ImageCacheManager) GetLocalPath(ctx context.Context, imageKey string) (string, error) {
	entry, err := m.store.GetImageCache(ctx, imageKey)
	if err != nil {
		return "", err
	}
	if entry.LocalPath == "" {
		return "", ErrCacheMiss
	}
	info, err := os.Stat(entry.LocalPath)
	if err != nil || info.Size() == 0 {
		_ = m.store.DeleteImageCache(ctx, imageKey)
		return "", ErrCacheMiss
	}
	return entry.LocalPath, nil
}

// EnsureQueued schedules a background download if the image is not already cached or in flight.
func (m *ImageCacheManager) EnsureQueued(imageType, size, tmdbPath string, highPriority bool) string {
	if strings.TrimSpace(tmdbPath) == "" {
		return ""
	}
	key := ImageCacheKey(imageType, size, tmdbPath)

	// Fast hit check without blocking workers unnecessarily
	if entry, err := m.store.GetImageCache(m.ctx, key); err == nil {
		if info, statErr := os.Stat(entry.LocalPath); statErr == nil && info.Size() > 0 {
			return key
		}
	}

	m.mu.Lock()
	if m.inFlight[key] {
		m.mu.Unlock()
		return key
	}
	m.inFlight[key] = true
	m.mu.Unlock()

	job := imageJob{key: key, imageType: imageType, size: size, tmdbPath: tmdbPath}
	if highPriority {
		select {
		case m.highQ <- job:
			return key
		default:
		}
	}
	select {
	case m.queue <- job:
	default:
		m.mu.Lock()
		delete(m.inFlight, key)
		m.mu.Unlock()
	}
	return key
}

// DownloadNow downloads an image synchronously with retry & backoff (used by loopback handler & tests).
func (m *ImageCacheManager) DownloadNow(ctx context.Context, imageType, size, tmdbPath string) (string, error) {
	if strings.TrimSpace(tmdbPath) == "" {
		return "", errors.New("empty tmdb image path")
	}
	key := ImageCacheKey(imageType, size, tmdbPath)
	if p, err := m.GetLocalPath(ctx, key); err == nil {
		return p, nil
	}

	remoteURL := m.BuildRemoteURL(size, tmdbPath)
	ext := strings.ToLower(filepath.Ext(strings.Split(tmdbPath, "?")[0]))
	if ext == "" || len(ext) > 5 {
		ext = ".jpg"
	}
	localPath := filepath.Join(m.baseDir, m.targetDir(imageType), key+ext)

	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			backoff := time.Duration(attempt*attempt) * 250 * time.Millisecond
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-time.After(backoff):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, remoteURL, nil)
		if err != nil {
			return "", err
		}
		resp, err := m.httpClient.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized {
			resp.Body.Close()
			return "", fmt.Errorf("image download HTTP %d for %s", resp.StatusCode, remoteURL)
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			resp.Body.Close()
			lastErr = fmt.Errorf("transient image HTTP %d", resp.StatusCode)
			continue
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			return "", fmt.Errorf("unexpected image HTTP %d", resp.StatusCode)
		}

		tmpPath := localPath + ".tmp"
		f, err := os.Create(tmpPath)
		if err != nil {
			resp.Body.Close()
			return "", err
		}
		n, copyErr := io.Copy(f, io.LimitReader(resp.Body, 16<<20))
		resp.Body.Close()
		closeErr := f.Close()
		if copyErr != nil || closeErr != nil || n == 0 {
			_ = os.Remove(tmpPath)
			lastErr = copyErr
			if lastErr == nil {
				lastErr = errors.New("empty image body")
			}
			continue
		}
		if err := os.Rename(tmpPath, localPath); err != nil {
			_ = os.Remove(tmpPath)
			return "", err
		}
		now := time.Now().Unix()
		if err := m.store.PutImageCache(ctx, ImageCacheEntry{
			ImageKey:     key,
			ImageURL:     remoteURL,
			LocalPath:    localPath,
			ImageType:    imageType,
			FileSize:     n,
			DownloadedAt: now,
			LastAccessed: now,
		}); err != nil {
			return "", err
		}
		go m.EvictIfNeeded()
		return localPath, nil
	}
	return "", lastErr
}

// EvictIfNeeded removes least-recently-accessed images until total cache size <= maxBytes.
func (m *ImageCacheManager) EvictIfNeeded() {
	m.mu.Lock()
	maxBytes := m.maxBytes
	m.mu.Unlock()
	if maxBytes <= 0 {
		return
	}
	entries, err := m.store.ListImagesForEviction(context.Background())
	if err != nil || len(entries) == 0 {
		return
	}
	var total int64
	for _, e := range entries {
		total += e.FileSize
	}
	if total <= maxBytes {
		return
	}
	for _, e := range entries {
		if total <= maxBytes {
			break
		}
		_ = os.Remove(e.LocalPath)
		_ = m.store.DeleteImageCache(context.Background(), e.ImageKey)
		total -= e.FileSize
	}
}

func (m *ImageCacheManager) worker() {
	defer m.wg.Done()
	for {
		select {
		case <-m.ctx.Done():
			return
		case job := <-m.highQ:
			m.processJob(job)
		default:
			select {
			case <-m.ctx.Done():
				return
			case job := <-m.highQ:
				m.processJob(job)
			case job := <-m.queue:
				m.processJob(job)
			}
		}
	}
}

func (m *ImageCacheManager) processJob(job imageJob) {
	defer func() {
		m.mu.Lock()
		delete(m.inFlight, job.key)
		m.mu.Unlock()
	}()
	ctx, cancel := context.WithTimeout(m.ctx, 20*time.Second)
	defer cancel()
	_, _ = m.DownloadNow(ctx, job.imageType, job.size, job.tmdbPath)
}

// PrefetchMedia queues poster and optional backdrop/logo downloads for a slice of media items.
func (m *ImageCacheManager) PrefetchMedia(items []Media, maxItems int, includeBackdrops bool, highPriority bool) {
	if maxItems <= 0 || maxItems > len(items) {
		maxItems = len(items)
	}
	for i := 0; i < maxItems; i++ {
		item := items[i]
		if item.PosterPath != "" {
			m.EnsureQueued("posters", "w500", item.PosterPath, highPriority)
		}
		if includeBackdrops && item.BackdropPath != "" {
			m.EnsureQueued("backdrops", "w1280", item.BackdropPath, highPriority)
		}
		if includeBackdrops && item.LogoPath != "" {
			m.EnsureQueued("logos", "w500", item.LogoPath, highPriority)
		}
	}
}

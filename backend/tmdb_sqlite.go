package backend

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// ErrCacheMiss is returned when a cache key does not exist in SQLite.
var ErrCacheMiss = errors.New("cache miss")

// APICacheEntry represents a cached TMDB API JSON response row.
type APICacheEntry struct {
	CacheKey     string `json:"cache_key"`
	ResponseJSON string `json:"response_json"`
	FetchedAt    int64  `json:"fetched_at"`
	ExpiresAt    int64  `json:"expires_at"`
	LastAccessed int64  `json:"last_accessed"`
}

// HomepageCacheEntry represents a cached homepage or hero payload row.
type HomepageCacheEntry struct {
	CacheKey     string `json:"cache_key"`
	ResponseJSON string `json:"response_json"`
	Version      int    `json:"version"`
	GeneratedAt  int64  `json:"generated_at"`
	ExpiresAt    int64  `json:"expires_at"`
}

// ImageCacheEntry represents a cached local artwork file row.
type ImageCacheEntry struct {
	ImageKey     string `json:"image_key"`
	ImageURL     string `json:"image_url"`
	LocalPath    string `json:"local_path"`
	ImageType    string `json:"image_type"`
	FileSize     int64  `json:"file_size"`
	DownloadedAt int64  `json:"downloaded_at"`
	LastAccessed int64  `json:"last_accessed"`
}

// DiscoveryStore persists TMDB discovery caches locally in SQLite.
type DiscoveryStore struct {
	mu         sync.Mutex
	dbPath     string
	sqlitePath string
}

// NewDiscoveryStore opens (and migrates) a local SQLite database at dbPath.
func NewDiscoveryStore(dbPath string) (*DiscoveryStore, error) {
	if dbPath == "" {
		return nil, errors.New("sqlite db path cannot be empty")
	}
	sqliteBin, err := exec.LookPath("sqlite3")
	if err != nil {
		return nil, fmt.Errorf("sqlite3 binary not found in PATH: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o750); err != nil {
		return nil, err
	}
	s := &DiscoveryStore{
		dbPath:     dbPath,
		sqlitePath: sqliteBin,
	}
	if err := s.migrate(); err != nil {
		return nil, fmt.Errorf("sqlite migration failed: %w", err)
	}
	return s, nil
}

// DBPath returns the filesystem path of the SQLite database file.
func (s *DiscoveryStore) DBPath() string {
	return s.dbPath
}

// sqlTextLiteral encodes any UTF-8 string safely using SQLite CAST(X'...' AS TEXT).
// This completely avoids quoting or injection issues for arbitrary JSON payloads.
func sqlTextLiteral(val string) string {
	if val == "" {
		return "''"
	}
	return "CAST(X'" + hex.EncodeToString([]byte(val)) + "' AS TEXT)"
}

func (s *DiscoveryStore) execSQL(ctx context.Context, sqlText string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err := s.runSQLite(ctx, sqlText, false)
	return err
}

func (s *DiscoveryStore) queryJSON(ctx context.Context, sqlText string, out any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.runSQLite(ctx, sqlText, true)
	if err != nil {
		return err
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return ErrCacheMiss
	}
	if err := json.Unmarshal(trimmed, out); err != nil {
		return fmt.Errorf("sqlite json decode error: %w", err)
	}
	return nil
}

func (s *DiscoveryStore) runSQLite(ctx context.Context, sqlText string, jsonMode bool) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	args := []string{"-bail", "-batch", "-cmd", ".timeout 5000"}
	if jsonMode {
		args = append(args, "-json")
	}
	args = append(args, s.dbPath)

	cmd := exec.CommandContext(ctx, s.sqlitePath, args...)
	cmd.Stdin = strings.NewReader(sqlText + "\n")
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("sqlite3 error: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	return stdout.Bytes(), nil
}

func (s *DiscoveryStore) migrate() error {
	schema := `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
	version INTEGER PRIMARY KEY,
	applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_cache (
	cache_key TEXT PRIMARY KEY,
	response_json TEXT NOT NULL,
	fetched_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	last_accessed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_cache_expires ON api_cache(expires_at);
CREATE INDEX IF NOT EXISTS idx_api_cache_accessed ON api_cache(last_accessed);

CREATE TABLE IF NOT EXISTS homepage_cache (
	cache_key TEXT PRIMARY KEY,
	response_json TEXT NOT NULL,
	version INTEGER NOT NULL,
	generated_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_homepage_cache_expires ON homepage_cache(expires_at);

CREATE TABLE IF NOT EXISTS media_cache (
	media_id TEXT PRIMARY KEY,
	tmdb_id INTEGER NOT NULL,
	media_type TEXT NOT NULL,
	metadata_json TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_media_cache_tmdb_type ON media_cache(tmdb_id, media_type);
CREATE INDEX IF NOT EXISTS idx_media_cache_updated ON media_cache(updated_at);

CREATE TABLE IF NOT EXISTS genre_cache (
	genre_id INTEGER NOT NULL,
	media_type TEXT NOT NULL,
	name TEXT NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (genre_id, media_type)
);

CREATE TABLE IF NOT EXISTS provider_cache (
	provider_id INTEGER NOT NULL,
	name TEXT NOT NULL,
	logo_path TEXT NOT NULL,
	display_priority INTEGER NOT NULL,
	region TEXT NOT NULL,
	media_type TEXT NOT NULL DEFAULT 'both',
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (provider_id, region)
);
CREATE INDEX IF NOT EXISTS idx_provider_cache_region ON provider_cache(region, display_priority);

CREATE TABLE IF NOT EXISTS image_cache (
	image_key TEXT PRIMARY KEY,
	image_url TEXT NOT NULL,
	local_path TEXT NOT NULL,
	image_type TEXT NOT NULL,
	file_size INTEGER NOT NULL,
	downloaded_at INTEGER NOT NULL,
	last_accessed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_image_cache_accessed ON image_cache(last_accessed);
CREATE INDEX IF NOT EXISTS idx_image_cache_type ON image_cache(image_type);

INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (1, ` + fmt.Sprintf("%d", time.Now().Unix()) + `);
`
	return s.execSQL(context.Background(), schema)
}

// GetAPICache returns a cached API response regardless of expiration (stale-while-revalidate).
func (s *DiscoveryStore) GetAPICache(ctx context.Context, cacheKey string) (*APICacheEntry, error) {
	var rows []APICacheEntry
	q := fmt.Sprintf(`SELECT cache_key, response_json, fetched_at, expires_at, last_accessed FROM api_cache WHERE cache_key = %s LIMIT 1;`, sqlTextLiteral(cacheKey))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, ErrCacheMiss
	}
	now := time.Now().Unix()
	_ = s.execSQL(ctx, fmt.Sprintf(`UPDATE api_cache SET last_accessed = %d WHERE cache_key = %s;`, now, sqlTextLiteral(cacheKey)))
	rows[0].LastAccessed = now
	return &rows[0], nil
}

// PutAPICache upserts an API response JSON payload with its TTL.
func (s *DiscoveryStore) PutAPICache(ctx context.Context, cacheKey, responseJSON string, ttlSeconds int64) error {
	now := time.Now().Unix()
	expires := now + ttlSeconds
	q := fmt.Sprintf(`INSERT INTO api_cache (cache_key, response_json, fetched_at, expires_at, last_accessed)
VALUES (%s, %s, %d, %d, %d)
ON CONFLICT(cache_key) DO UPDATE SET
	response_json = excluded.response_json,
	fetched_at = excluded.fetched_at,
	expires_at = excluded.expires_at,
	last_accessed = excluded.last_accessed;`,
		sqlTextLiteral(cacheKey), sqlTextLiteral(responseJSON), now, expires, now)
	return s.execSQL(ctx, q)
}

// GetHomepageCache returns a cached homepage or hero entry.
func (s *DiscoveryStore) GetHomepageCache(ctx context.Context, cacheKey string) (*HomepageCacheEntry, error) {
	var rows []HomepageCacheEntry
	q := fmt.Sprintf(`SELECT cache_key, response_json, version, generated_at, expires_at FROM homepage_cache WHERE cache_key = %s LIMIT 1;`, sqlTextLiteral(cacheKey))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, ErrCacheMiss
	}
	return &rows[0], nil
}

// GetLatestHomepageCacheByPrefix returns the most recent entry matching a key prefix (e.g. "homepage:hero:").
// This enables showing yesterday's hero banner offline or while today's refreshes.
func (s *DiscoveryStore) GetLatestHomepageCacheByPrefix(ctx context.Context, prefix string) (*HomepageCacheEntry, error) {
	var rows []HomepageCacheEntry
	q := fmt.Sprintf(`SELECT cache_key, response_json, version, generated_at, expires_at
FROM homepage_cache
WHERE cache_key LIKE %s
ORDER BY generated_at DESC
LIMIT 1;`, sqlTextLiteral(prefix+"%"))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, ErrCacheMiss
	}
	return &rows[0], nil
}

// PutHomepageCache persists a versioned homepage or hero cache row.
func (s *DiscoveryStore) PutHomepageCache(ctx context.Context, cacheKey, responseJSON string, version int, ttlSeconds int64) error {
	now := time.Now().Unix()
	return s.PutHomepageCacheAt(ctx, cacheKey, responseJSON, version, now, now+ttlSeconds)
}

// PutHomepageCacheAt persists a versioned homepage or hero cache row with explicit timestamps.
func (s *DiscoveryStore) PutHomepageCacheAt(ctx context.Context, cacheKey, responseJSON string, version int, generatedAt, expiresAt int64) error {
	q := fmt.Sprintf(`INSERT INTO homepage_cache (cache_key, response_json, version, generated_at, expires_at)
VALUES (%s, %s, %d, %d, %d)
ON CONFLICT(cache_key) DO UPDATE SET
	response_json = excluded.response_json,
	version = excluded.version,
	generated_at = excluded.generated_at,
	expires_at = excluded.expires_at;`,
		sqlTextLiteral(cacheKey), sqlTextLiteral(responseJSON), version, generatedAt, expiresAt)
	return s.execSQL(ctx, q)
}

// UpsertMedia batch-upserts normalized media items into media_cache.
func (s *DiscoveryStore) UpsertMedia(ctx context.Context, items []Media) error {
	if len(items) == 0 {
		return nil
	}
	now := time.Now().Unix()
	var b strings.Builder
	b.WriteString("BEGIN TRANSACTION;\n")
	for _, m := range items {
		if m.ID == "" {
			m.ID = fmt.Sprintf("%s:%d", m.MediaType, m.TMDBID)
		}
		raw, err := json.Marshal(m)
		if err != nil {
			continue
		}
		fmt.Fprintf(&b, `INSERT INTO media_cache (media_id, tmdb_id, media_type, metadata_json, updated_at)
VALUES (%s, %d, %s, %s, %d)
ON CONFLICT(media_id) DO UPDATE SET
	metadata_json = excluded.metadata_json,
	updated_at = excluded.updated_at;
`, sqlTextLiteral(m.ID), m.TMDBID, sqlTextLiteral(m.MediaType), sqlTextLiteral(string(raw)), now)
	}
	b.WriteString("COMMIT;\n")
	return s.execSQL(ctx, b.String())
}

// GetMedia retrieves a single cached media item by ID.
func (s *DiscoveryStore) GetMedia(ctx context.Context, mediaID string) (*Media, int64, error) {
	var rows []struct {
		MetadataJSON string `json:"metadata_json"`
		UpdatedAt    int64  `json:"updated_at"`
	}
	q := fmt.Sprintf(`SELECT metadata_json, updated_at FROM media_cache WHERE media_id = %s LIMIT 1;`, sqlTextLiteral(mediaID))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return nil, 0, err
	}
	if len(rows) == 0 {
		return nil, 0, ErrCacheMiss
	}
	var m Media
	if err := json.Unmarshal([]byte(rows[0].MetadataJSON), &m); err != nil {
		return nil, 0, err
	}
	return &m, rows[0].UpdatedAt, nil
}

// UpsertGenres persists TMDB genres for a media type ("movie" or "tv").
func (s *DiscoveryStore) UpsertGenres(ctx context.Context, mediaType string, genres []Genre) error {
	if len(genres) == 0 {
		return nil
	}
	now := time.Now().Unix()
	var b strings.Builder
	b.WriteString("BEGIN TRANSACTION;\n")
	for _, g := range genres {
		fmt.Fprintf(&b, `INSERT INTO genre_cache (genre_id, media_type, name, updated_at)
VALUES (%d, %s, %s, %d)
ON CONFLICT(genre_id, media_type) DO UPDATE SET
	name = excluded.name,
	updated_at = excluded.updated_at;
`, g.ID, sqlTextLiteral(mediaType), sqlTextLiteral(g.Name), now)
	}
	b.WriteString("COMMIT;\n")
	return s.execSQL(ctx, b.String())
}

// GetGenres returns cached genres for the requested media type along with the oldest updated_at timestamp.
func (s *DiscoveryStore) GetGenres(ctx context.Context, mediaType string) ([]Genre, int64, error) {
	var rows []struct {
		GenreID   int    `json:"genre_id"`
		MediaType string `json:"media_type"`
		Name      string `json:"name"`
		UpdatedAt int64  `json:"updated_at"`
	}
	q := fmt.Sprintf(`SELECT genre_id, media_type, name, updated_at FROM genre_cache WHERE media_type = %s ORDER BY name ASC;`, sqlTextLiteral(mediaType))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		if errors.Is(err, ErrCacheMiss) {
			return nil, 0, nil
		}
		return nil, 0, err
	}
	out := make([]Genre, 0, len(rows))
	var updated int64
	for _, r := range rows {
		out = append(out, Genre{ID: r.GenreID, MediaType: r.MediaType, Name: r.Name})
		if r.UpdatedAt > updated {
			updated = r.UpdatedAt
		}
	}
	return out, updated, nil
}

// UpsertProviders persists region-specific streaming providers.
func (s *DiscoveryStore) UpsertProviders(ctx context.Context, region string, providers []StreamingProvider) error {
	if len(providers) == 0 {
		return nil
	}
	now := time.Now().Unix()
	var b strings.Builder
	b.WriteString("BEGIN TRANSACTION;\n")
	for _, p := range providers {
		mt := p.MediaType
		if mt == "" {
			mt = "both"
		}
		fmt.Fprintf(&b, `INSERT INTO provider_cache (provider_id, name, logo_path, display_priority, region, media_type, updated_at)
VALUES (%d, %s, %s, %d, %s, %s, %d)
ON CONFLICT(provider_id, region) DO UPDATE SET
	name = excluded.name,
	logo_path = excluded.logo_path,
	display_priority = excluded.display_priority,
	media_type = excluded.media_type,
	updated_at = excluded.updated_at;
`, p.ProviderID, sqlTextLiteral(p.Name), sqlTextLiteral(p.LogoPath), p.DisplayPriority, sqlTextLiteral(region), sqlTextLiteral(mt), now)
	}
	b.WriteString("COMMIT;\n")
	return s.execSQL(ctx, b.String())
}

// GetProviders returns cached streaming providers for a region.
func (s *DiscoveryStore) GetProviders(ctx context.Context, region string) ([]StreamingProvider, int64, error) {
	var rows []struct {
		ProviderID      int    `json:"provider_id"`
		Name            string `json:"name"`
		LogoPath        string `json:"logo_path"`
		DisplayPriority int    `json:"display_priority"`
		Region          string `json:"region"`
		MediaType       string `json:"media_type"`
		UpdatedAt       int64  `json:"updated_at"`
	}
	q := fmt.Sprintf(`SELECT provider_id, name, logo_path, display_priority, region, media_type, updated_at
FROM provider_cache
WHERE region = %s
ORDER BY display_priority ASC, name ASC;`, sqlTextLiteral(region))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		if errors.Is(err, ErrCacheMiss) {
			return nil, 0, nil
		}
		return nil, 0, err
	}
	out := make([]StreamingProvider, 0, len(rows))
	var updated int64
	for _, r := range rows {
		out = append(out, StreamingProvider{
			ProviderID:      r.ProviderID,
			Name:            r.Name,
			LogoPath:        r.LogoPath,
			DisplayPriority: r.DisplayPriority,
			Region:          r.Region,
			MediaType:       r.MediaType,
			Enabled:         true,
		})
		if r.UpdatedAt > updated {
			updated = r.UpdatedAt
		}
	}
	return out, updated, nil
}

// GetImageCache returns metadata for a cached image key and updates last_accessed.
func (s *DiscoveryStore) GetImageCache(ctx context.Context, imageKey string) (*ImageCacheEntry, error) {
	var rows []ImageCacheEntry
	q := fmt.Sprintf(`SELECT image_key, image_url, local_path, image_type, file_size, downloaded_at, last_accessed
FROM image_cache WHERE image_key = %s LIMIT 1;`, sqlTextLiteral(imageKey))
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, ErrCacheMiss
	}
	now := time.Now().Unix()
	_ = s.execSQL(ctx, fmt.Sprintf(`UPDATE image_cache SET last_accessed = %d WHERE image_key = %s;`, now, sqlTextLiteral(imageKey)))
	rows[0].LastAccessed = now
	return &rows[0], nil
}

// PutImageCache inserts or updates an image cache entry.
func (s *DiscoveryStore) PutImageCache(ctx context.Context, entry ImageCacheEntry) error {
	now := time.Now().Unix()
	if entry.DownloadedAt == 0 {
		entry.DownloadedAt = now
	}
	if entry.LastAccessed == 0 {
		entry.LastAccessed = now
	}
	q := fmt.Sprintf(`INSERT INTO image_cache (image_key, image_url, local_path, image_type, file_size, downloaded_at, last_accessed)
VALUES (%s, %s, %s, %s, %d, %d, %d)
ON CONFLICT(image_key) DO UPDATE SET
	image_url = excluded.image_url,
	local_path = excluded.local_path,
	image_type = excluded.image_type,
	file_size = excluded.file_size,
	downloaded_at = excluded.downloaded_at,
	last_accessed = excluded.last_accessed;`,
		sqlTextLiteral(entry.ImageKey), sqlTextLiteral(entry.ImageURL), sqlTextLiteral(entry.LocalPath),
		sqlTextLiteral(entry.ImageType), entry.FileSize, entry.DownloadedAt, entry.LastAccessed)
	return s.execSQL(ctx, q)
}

// DeleteImageCache removes an image cache row by key.
func (s *DiscoveryStore) DeleteImageCache(ctx context.Context, imageKey string) error {
	return s.execSQL(ctx, fmt.Sprintf(`DELETE FROM image_cache WHERE image_key = %s;`, sqlTextLiteral(imageKey)))
}

// ListImagesForEviction returns cached images ordered oldest-accessed first (LRU).
func (s *DiscoveryStore) ListImagesForEviction(ctx context.Context) ([]ImageCacheEntry, error) {
	var rows []ImageCacheEntry
	if err := s.queryJSON(ctx, `SELECT image_key, image_url, local_path, image_type, file_size, downloaded_at, last_accessed
FROM image_cache ORDER BY last_accessed ASC, downloaded_at ASC;`, &rows); err != nil {
		if errors.Is(err, ErrCacheMiss) {
			return nil, nil
		}
		return nil, err
	}
	return rows, nil
}

// Stats returns row counts and total cached image bytes.
func (s *DiscoveryStore) Stats(ctx context.Context) (CacheStatus, error) {
	var rows []struct {
		APICount      int   `json:"api_count"`
		HomepageCount int   `json:"homepage_count"`
		MediaCount    int   `json:"media_count"`
		GenreCount    int   `json:"genre_count"`
		ProviderCount int   `json:"provider_count"`
		ImageCount    int   `json:"image_count"`
		ImageBytes    int64 `json:"image_bytes"`
	}
	q := `SELECT
	(SELECT COUNT(*) FROM api_cache) AS api_count,
	(SELECT COUNT(*) FROM homepage_cache) AS homepage_count,
	(SELECT COUNT(*) FROM media_cache) AS media_count,
	(SELECT COUNT(*) FROM genre_cache) AS genre_count,
	(SELECT COUNT(*) FROM provider_cache) AS provider_count,
	(SELECT COUNT(*) FROM image_cache) AS image_count,
	(SELECT COALESCE(SUM(file_size), 0) FROM image_cache) AS image_bytes;`
	if err := s.queryJSON(ctx, q, &rows); err != nil {
		return CacheStatus{DBPath: s.dbPath}, err
	}
	if len(rows) == 0 {
		return CacheStatus{DBPath: s.dbPath}, nil
	}
	r := rows[0]
	return CacheStatus{
		DBPath:          s.dbPath,
		APICacheEntries: r.APICount,
		HomepageEntries: r.HomepageCount,
		MediaEntries:    r.MediaCount,
		GenreEntries:    r.GenreCount,
		ProviderEntries: r.ProviderCount,
		ImageEntries:    r.ImageCount,
		ImageCacheBytes: r.ImageBytes,
	}, nil
}

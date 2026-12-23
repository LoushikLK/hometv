package backend

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const homepageSchemaVersion = 1

// Raw TMDB JSON structures (kept internal; never exposed directly to frontend).
type tmdbListResponse struct {
	Page         int            `json:"page"`
	TotalPages   int            `json:"total_pages"`
	TotalResults int            `json:"total_results"`
	Results      []tmdbListItem `json:"results"`
}

type tmdbListItem struct {
	ID               int      `json:"id"`
	MediaType        string   `json:"media_type"`
	Title            string   `json:"title"`
	OriginalTitle    string   `json:"original_title"`
	Name             string   `json:"name"`
	OriginalName     string   `json:"original_name"`
	Overview         string   `json:"overview"`
	ReleaseDate      string   `json:"release_date"`
	FirstAirDate     string   `json:"first_air_date"`
	VoteAverage      float64  `json:"vote_average"`
	VoteCount        int      `json:"vote_count"`
	PosterPath       string   `json:"poster_path"`
	BackdropPath     string   `json:"backdrop_path"`
	GenreIDs         []int    `json:"genre_ids"`
	Popularity       float64  `json:"popularity"`
	OriginalLanguage string   `json:"original_language"`
}

type tmdbGenreListResponse struct {
	Genres []struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	} `json:"genres"`
}

type tmdbProviderListResponse struct {
	Results []struct {
		ProviderID      int    `json:"provider_id"`
		ProviderName    string `json:"provider_name"`
		LogoPath        string `json:"logo_path"`
		DisplayPriority int    `json:"display_priority"`
	} `json:"results"`
}

type tmdbImagesResponse struct {
	Logos []struct {
		FilePath string `json:"file_path"`
		ISO6391  string `json:"iso_639_1"`
	} `json:"logos"`
}

type tmdbDetailResponse struct {
	ID               int     `json:"id"`
	Title            string  `json:"title"`
	OriginalTitle    string  `json:"original_title"`
	Name             string  `json:"name"`
	OriginalName     string  `json:"original_name"`
	Overview         string  `json:"overview"`
	Tagline          string  `json:"tagline"`
	Status           string  `json:"status"`
	ReleaseDate      string  `json:"release_date"`
	FirstAirDate     string  `json:"first_air_date"`
	Runtime          int     `json:"runtime"`
	EpisodeRunTime   []int   `json:"episode_run_time"`
	NumberOfSeasons  int     `json:"number_of_seasons"`
	NumberOfEpisodes int     `json:"number_of_episodes"`
	VoteAverage      float64 `json:"vote_average"`
	VoteCount        int     `json:"vote_count"`
	PosterPath       string  `json:"poster_path"`
	BackdropPath     string  `json:"backdrop_path"`
	Popularity       float64 `json:"popularity"`
	OriginalLanguage string  `json:"original_language"`
	Homepage         string  `json:"homepage"`
	BelongsToCollection *struct {
		ID           int    `json:"id"`
		Name         string `json:"name"`
		PosterPath   string `json:"poster_path"`
		BackdropPath string `json:"backdrop_path"`
	} `json:"belongs_to_collection"`
	Seasons []struct {
		SeasonNumber int    `json:"season_number"`
		Name         string `json:"name"`
		Overview     string `json:"overview"`
		PosterPath   string `json:"poster_path"`
		AirDate      string `json:"air_date"`
		EpisodeCount int    `json:"episode_count"`
	} `json:"seasons"`
	Genres           []struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	} `json:"genres"`
	Credits struct {
		Cast []struct {
			ID          int    `json:"id"`
			Name        string `json:"name"`
			Character   string `json:"character"`
			ProfilePath string `json:"profile_path"`
		} `json:"cast"`
	} `json:"credits"`
	Images struct {
		Logos []struct {
			FilePath string `json:"file_path"`
			ISO6391  string `json:"iso_639_1"`
		} `json:"logos"`
	} `json:"images"`
	Similar         tmdbListResponse `json:"similar"`
	Recommendations tmdbListResponse `json:"recommendations"`
	WatchProviders  struct {
		Results map[string]struct {
			Flatrate []tmdbProviderEntry `json:"flatrate"`
			Rent     []tmdbProviderEntry `json:"rent"`
			Buy      []tmdbProviderEntry `json:"buy"`
			Free     []tmdbProviderEntry `json:"free"`
			Ads      []tmdbProviderEntry `json:"ads"`
		} `json:"results"`
	} `json:"watch/providers"`
}

type tmdbProviderEntry struct {
	ProviderID   int    `json:"provider_id"`
	ProviderName string `json:"provider_name"`
	LogoPath     string `json:"logo_path"`
}

// DiscoveryService orchestrates TMDB proxy access, local SQLite caching, image caching,
// stale-while-revalidate, daily hero persistence, and background synchronization.
type DiscoveryService struct {
	mu           sync.RWMutex
	config       *ConfigManager
	store        *DiscoveryStore
	images       *ImageCacheManager
	client       *TMDBProxyClient
	imageURLFunc func(imageType, size, tmdbPath string) string

	// Sync state
	syncMu     sync.Mutex
	activeJobs map[string]bool
	lastSyncAt int64
	lastErr    string
	offline    bool
	syncSem    chan struct{}
	ctx        context.Context
	cancel     context.CancelFunc
	nowFunc    func() time.Time
	onUpdated  func(status SyncStatus)
}

// NewDiscoveryService initializes SQLite, local image cache, and background sync manager.
func NewDiscoveryService(cfg *ConfigManager, appDataDir string) (*DiscoveryService, error) {
	if appDataDir == "" {
		baseDir, err := os.UserConfigDir()
		if err != nil {
			baseDir = os.TempDir()
		}
		appDataDir = filepath.Join(baseDir, "hometv")
	}
	settings := DefaultDiscoverySettings()
	if cfg != nil {
		if loaded, err := cfg.Load(); err == nil {
			settings = loaded.Discovery
		}
	}
	NormalizeDiscoverySettings(&settings)

	store, err := NewDiscoveryStore(filepath.Join(appDataDir, "discovery.db"))
	if err != nil {
		return nil, err
	}
	imgMgr, err := NewImageCacheManager(store, filepath.Join(appDataDir, "cache", "images"), settings)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	svc := &DiscoveryService{
		config:     cfg,
		store:      store,
		images:     imgMgr,
		client:     NewTMDBProxyClient(settings.ProxyBaseURL, settings.ProxyAuthToken),
		activeJobs: map[string]bool{},
		syncSem:    make(chan struct{}, 3),
		ctx:        ctx,
		cancel:     cancel,
		nowFunc:    time.Now,
	}
	return svc, nil
}

// SetImageURLBuilder hooks the loopback MediaServer URL generator for cached artwork.
func (s *DiscoveryService) SetImageURLBuilder(fn func(imageType, size, tmdbPath string) string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.imageURLFunc = fn
}

// SetSyncUpdateHook sets an optional callback invoked when sync state changes.
func (s *DiscoveryService) SetSyncUpdateHook(fn func(status SyncStatus)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onUpdated = fn
}

// ImageCache returns the local ImageCacheManager.
func (s *DiscoveryService) ImageCache() *ImageCacheManager {
	return s.images
}

// Store returns the local DiscoveryStore.
func (s *DiscoveryService) Store() *DiscoveryStore {
	return s.store
}

// Close cancels background sync jobs and stops image download workers.
func (s *DiscoveryService) Close() {
	s.cancel()
	if s.images != nil {
		s.images.Close()
	}
}

// GetSettings returns normalized discovery settings.
func (s *DiscoveryService) GetSettings() DiscoverySettings {
	def := DefaultDiscoverySettings()
	if s.config == nil {
		return def
	}
	loaded, err := s.config.Load()
	if err != nil {
		return def
	}
	d := loaded.Discovery
	NormalizeDiscoverySettings(&d)
	return d
}

// SaveSettings validates and persists discovery settings and updates runtime clients.
func (s *DiscoveryService) SaveSettings(next DiscoverySettings) (DiscoverySettings, error) {
	NormalizeDiscoverySettings(&next)
	if s.config != nil {
		full, err := s.config.Load()
		if err != nil {
			full = DefaultSettings()
		}
		full.Discovery = next
		saved, err := s.config.Save(full)
		if err != nil {
			return next, err
		}
		next = saved.Discovery
	}
	s.client.UpdateConfig(next.ProxyBaseURL, next.ProxyAuthToken)
	s.images.UpdateConfig(next)
	return next, nil
}

// SyncStatus returns current background sync state.
func (s *DiscoveryService) SyncStatus() SyncStatus {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	return SyncStatus{
		Syncing:      len(s.activeJobs) > 0,
		ActiveJobs:   len(s.activeJobs),
		LastSyncAt:   s.lastSyncAt,
		LastError:    s.lastErr,
		Offline:      s.offline,
		ProxyHealthy: s.client.IsConfigured() && !s.offline,
	}
}

func (s *DiscoveryService) setOffline(offline bool, errMsg string) {
	s.syncMu.Lock()
	s.offline = offline
	s.lastErr = errMsg
	if !offline {
		s.lastSyncAt = s.nowFunc().Unix()
	}
	hook := s.onUpdated
	status := SyncStatus{
		Syncing:      len(s.activeJobs) > 0,
		ActiveJobs:   len(s.activeJobs),
		LastSyncAt:   s.lastSyncAt,
		LastError:    s.lastErr,
		Offline:      s.offline,
		ProxyHealthy: s.client.IsConfigured() && !s.offline,
	}
	s.syncMu.Unlock()
	if hook != nil {
		hook(status)
	}
}

func (s *DiscoveryService) runBackgroundJob(key string, fn func(ctx context.Context)) {
	s.syncMu.Lock()
	if s.activeJobs[key] {
		s.syncMu.Unlock()
		return
	}
	s.activeJobs[key] = true
	s.syncMu.Unlock()

	go func() {
		defer func() {
			s.syncMu.Lock()
			delete(s.activeJobs, key)
			s.syncMu.Unlock()
		}()
		select {
		case s.syncSem <- struct{}{}:
			defer func() { <-s.syncSem }()
		case <-s.ctx.Done():
			return
		}
		ctx, cancel := context.WithTimeout(s.ctx, 25*time.Second)
		defer cancel()
		fn(ctx)
	}()
}

// GetCacheStatus returns SQLite row counts, image disk usage, and sync status.
func (s *DiscoveryService) GetCacheStatus() CacheStatus {
	st, err := s.store.Stats(s.ctx)
	if err != nil {
		st = CacheStatus{DBPath: s.store.DBPath()}
	}
	st.ImageCacheDir = s.images.BaseDir()
	st.ImageMaxBytes = s.images.MaxBytes()
	st.Sync = s.SyncStatus()
	st.LastSyncAt = st.Sync.LastSyncAt
	st.Offline = st.Sync.Offline
	return st
}

// decorateMedia attaches resolved local/loopback image URLs and prefetches artwork.
func (s *DiscoveryService) decorateMedia(items []Media, prefetch bool, includeBackdrop bool) []Media {
	s.mu.RLock()
	builder := s.imageURLFunc
	s.mu.RUnlock()

	out := make([]Media, len(items))
	for i, m := range items {
		if m.PosterPath != "" {
			if builder != nil {
				m.PosterURL = builder("posters", "w500", m.PosterPath)
			} else {
				m.PosterURL = s.images.BuildRemoteURL("w500", m.PosterPath)
			}
		}
		if m.BackdropPath != "" {
			if builder != nil {
				m.BackdropURL = builder("backdrops", "w1280", m.BackdropPath)
			} else {
				m.BackdropURL = s.images.BuildRemoteURL("w1280", m.BackdropPath)
			}
		}
		if m.LogoPath != "" {
			if builder != nil {
				m.LogoURL = builder("logos", "w500", m.LogoPath)
			} else {
				m.LogoURL = s.images.BuildRemoteURL("w500", m.LogoPath)
			}
		}
		out[i] = m
	}
	if prefetch {
		s.images.PrefetchMedia(out, 10, includeBackdrop, includeBackdrop)
	}
	return out
}

func (s *DiscoveryService) decorateProviders(items []StreamingProvider) []StreamingProvider {
	s.mu.RLock()
	builder := s.imageURLFunc
	s.mu.RUnlock()

	out := make([]StreamingProvider, len(items))
	for i, p := range items {
		if p.LogoPath != "" {
			if builder != nil {
				p.LogoURL = builder("providers", "w185", p.LogoPath)
			} else {
				p.LogoURL = s.images.BuildRemoteURL("w185", p.LogoPath)
			}
			s.images.EnsureQueued("providers", "w185", p.LogoPath, false)
		}
		out[i] = p
	}
	return out
}

func (s *DiscoveryService) genreNameMap(ctx context.Context) map[int]string {
	m := map[int]string{}
	if mg, _, err := s.store.GetGenres(ctx, "movie"); err == nil {
		for _, g := range mg {
			m[g.ID] = g.Name
		}
	}
	if tg, _, err := s.store.GetGenres(ctx, "tv"); err == nil {
		for _, g := range tg {
			if _, ok := m[g.ID]; !ok {
				m[g.ID] = g.Name
			}
		}
	}
	return m
}

func normalizeListItem(raw tmdbListItem, defaultMediaType string, genreMap map[int]string) Media {
	mt := strings.ToLower(strings.TrimSpace(raw.MediaType))
	if mt != "movie" && mt != "tv" {
		mt = defaultMediaType
	}
	if mt == "" {
		if raw.Title != "" {
			mt = "movie"
		} else {
			mt = "tv"
		}
	}
	title := raw.Title
	origTitle := raw.OriginalTitle
	relDate := raw.ReleaseDate
	if mt == "tv" {
		if raw.Name != "" {
			title = raw.Name
		}
		if raw.OriginalName != "" {
			origTitle = raw.OriginalName
		}
		if raw.FirstAirDate != "" {
			relDate = raw.FirstAirDate
		}
	}
	year := 0
	if len(relDate) >= 4 {
		if y, err := strconv.Atoi(relDate[:4]); err == nil {
			year = y
		}
	}
	genres := make([]string, 0, len(raw.GenreIDs))
	for _, gid := range raw.GenreIDs {
		if name, ok := genreMap[gid]; ok {
			genres = append(genres, name)
		}
	}
	return Media{
		ID:               fmt.Sprintf("%s:%d", mt, raw.ID),
		TMDBID:           raw.ID,
		MediaType:        mt,
		Title:            title,
		OriginalTitle:    origTitle,
		Overview:         raw.Overview,
		ReleaseDate:      relDate,
		Year:             year,
		Rating:           raw.VoteAverage,
		VoteCount:        raw.VoteCount,
		PosterPath:       raw.PosterPath,
		BackdropPath:     raw.BackdropPath,
		GenreIDs:         raw.GenreIDs,
		Genres:           genres,
		Popularity:       raw.Popularity,
		OriginalLanguage: raw.OriginalLanguage,
	}
}

func dedupeMedia(items []Media) []Media {
	seen := make(map[string]bool, len(items))
	out := make([]Media, 0, len(items))
	for _, m := range items {
		key := m.ID
		if key == "" {
			key = fmt.Sprintf("%s:%d", m.MediaType, m.TMDBID)
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, m)
	}
	return out
}

// fetchCachedList implements stale-while-revalidate for any TMDB paginated list endpoint.
func (s *DiscoveryService) fetchCachedList(
	ctx context.Context,
	cacheKey string,
	tmdbPath string,
	query url.Values,
	defaultMediaType string,
	ttlSeconds int64,
	forceRefresh bool,
) PagedMedia {
	now := s.nowFunc().Unix()
	var cached *APICacheEntry
	if entry, err := s.store.GetAPICache(ctx, cacheKey); err == nil {
		cached = entry
	}

	decode := func(rawJSON string, stale bool, updatedAt int64) (PagedMedia, error) {
		var parsed tmdbListResponse
		if err := json.Unmarshal([]byte(rawJSON), &parsed); err != nil {
			return PagedMedia{}, err
		}
		gMap := s.genreNameMap(ctx)
		items := make([]Media, 0, len(parsed.Results))
		for _, r := range parsed.Results {
			if r.ID == 0 || r.MediaType == "person" {
				continue
			}
			items = append(items, normalizeListItem(r, defaultMediaType, gMap))
		}
		items = dedupeMedia(items)
		return PagedMedia{
			Items:      s.decorateMedia(items, true, false),
			Page:       parsed.Page,
			TotalPages: parsed.TotalPages,
			TotalCount: parsed.TotalResults,
			Stale:      stale,
			CacheKey:   cacheKey,
			UpdatedAt:  updatedAt,
		}, nil
	}

	if cached != nil && !forceRefresh && cached.ExpiresAt > now {
		if res, err := decode(cached.ResponseJSON, false, cached.FetchedAt); err == nil {
			return res
		}
	}

	// If stale cache exists and not forcing sync refresh, return immediately & refresh in background.
	if cached != nil && !forceRefresh {
		if res, err := decode(cached.ResponseJSON, true, cached.FetchedAt); err == nil {
			s.runBackgroundJob(cacheKey, func(bgCtx context.Context) {
				_, _ = s.refreshListFromProxy(bgCtx, cacheKey, tmdbPath, query, defaultMediaType, ttlSeconds)
			})
			res.Offline = s.SyncStatus().Offline
			return res
		}
	}

	// No valid cache (or forced refresh): fetch from proxy.
	raw, err := s.refreshListFromProxy(ctx, cacheKey, tmdbPath, query, defaultMediaType, ttlSeconds)
	if err != nil {
		if cached != nil {
			if res, derr := decode(cached.ResponseJSON, true, cached.FetchedAt); derr == nil {
				res.Offline = true
				return res
			}
		}
		return PagedMedia{
			Items:    []Media{},
			Stale:    true,
			Offline:  true,
			CacheKey: cacheKey,
		}
	}
	res, err := decode(raw, false, s.nowFunc().Unix())
	if err != nil {
		return PagedMedia{Items: []Media{}, Stale: true, CacheKey: cacheKey}
	}
	return res
}

func (s *DiscoveryService) refreshListFromProxy(
	ctx context.Context,
	cacheKey string,
	tmdbPath string,
	query url.Values,
	defaultMediaType string,
	ttlSeconds int64,
) (string, error) {
	if !s.client.IsConfigured() {
		s.setOffline(true, ErrProxyNotConfigured.Error())
		return "", ErrProxyNotConfigured
	}
	body, err := s.client.Get(ctx, tmdbPath, query)
	if err != nil {
		s.setOffline(true, err.Error())
		return "", err
	}
	s.setOffline(false, "")
	raw := string(body)
	if err := s.store.PutAPICache(ctx, cacheKey, raw, ttlSeconds); err != nil {
		log.Printf("discovery api_cache put failed key=%s err=%v", cacheKey, err)
	}
	var parsed tmdbListResponse
	if err := json.Unmarshal(body, &parsed); err == nil {
		gMap := s.genreNameMap(ctx)
		media := make([]Media, 0, len(parsed.Results))
		for _, r := range parsed.Results {
			if r.ID == 0 || r.MediaType == "person" {
				continue
			}
			media = append(media, normalizeListItem(r, defaultMediaType, gMap))
		}
		_ = s.store.UpsertMedia(ctx, dedupeMedia(media))
	}
	return raw, nil
}

// GetHeroBanner returns the 24-hour internally cached hero banner selection.
// It strictly avoids refetching until ExpiresAt (24h from generation) has passed.
// Once expired, it keeps displaying the cached hero immediately and refreshes in the background.
func (s *DiscoveryService) GetHeroBanner(ctx context.Context, forceRefresh bool) HeroSelection {
	settings := s.GetSettings()
	now := s.nowFunc()
	nowUnix := now.Unix()
	cacheKey, dateKey, tzName := DailyHeroCacheKey(now, settings.Timezone)

	decode := func(entry *HomepageCacheEntry, stale bool) (HeroSelection, error) {
		var h HeroSelection
		if err := json.Unmarshal([]byte(entry.ResponseJSON), &h); err != nil {
			return HeroSelection{}, err
		}
		h.Stale = stale
		h.Items = s.decorateMedia(h.Items, true, true)
		return h, nil
	}

	// 1. Strictly serve cached hero if it has not exceeded its 24h TTL (zero refetch).
	if !forceRefresh {
		if entry, err := s.store.GetHomepageCache(ctx, cacheKey); err == nil && entry.ExpiresAt > nowUnix {
			if h, derr := decode(entry, false); derr == nil {
				return h
			}
		}
		if latest, err := s.store.GetLatestHomepageCacheByPrefix(ctx, "homepage:hero:"); err == nil {
			isExpired := latest.ExpiresAt <= nowUnix
			if h, derr := decode(latest, isExpired); derr == nil {
				if isExpired {
					s.runBackgroundJob("homepage:hero:refresh", func(bgCtx context.Context) {
						_, _ = s.refreshHeroFromProxy(bgCtx, cacheKey, dateKey, tzName, settings)
					})
				}
				return h
			}
		}
	}

	// 2. First-time startup (no cache) or explicit forced refresh: fetch from proxy.
	if fresh, err := s.refreshHeroFromProxy(ctx, cacheKey, dateKey, tzName, settings); err == nil {
		return fresh
	}

	// 3. Offline fallback: keep showing the last cached hero if one exists.
	if prev, err := s.store.GetLatestHomepageCacheByPrefix(ctx, "homepage:hero:"); err == nil {
		if h, derr := decode(prev, true); derr == nil {
			return h
		}
	}
	return HeroSelection{
		CacheKey:    cacheKey,
		DateKey:     dateKey,
		Timezone:    tzName,
		GeneratedAt: nowUnix,
		Stale:       true,
		Items:       []Media{},
	}
}

func (s *DiscoveryService) refreshHeroFromProxy(
	ctx context.Context,
	cacheKey, dateKey, tzName string,
	settings DiscoverySettings,
) (HeroSelection, error) {
	if !s.client.IsConfigured() {
		s.setOffline(true, ErrProxyNotConfigured.Error())
		return HeroSelection{}, ErrProxyNotConfigured
	}
	q := url.Values{}
	q.Set("language", settings.Language)
	body, err := s.client.Get(ctx, "/trending/all/day", q)
	if err != nil {
		s.setOffline(true, err.Error())
		return HeroSelection{}, err
	}
	s.setOffline(false, "")

	var parsed tmdbListResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return HeroSelection{}, err
	}
	gMap := s.genreNameMap(ctx)
	selected := make([]Media, 0, 5)
	seen := map[string]bool{}
	for _, r := range parsed.Results {
		if r.ID == 0 || (r.MediaType != "movie" && r.MediaType != "tv") {
			continue
		}
		if r.BackdropPath == "" {
			continue
		}
		m := normalizeListItem(r, r.MediaType, gMap)
		if seen[m.ID] {
			continue
		}
		seen[m.ID] = true
		// Best-effort logo fetch for hero banner items
		if logo := s.fetchBestLogo(ctx, m.MediaType, m.TMDBID, settings.Language); logo != "" {
			m.LogoPath = logo
		}
		selected = append(selected, m)
		if len(selected) >= 5 {
			break
		}
	}
	if len(selected) == 0 {
		return HeroSelection{}, errors.New("no suitable hero titles with backdrops found")
	}

	now := s.nowFunc().Unix()
	ttl := settings.TTLs.HeroSeconds
	if ttl <= 0 {
		ttl = 24 * 3600
	}
	hero := HeroSelection{
		CacheKey:    cacheKey,
		DateKey:     dateKey,
		Timezone:    tzName,
		GeneratedAt: now,
		ExpiresAt:   now + ttl,
		Stale:       false,
		Items:       selected,
	}
	if raw, err := json.Marshal(hero); err == nil {
		_ = s.store.PutHomepageCacheAt(ctx, cacheKey, string(raw), homepageSchemaVersion, now, now+ttl)
	}
	_ = s.store.UpsertMedia(ctx, selected)
	hero.Items = s.decorateMedia(hero.Items, true, true)
	return hero, nil
}

func (s *DiscoveryService) fetchBestLogo(ctx context.Context, mediaType string, tmdbID int, lang string) string {
	shortLang := strings.Split(lang, "-")[0]
	q := url.Values{}
	q.Set("include_image_language", shortLang+",en,null")
	body, err := s.client.Get(ctx, fmt.Sprintf("/%s/%d/images", mediaType, tmdbID), q)
	if err != nil {
		return ""
	}
	var imgs tmdbImagesResponse
	if err := json.Unmarshal(body, &imgs); err != nil || len(imgs.Logos) == 0 {
		return ""
	}
	for _, l := range imgs.Logos {
		if l.ISO6391 == shortLang && l.FilePath != "" {
			return l.FilePath
		}
	}
	for _, l := range imgs.Logos {
		if l.ISO6391 == "en" && l.FilePath != "" {
			return l.FilePath
		}
	}
	return imgs.Logos[0].FilePath
}

// --- Core List Endpoints ---

func (s *DiscoveryService) baseQuery(page int) url.Values {
	settings := s.GetSettings()
	q := url.Values{}
	q.Set("language", settings.Language)
	q.Set("region", settings.Region)
	if page > 0 {
		q.Set("page", strconv.Itoa(page))
	}
	return q
}

func (s *DiscoveryService) GetTrendingMovies(ctx context.Context) PagedMedia {
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, "trending:movie:day:"+settings.Language, "/trending/movie/day", s.baseQuery(1), "movie", settings.TTLs.TrendingSeconds, false)
}

func (s *DiscoveryService) GetTrendingTVShows(ctx context.Context) PagedMedia {
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, "trending:tv:day:"+settings.Language, "/trending/tv/day", s.baseQuery(1), "tv", settings.TTLs.TrendingSeconds, false)
}

func (s *DiscoveryService) GetPopularMovies(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("movie:popular:%s:%s:p%d", settings.Language, settings.Region, page), "/movie/popular", s.baseQuery(page), "movie", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetPopularTVShows(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("tv:popular:%s:p%d", settings.Language, page), "/tv/popular", s.baseQuery(page), "tv", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetTopRatedMovies(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("movie:top_rated:%s:%s:p%d", settings.Language, settings.Region, page), "/movie/top_rated", s.baseQuery(page), "movie", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetTopRatedTVShows(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("tv:top_rated:%s:p%d", settings.Language, page), "/tv/top_rated", s.baseQuery(page), "tv", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetNowPlayingMovies(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("movie:now_playing:%s:%s:p%d", settings.Language, settings.Region, page), "/movie/now_playing", s.baseQuery(page), "movie", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetUpcomingMovies(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("movie:upcoming:%s:%s:p%d", settings.Language, settings.Region, page), "/movie/upcoming", s.baseQuery(page), "movie", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetOnTheAirTVShows(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("tv:on_the_air:%s:p%d", settings.Language, page), "/tv/on_the_air", s.baseQuery(page), "tv", settings.TTLs.PopularSeconds, false)
}

func (s *DiscoveryService) GetAiringTodayTVShows(ctx context.Context, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("tv:airing_today:%s:p%d", settings.Language, page), "/tv/airing_today", s.baseQuery(page), "tv", settings.TTLs.PopularSeconds, false)
}

// --- Dynamic Genres ---

func (s *DiscoveryService) getGenres(ctx context.Context, mediaType string) []Genre {
	settings := s.GetSettings()
	now := s.nowFunc().Unix()
	cached, updatedAt, _ := s.store.GetGenres(ctx, mediaType)
	if len(cached) > 0 && now-updatedAt < settings.TTLs.GenresSeconds {
		return cached
	}
	if len(cached) > 0 {
		s.runBackgroundJob("genres:"+mediaType, func(bgCtx context.Context) {
			_, _ = s.refreshGenresFromProxy(bgCtx, mediaType, settings.Language)
		})
		return cached
	}
	fresh, err := s.refreshGenresFromProxy(ctx, mediaType, settings.Language)
	if err != nil {
		return cached
	}
	return fresh
}

func (s *DiscoveryService) refreshGenresFromProxy(ctx context.Context, mediaType, language string) ([]Genre, error) {
	if !s.client.IsConfigured() {
		return nil, ErrProxyNotConfigured
	}
	q := url.Values{}
	q.Set("language", language)
	body, err := s.client.Get(ctx, "/genre/"+mediaType+"/list", q)
	if err != nil {
		s.setOffline(true, err.Error())
		return nil, err
	}
	s.setOffline(false, "")
	var parsed tmdbGenreListResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	genres := make([]Genre, 0, len(parsed.Genres))
	for _, g := range parsed.Genres {
		genres = append(genres, Genre{ID: g.ID, MediaType: mediaType, Name: g.Name})
	}
	_ = s.store.UpsertGenres(ctx, mediaType, genres)
	return genres, nil
}

func (s *DiscoveryService) GetMovieGenres(ctx context.Context) []Genre {
	return s.getGenres(ctx, "movie")
}

func (s *DiscoveryService) GetTVGenres(ctx context.Context) []Genre {
	return s.getGenres(ctx, "tv")
}

func (s *DiscoveryService) GetMoviesByGenre(ctx context.Context, genreID, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	q := s.baseQuery(page)
	q.Set("with_genres", strconv.Itoa(genreID))
	q.Set("sort_by", "popularity.desc")
	key := fmt.Sprintf("discover:movie:genre:%d:%s:p%d", genreID, settings.Language, page)
	return s.fetchCachedList(ctx, key, "/discover/movie", q, "movie", settings.TTLs.GenreDiscoverSeconds, false)
}

func (s *DiscoveryService) GetTVShowsByGenre(ctx context.Context, genreID, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	q := s.baseQuery(page)
	q.Set("with_genres", strconv.Itoa(genreID))
	q.Set("sort_by", "popularity.desc")
	key := fmt.Sprintf("discover:tv:genre:%d:%s:p%d", genreID, settings.Language, page)
	return s.fetchCachedList(ctx, key, "/discover/tv", q, "tv", settings.TTLs.GenreDiscoverSeconds, false)
}

// --- Dynamic Streaming / OTT Providers ---

func (s *DiscoveryService) GetStreamingProviders(ctx context.Context, mediaType, region string) []StreamingProvider {
	settings := s.GetSettings()
	region = strings.ToUpper(strings.TrimSpace(region))
	if len(region) != 2 {
		region = settings.Region
	}
	if mediaType != "movie" && mediaType != "tv" {
		mediaType = "movie"
	}
	disabled := make(map[int]bool, len(settings.DisabledProviderIDs))
	for _, id := range settings.DisabledProviderIDs {
		disabled[id] = true
	}
	applyEnabled := func(list []StreamingProvider) []StreamingProvider {
		out := make([]StreamingProvider, len(list))
		for i, p := range list {
			p.Enabled = !disabled[p.ProviderID]
			out[i] = p
		}
		return s.decorateProviders(out)
	}

	now := s.nowFunc().Unix()
	cached, updatedAt, _ := s.store.GetProviders(ctx, region)
	if len(cached) > 0 && now-updatedAt < settings.TTLs.ProvidersSeconds {
		return applyEnabled(cached)
	}
	if len(cached) > 0 {
		s.runBackgroundJob("providers:"+region+":"+mediaType, func(bgCtx context.Context) {
			_, _ = s.refreshProvidersFromProxy(bgCtx, mediaType, region, settings.Language)
		})
		return applyEnabled(cached)
	}
	fresh, err := s.refreshProvidersFromProxy(ctx, mediaType, region, settings.Language)
	if err != nil {
		return applyEnabled(cached)
	}
	return applyEnabled(fresh)
}

func (s *DiscoveryService) refreshProvidersFromProxy(ctx context.Context, mediaType, region, language string) ([]StreamingProvider, error) {
	if !s.client.IsConfigured() {
		return nil, ErrProxyNotConfigured
	}
	q := url.Values{}
	q.Set("language", language)
	q.Set("watch_region", region)
	body, err := s.client.Get(ctx, "/watch/providers/"+mediaType, q)
	if err != nil {
		s.setOffline(true, err.Error())
		return nil, err
	}
	s.setOffline(false, "")
	var parsed tmdbProviderListResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	providers := make([]StreamingProvider, 0, len(parsed.Results))
	for _, p := range parsed.Results {
		providers = append(providers, StreamingProvider{
			ProviderID:      p.ProviderID,
			Name:            p.ProviderName,
			LogoPath:        p.LogoPath,
			DisplayPriority: p.DisplayPriority,
			Region:          region,
			MediaType:       "both",
			Enabled:         true,
		})
	}
	_ = s.store.UpsertProviders(ctx, region, providers)
	return providers, nil
}

func (s *DiscoveryService) GetMoviesByProvider(ctx context.Context, providerID int, region string, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	region = strings.ToUpper(strings.TrimSpace(region))
	if len(region) != 2 {
		region = settings.Region
	}
	q := s.baseQuery(page)
	q.Set("with_watch_providers", strconv.Itoa(providerID))
	q.Set("watch_region", region)
	q.Set("sort_by", "popularity.desc")
	key := fmt.Sprintf("discover:movie:provider:%d:%s:%s:p%d", providerID, region, settings.Language, page)
	return s.fetchCachedList(ctx, key, "/discover/movie", q, "movie", settings.TTLs.ProviderDiscoverSecs, false)
}

func (s *DiscoveryService) GetTVShowsByProvider(ctx context.Context, providerID int, region string, page int) PagedMedia {
	if page < 1 {
		page = 1
	}
	settings := s.GetSettings()
	region = strings.ToUpper(strings.TrimSpace(region))
	if len(region) != 2 {
		region = settings.Region
	}
	q := s.baseQuery(page)
	q.Set("with_watch_providers", strconv.Itoa(providerID))
	q.Set("watch_region", region)
	q.Set("sort_by", "popularity.desc")
	key := fmt.Sprintf("discover:tv:provider:%d:%s:%s:p%d", providerID, region, settings.Language, page)
	return s.fetchCachedList(ctx, key, "/discover/tv", q, "tv", settings.TTLs.ProviderDiscoverSecs, false)
}

// --- Details, Similar & Search ---

func (s *DiscoveryService) getDetails(ctx context.Context, mediaType string, tmdbID int) (MediaDetail, error) {
	settings := s.GetSettings()
	cacheKey := fmt.Sprintf("detail:%s:%d:%s:%s", mediaType, tmdbID, settings.Language, settings.Region)
	now := s.nowFunc().Unix()

	decode := func(raw string) (MediaDetail, error) {
		var r tmdbDetailResponse
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return MediaDetail{}, err
		}
		gMap := s.genreNameMap(ctx)
		title := r.Title
		orig := r.OriginalTitle
		rel := r.ReleaseDate
		runtime := r.Runtime
		if mediaType == "tv" {
			title = r.Name
			orig = r.OriginalName
			rel = r.FirstAirDate
			if len(r.EpisodeRunTime) > 0 {
				runtime = r.EpisodeRunTime[0]
			}
		}
		year := 0
		if len(rel) >= 4 {
			year, _ = strconv.Atoi(rel[:4])
		}
		genreIDs := make([]int, 0, len(r.Genres))
		genres := make([]string, 0, len(r.Genres))
		for _, g := range r.Genres {
			genreIDs = append(genreIDs, g.ID)
			genres = append(genres, g.Name)
		}
		logoPath := ""
		if len(r.Images.Logos) > 0 {
			for _, l := range r.Images.Logos {
				if l.ISO6391 == "en" && l.FilePath != "" {
					logoPath = l.FilePath
					break
				}
			}
			if logoPath == "" {
				logoPath = r.Images.Logos[0].FilePath
			}
		}
		baseMedia := s.decorateMedia([]Media{{
			ID:               fmt.Sprintf("%s:%d", mediaType, r.ID),
			TMDBID:           r.ID,
			MediaType:        mediaType,
			Title:            title,
			OriginalTitle:    orig,
			Overview:         r.Overview,
			ReleaseDate:      rel,
			Year:             year,
			Rating:           r.VoteAverage,
			VoteCount:        r.VoteCount,
			PosterPath:       r.PosterPath,
			BackdropPath:     r.BackdropPath,
			LogoPath:         logoPath,
			GenreIDs:         genreIDs,
			Genres:           genres,
			Popularity:       r.Popularity,
			OriginalLanguage: r.OriginalLanguage,
		}}, true, true)[0]

		cast := make([]MediaCastMember, 0, 12)
		for i, c := range r.Credits.Cast {
			if i >= 12 {
				break
			}
			profileURL := ""
			if c.ProfilePath != "" {
				s.mu.RLock()
				builder := s.imageURLFunc
				s.mu.RUnlock()
				if builder != nil {
					profileURL = builder("profiles", "w185", c.ProfilePath)
				} else {
					profileURL = s.images.BuildRemoteURL("w185", c.ProfilePath)
				}
			}
			cast = append(cast, MediaCastMember{
				ID:          c.ID,
				Name:        c.Name,
				Character:   c.Character,
				ProfilePath: c.ProfilePath,
				ProfileURL:  profileURL,
			})
		}

		watchProviders := make([]WatchProviderAvailability, 0)
		if regionData, ok := r.WatchProviders.Results[settings.Region]; ok {
			addList := func(list []tmdbProviderEntry, offerType string) {
				for _, p := range list {
					logoURL := ""
					if p.LogoPath != "" {
						s.mu.RLock()
						builder := s.imageURLFunc
						s.mu.RUnlock()
						if builder != nil {
							logoURL = builder("providers", "w185", p.LogoPath)
						} else {
							logoURL = s.images.BuildRemoteURL("w185", p.LogoPath)
						}
					}
					watchProviders = append(watchProviders, WatchProviderAvailability{
						ProviderID:   p.ProviderID,
						ProviderName: p.ProviderName,
						LogoPath:     p.LogoPath,
						LogoURL:      logoURL,
						OfferType:    offerType,
					})
				}
			}
			addList(regionData.Flatrate, "flatrate")
			addList(regionData.Free, "free")
			addList(regionData.Ads, "ads")
			addList(regionData.Rent, "rent")
			addList(regionData.Buy, "buy")
		}

		similar := make([]Media, 0, len(r.Similar.Results))
		for _, item := range r.Similar.Results {
			similar = append(similar, normalizeListItem(item, mediaType, gMap))
		}
		recs := make([]Media, 0, len(r.Recommendations.Results))
		for _, item := range r.Recommendations.Results {
			recs = append(recs, normalizeListItem(item, mediaType, gMap))
		}

		seasons := make([]SeasonSummary, 0, len(r.Seasons))
		for _, sn := range r.Seasons {
			if sn.SeasonNumber < 0 || sn.EpisodeCount <= 0 {
				continue
			}
			posterURL := ""
			if sn.PosterPath != "" {
				s.mu.RLock()
				builder := s.imageURLFunc
				s.mu.RUnlock()
				if builder != nil {
					posterURL = builder("posters", "w342", sn.PosterPath)
				} else {
					posterURL = s.images.BuildRemoteURL("w342", sn.PosterPath)
				}
			}
			seasons = append(seasons, SeasonSummary{
				SeasonNumber: sn.SeasonNumber,
				Name:         sn.Name,
				Overview:     sn.Overview,
				PosterPath:   sn.PosterPath,
				PosterURL:    posterURL,
				AirDate:      sn.AirDate,
				EpisodeCount: sn.EpisodeCount,
			})
		}

		var collection *MediaCollection
		if r.BelongsToCollection != nil && r.BelongsToCollection.ID > 0 {
			cPoster := ""
			cBackdrop := ""
			s.mu.RLock()
			builder := s.imageURLFunc
			s.mu.RUnlock()
			if r.BelongsToCollection.PosterPath != "" {
				if builder != nil {
					cPoster = builder("posters", "w342", r.BelongsToCollection.PosterPath)
				} else {
					cPoster = s.images.BuildRemoteURL("w342", r.BelongsToCollection.PosterPath)
				}
			}
			if r.BelongsToCollection.BackdropPath != "" {
				if builder != nil {
					cBackdrop = builder("backdrops", "w780", r.BelongsToCollection.BackdropPath)
				} else {
					cBackdrop = s.images.BuildRemoteURL("w780", r.BelongsToCollection.BackdropPath)
				}
			}
			collection = &MediaCollection{
				ID:           r.BelongsToCollection.ID,
				Name:         r.BelongsToCollection.Name,
				PosterPath:   r.BelongsToCollection.PosterPath,
				PosterURL:    cPoster,
				BackdropPath: r.BelongsToCollection.BackdropPath,
				BackdropURL:  cBackdrop,
			}
		}

		return MediaDetail{
			Media:            baseMedia,
			Tagline:          r.Tagline,
			Status:           r.Status,
			Runtime:          runtime,
			NumberOfSeasons:  r.NumberOfSeasons,
			NumberOfEpisodes: r.NumberOfEpisodes,
			Seasons:          seasons,
			Collection:       collection,
			Cast:             cast,
			WatchProviders:   watchProviders,
			Similar:          s.decorateMedia(dedupeMedia(similar), true, false),
			Recommendations:  s.decorateMedia(dedupeMedia(recs), true, false),
			Homepage:         r.Homepage,
		}, nil
	}

	var cached *APICacheEntry
	if entry, err := s.store.GetAPICache(ctx, cacheKey); err == nil {
		cached = entry
		if entry.ExpiresAt > now {
			return decode(entry.ResponseJSON)
		}
	}

	q := url.Values{}
	q.Set("language", settings.Language)
	q.Set("append_to_response", "credits,images,similar,recommendations,watch/providers")
	body, err := s.client.Get(ctx, fmt.Sprintf("/%s/%d", mediaType, tmdbID), q)
	if err != nil {
		if cached != nil {
			s.setOffline(true, err.Error())
			return decode(cached.ResponseJSON)
		}
		return MediaDetail{}, err
	}
	s.setOffline(false, "")
	raw := string(body)
	_ = s.store.PutAPICache(ctx, cacheKey, raw, settings.TTLs.DetailsSeconds)
	return decode(raw)
}

func (s *DiscoveryService) GetMovieDetails(ctx context.Context, tmdbID int) (MediaDetail, error) {
	return s.getDetails(ctx, "movie", tmdbID)
}

func (s *DiscoveryService) GetTVDetails(ctx context.Context, tmdbID int) (MediaDetail, error) {
	return s.getDetails(ctx, "tv", tmdbID)
}

type tmdbSeasonResponse struct {
	Name         string `json:"name"`
	Overview     string `json:"overview"`
	AirDate      string `json:"air_date"`
	PosterPath   string `json:"poster_path"`
	SeasonNumber int    `json:"season_number"`
	Episodes     []struct {
		EpisodeNumber int     `json:"episode_number"`
		SeasonNumber  int     `json:"season_number"`
		Name          string  `json:"name"`
		Overview      string  `json:"overview"`
		AirDate       string  `json:"air_date"`
		Runtime       int     `json:"runtime"`
		StillPath     string  `json:"still_path"`
		VoteAverage   float64 `json:"vote_average"`
	} `json:"episodes"`
}

// GetTVSeasonEpisodes fetches and caches detailed episode metadata (stills, runtimes, overviews) for a TV season.
func (s *DiscoveryService) GetTVSeasonEpisodes(ctx context.Context, tmdbID int, seasonNumber int) (TVSeasonDetail, error) {
	settings := s.GetSettings()
	if tmdbID <= 0 || seasonNumber < 0 {
		return TVSeasonDetail{}, errors.New("invalid tv id or season number")
	}
	cacheKey := fmt.Sprintf("tv:season:%d:%d:%s", tmdbID, seasonNumber, settings.Language)
	now := s.nowFunc().Unix()

	decode := func(raw string) (TVSeasonDetail, error) {
		var r tmdbSeasonResponse
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return TVSeasonDetail{}, err
		}
		s.mu.RLock()
		builder := s.imageURLFunc
		s.mu.RUnlock()

		imgURL := func(kind, size, path string) string {
			if path == "" {
				return ""
			}
			if builder != nil {
				return builder(kind, size, path)
			}
			return s.images.BuildRemoteURL(size, path)
		}

		episodes := make([]TVEpisode, 0, len(r.Episodes))
		for _, ep := range r.Episodes {
			sn := ep.SeasonNumber
			if sn == 0 && seasonNumber > 0 {
				sn = seasonNumber
			}
			episodes = append(episodes, TVEpisode{
				EpisodeNumber: ep.EpisodeNumber,
				SeasonNumber:  sn,
				Name:          ep.Name,
				Overview:      ep.Overview,
				AirDate:       ep.AirDate,
				Runtime:       ep.Runtime,
				StillPath:     ep.StillPath,
				StillURL:      imgURL("backdrops", "w300", ep.StillPath),
				Rating:        ep.VoteAverage,
			})
		}

		return TVSeasonDetail{
			TMDBID:       tmdbID,
			SeasonNumber: seasonNumber,
			Name:         r.Name,
			Overview:     r.Overview,
			AirDate:      r.AirDate,
			PosterPath:   r.PosterPath,
			PosterURL:    imgURL("posters", "w342", r.PosterPath),
			Episodes:     episodes,
		}, nil
	}

	var cached *APICacheEntry
	if entry, err := s.store.GetAPICache(ctx, cacheKey); err == nil {
		cached = entry
		if entry.ExpiresAt > now {
			return decode(entry.ResponseJSON)
		}
	}

	q := url.Values{}
	q.Set("language", settings.Language)
	body, err := s.client.Get(ctx, fmt.Sprintf("/tv/%d/season/%d", tmdbID, seasonNumber), q)
	if err != nil {
		if cached != nil {
			s.setOffline(true, err.Error())
			return decode(cached.ResponseJSON)
		}
		return TVSeasonDetail{}, err
	}
	s.setOffline(false, "")
	raw := string(body)
	_ = s.store.PutAPICache(ctx, cacheKey, raw, settings.TTLs.DetailsSeconds)
	return decode(raw)
}

type tmdbCollectionResponse struct {
	ID           int            `json:"id"`
	Name         string         `json:"name"`
	Overview     string         `json:"overview"`
	PosterPath   string         `json:"poster_path"`
	BackdropPath string         `json:"backdrop_path"`
	Parts        []tmdbListItem `json:"parts"`
}

// GetCollectionDetails fetches and caches all movie parts belonging to a TMDB collection (e.g., Part 1, Part 2, Part 3).
func (s *DiscoveryService) GetCollectionDetails(ctx context.Context, collectionID int) (MediaCollection, error) {
	settings := s.GetSettings()
	if collectionID <= 0 {
		return MediaCollection{}, errors.New("invalid collection id")
	}
	cacheKey := fmt.Sprintf("collection:%d:%s", collectionID, settings.Language)
	now := s.nowFunc().Unix()
	gMap := s.genreNameMap(ctx)

	decode := func(raw string) (MediaCollection, error) {
		var r tmdbCollectionResponse
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return MediaCollection{}, err
		}
		s.mu.RLock()
		builder := s.imageURLFunc
		s.mu.RUnlock()

		imgURL := func(kind, size, path string) string {
			if path == "" {
				return ""
			}
			if builder != nil {
				return builder(kind, size, path)
			}
			return s.images.BuildRemoteURL(size, path)
		}

		parts := make([]Media, 0, len(r.Parts))
		for _, p := range r.Parts {
			parts = append(parts, normalizeListItem(p, "movie", gMap))
		}
		return MediaCollection{
			ID:           r.ID,
			Name:         r.Name,
			Overview:     r.Overview,
			PosterPath:   r.PosterPath,
			PosterURL:    imgURL("posters", "w342", r.PosterPath),
			BackdropPath: r.BackdropPath,
			BackdropURL:  imgURL("backdrops", "w780", r.BackdropPath),
			Parts:        s.decorateMedia(dedupeMedia(parts), true, false),
		}, nil
	}

	var cached *APICacheEntry
	if entry, err := s.store.GetAPICache(ctx, cacheKey); err == nil {
		cached = entry
		if entry.ExpiresAt > now {
			return decode(entry.ResponseJSON)
		}
	}

	q := url.Values{}
	q.Set("language", settings.Language)
	body, err := s.client.Get(ctx, fmt.Sprintf("/collection/%d", collectionID), q)
	if err != nil {
		if cached != nil {
			s.setOffline(true, err.Error())
			return decode(cached.ResponseJSON)
		}
		return MediaCollection{}, err
	}
	s.setOffline(false, "")
	raw := string(body)
	_ = s.store.PutAPICache(ctx, cacheKey, raw, settings.TTLs.DetailsSeconds)
	return decode(raw)
}

func (s *DiscoveryService) GetSimilarMovies(ctx context.Context, tmdbID int) PagedMedia {
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("similar:movie:%d:%s", tmdbID, settings.Language), fmt.Sprintf("/movie/%d/similar", tmdbID), s.baseQuery(1), "movie", settings.TTLs.RecommendationsSeconds, false)
}

func (s *DiscoveryService) GetSimilarTVShows(ctx context.Context, tmdbID int) PagedMedia {
	settings := s.GetSettings()
	return s.fetchCachedList(ctx, fmt.Sprintf("similar:tv:%d:%s", tmdbID, settings.Language), fmt.Sprintf("/tv/%d/similar", tmdbID), s.baseQuery(1), "tv", settings.TTLs.RecommendationsSeconds, false)
}

// SearchMedia queries TMDB multi-search via proxy with 24h local caching.
func (s *DiscoveryService) SearchMedia(ctx context.Context, query string) PagedMedia {
	qText := strings.TrimSpace(query)
	if qText == "" {
		return PagedMedia{Items: []Media{}}
	}
	settings := s.GetSettings()
	q := url.Values{}
	q.Set("query", qText)
	q.Set("language", settings.Language)
	q.Set("include_adult", "false")
	cacheKey := "search:multi:" + strings.ToLower(qText) + ":" + settings.Language
	return s.fetchCachedList(ctx, cacheKey, "/search/multi", q, "", settings.TTLs.SearchSeconds, false)
}

// --- Homepage Assembly (Instant Cached Render + Background Sync) ---

func (s *DiscoveryService) GetHomepage(ctx context.Context) HomepagePayload {
	settings := s.GetSettings()
	now := s.nowFunc().Unix()
	const cacheKey = "homepage:main"

	if entry, err := s.store.GetHomepageCache(ctx, cacheKey); err == nil {
		var payload HomepagePayload
		if json.Unmarshal([]byte(entry.ResponseJSON), &payload) == nil && payload.Version == homepageSchemaVersion {
			payload.Sync = s.SyncStatus()
			payload.Offline = payload.Sync.Offline
			payload.Stale = entry.ExpiresAt <= now
			payload.Hero.Items = s.decorateMedia(payload.Hero.Items, true, true)
			for i := range payload.Sections {
				payload.Sections[i].Items = s.decorateMedia(payload.Sections[i].Items, i < 4, false)
				if payload.Sections[i].Provider != nil {
					dp := s.decorateProviders([]StreamingProvider{*payload.Sections[i].Provider})
					payload.Sections[i].Provider = &dp[0]
				}
			}
			payload.Providers = s.decorateProviders(payload.Providers)
			if payload.Stale {
				s.runBackgroundJob("homepage:refresh", func(bgCtx context.Context) {
					_, _ = s.RefreshHomepage(bgCtx)
				})
			}
			return payload
		}
	}

	// First-time startup or empty cache: build homepage from whatever is cached / proxy.
	payload := s.buildHomepage(ctx, settings, false)
	if len(payload.Hero.Items) > 0 || len(payload.Sections) > 0 {
		if raw, err := json.Marshal(payload); err == nil {
			_ = s.store.PutHomepageCache(ctx, cacheKey, string(raw), homepageSchemaVersion, settings.TTLs.TrendingSeconds)
		}
	}
	return payload
}

// RefreshHomepage forces a fresh sync of homepage sections, hero, genres, and providers.
func (s *DiscoveryService) RefreshHomepage(ctx context.Context) (HomepagePayload, error) {
	settings := s.GetSettings()
	if !s.client.IsConfigured() {
		s.setOffline(true, ErrProxyNotConfigured.Error())
		return s.GetHomepage(ctx), ErrProxyNotConfigured
	}
	payload := s.buildHomepage(ctx, settings, true)
	if raw, err := json.Marshal(payload); err == nil {
		_ = s.store.PutHomepageCache(ctx, "homepage:main", string(raw), homepageSchemaVersion, settings.TTLs.TrendingSeconds)
	}
	return payload, nil
}

func sectionEnabled(enabledList []string, id string) bool {
	if len(enabledList) == 0 {
		return true
	}
	for _, e := range enabledList {
		if e == id {
			return true
		}
	}
	return false
}

func (s *DiscoveryService) buildHomepage(ctx context.Context, settings DiscoverySettings, force bool) HomepagePayload {
	now := s.nowFunc().Unix()
	hero := s.GetHeroBanner(ctx, force)
	movieGenres := s.GetMovieGenres(ctx)
	tvGenres := s.GetTVGenres(ctx)
	providers := s.GetStreamingProviders(ctx, "movie", settings.Region)

	sections := make([]HomepageSection, 0, 24)
	addRail := func(id, typ, title, subtitle, mediaType string, page PagedMedia) {
		if len(page.Items) == 0 {
			return
		}
		sections = append(sections, HomepageSection{
			ID:         id,
			Type:       typ,
			Title:      title,
			Subtitle:   subtitle,
			MediaType:  mediaType,
			Items:      page.Items,
			Page:       page.Page,
			TotalPages: page.TotalPages,
			Stale:      page.Stale,
			UpdatedAt:  page.UpdatedAt,
		})
	}

	// Core Homepage Rails
	if sectionEnabled(settings.EnabledSections, "trending_movies") {
		addRail("trending_movies", "rail", "Trending Movies", "Today's most talked-about films", "movie", s.GetTrendingMovies(ctx))
	}
	if sectionEnabled(settings.EnabledSections, "trending_tv") {
		addRail("trending_tv", "rail", "Trending TV Shows", "Series everyone is watching", "tv", s.GetTrendingTVShows(ctx))
	}
	if sectionEnabled(settings.EnabledSections, "popular_movies") {
		addRail("popular_movies", "rail", "Popular Movies", "Audience favorites", "movie", s.GetPopularMovies(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "popular_tv") {
		addRail("popular_tv", "rail", "Popular TV Shows", "Top trending series", "tv", s.GetPopularTVShows(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "now_playing_movies") {
		addRail("now_playing_movies", "rail", "Now Playing", "In theaters now", "movie", s.GetNowPlayingMovies(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "upcoming_movies") {
		addRail("upcoming_movies", "rail", "Upcoming Movies", "Coming soon to theaters", "movie", s.GetUpcomingMovies(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "top_rated_movies") {
		addRail("top_rated_movies", "rail", "Top Rated Movies", "Critically acclaimed cinema", "movie", s.GetTopRatedMovies(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "top_rated_tv") {
		addRail("top_rated_tv", "rail", "Top Rated TV Shows", "Highest rated series", "tv", s.GetTopRatedTVShows(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "on_the_air_tv") {
		addRail("on_the_air_tv", "rail", "Currently Airing TV", "New episodes releasing", "tv", s.GetOnTheAirTVShows(ctx, 1))
	}
	if sectionEnabled(settings.EnabledSections, "airing_today_tv") {
		addRail("airing_today_tv", "rail", "Airing Today", "Fresh episodes today", "tv", s.GetAiringTodayTVShows(ctx, 1))
	}

	// Local Personalization: Recommended for You / Watchlist (never sent to proxy)
	if len(settings.WatchlistIDs) > 0 {
		wl := make([]Media, 0, len(settings.WatchlistIDs))
		for _, id := range settings.WatchlistIDs {
			if m, _, err := s.store.GetMedia(ctx, id); err == nil && m != nil {
				wl = append(wl, *m)
			}
		}
		if len(wl) > 0 {
			sections = append(sections, HomepageSection{
				ID:        "watchlist",
				Type:      "discovery_rail",
				Title:     "Your Watchlist",
				Subtitle:  "Saved locally on this device",
				MediaType: "mixed",
				Items:     s.decorateMedia(wl, true, false),
			})
		}
	}

	// Regional & Curated Discovery Rails
	if sectionEnabled(settings.EnabledSections, "indian_movies") {
		q := s.baseQuery(1)
		q.Set("with_origin_country", "IN")
		q.Set("sort_by", "popularity.desc")
		addRail("indian_movies", "discovery_rail", "Popular Indian Movies", "Trending cinema from India", "movie",
			s.fetchCachedList(ctx, "discover:indian_movies:"+settings.Language, "/discover/movie", q, "movie", settings.TTLs.PopularSeconds, force))
	}
	if sectionEnabled(settings.EnabledSections, "indian_tv") {
		q := s.baseQuery(1)
		q.Set("with_origin_country", "IN")
		q.Set("sort_by", "popularity.desc")
		addRail("indian_tv", "discovery_rail", "Popular Indian TV Shows", "Series & originals from India", "tv",
			s.fetchCachedList(ctx, "discover:indian_tv:"+settings.Language, "/discover/tv", q, "tv", settings.TTLs.PopularSeconds, force))
	}
	if sectionEnabled(settings.EnabledSections, "hidden_gems") {
		q := s.baseQuery(1)
		q.Set("vote_average.gte", "7.8")
		q.Set("vote_count.gte", "150")
		q.Set("vote_count.lte", "2500")
		q.Set("sort_by", "vote_average.desc")
		addRail("hidden_gems", "discovery_rail", "Hidden Gems", "Highly rated lesser-known films", "movie",
			s.fetchCachedList(ctx, "discover:hidden_gems:"+settings.Language, "/discover/movie", q, "movie", settings.TTLs.PopularSeconds, force))
	}

	// Dynamic Genre-Based Discovery Rails (matched strictly from TMDB's returned genre list)
	if sectionEnabled(settings.EnabledSections, "genres") && settings.MaxGenreRails > 0 {
		genreLimit := settings.MaxGenreRails
		if genreLimit > len(movieGenres) {
			genreLimit = len(movieGenres)
		}
		for i := 0; i < genreLimit; i++ {
			g := movieGenres[i]
			page := s.GetMoviesByGenre(ctx, g.ID, 1)
			if len(page.Items) == 0 {
				continue
			}
			sections = append(sections, HomepageSection{
				ID:         fmt.Sprintf("genre_movie_%d", g.ID),
				Type:       "genre_rail",
				Title:      g.Name,
				Subtitle:   "Movie genre",
				MediaType:  "movie",
				GenreID:    g.ID,
				Items:      page.Items,
				Page:       page.Page,
				TotalPages: page.TotalPages,
				Stale:      page.Stale,
				UpdatedAt:  page.UpdatedAt,
			})
		}
	}

	// Dynamic OTT / Streaming Provider Rails (strictly from TMDB's region-specific provider list)
	if sectionEnabled(settings.EnabledSections, "providers") && settings.MaxProviderRails > 0 {
		added := 0
		for _, p := range providers {
			if !p.Enabled {
				continue
			}
			if added >= settings.MaxProviderRails {
				break
			}
			page := s.GetMoviesByProvider(ctx, p.ProviderID, settings.Region, 1)
			if len(page.Items) == 0 {
				continue
			}
			pc := p
			sections = append(sections, HomepageSection{
				ID:         fmt.Sprintf("provider_%d_%s", p.ProviderID, settings.Region),
				Type:       "provider_rail",
				Title:      fmt.Sprintf("Popular on %s", p.Name),
				Subtitle:   fmt.Sprintf("Availability metadata • Region %s", settings.Region),
				MediaType:  "movie",
				Provider:   &pc,
				Items:      page.Items,
				Page:       page.Page,
				TotalPages: page.TotalPages,
				Stale:      page.Stale,
				UpdatedAt:  page.UpdatedAt,
			})
			added++
		}
	}

	sync := s.SyncStatus()
	return HomepagePayload{
		Version:     homepageSchemaVersion,
		GeneratedAt: now,
		ExpiresAt:   now + settings.TTLs.TrendingSeconds,
		Offline:     sync.Offline,
		Stale:       hero.Stale || sync.Offline,
		Region:      settings.Region,
		Language:    settings.Language,
		Hero:        hero,
		Sections:    sections,
		MovieGenres: movieGenres,
		TVGenres:    tvGenres,
		Providers:   providers,
		Sync:        sync,
		Error:       sync.LastError,
	}
}

package backend

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func newMockTMDBProxy(t *testing.T) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/healthz":
			_, _ = w.Write([]byte(`{"status":"ok","stateless":true}`))
		case "/api/tmdb/trending/all/day":
			_, _ = w.Write([]byte(`{"page":1,"total_pages":1,"total_results":2,"results":[
				{"id":1,"media_type":"movie","title":"Orbit One","overview":"Space drama","release_date":"2026-05-01","vote_average":8.4,"poster_path":"/p1.jpg","backdrop_path":"/b1.jpg","genre_ids":[28,878]},
				{"id":2,"media_type":"tv","name":"Night Signal","overview":"Sci-fi mystery","first_air_date":"2026-02-10","vote_average":8.8,"poster_path":"/p2.jpg","backdrop_path":"/b2.jpg","genre_ids":[18]}
			]}`))
		case "/api/tmdb/trending/movie/day", "/api/tmdb/movie/popular", "/api/tmdb/movie/top_rated", "/api/tmdb/movie/now_playing", "/api/tmdb/movie/upcoming", "/api/tmdb/discover/movie":
			_, _ = w.Write([]byte(`{"page":1,"total_pages":2,"total_results":2,"results":[
				{"id":10,"title":"Alpha Film","overview":"Action movie","release_date":"2026-03-01","vote_average":7.9,"poster_path":"/a.jpg","backdrop_path":"/ab.jpg","genre_ids":[28]},
				{"id":10,"title":"Alpha Film","overview":"Duplicate should dedupe","release_date":"2026-03-01","vote_average":7.9,"poster_path":"/a.jpg","backdrop_path":"/ab.jpg","genre_ids":[28]},
				{"id":11,"title":"Beta Film","overview":"Drama movie","release_date":"2025-11-12","vote_average":8.1,"poster_path":"/b.jpg","backdrop_path":"/bb.jpg","genre_ids":[18]}
			]}`))
		case "/api/tmdb/trending/tv/day", "/api/tmdb/tv/popular", "/api/tmdb/tv/top_rated", "/api/tmdb/tv/on_the_air", "/api/tmdb/tv/airing_today", "/api/tmdb/discover/tv":
			_, _ = w.Write([]byte(`{"page":1,"total_pages":1,"total_results":1,"results":[
				{"id":20,"name":"Gamma Series","overview":"Thriller series","first_air_date":"2026-01-20","vote_average":8.6,"poster_path":"/g.jpg","backdrop_path":"/gb.jpg","genre_ids":[18]}
			]}`))
		case "/api/tmdb/genre/movie/list":
			_, _ = w.Write([]byte(`{"genres":[{"id":28,"name":"Action"},{"id":18,"name":"Drama"},{"id":878,"name":"Science Fiction"}]}`))
		case "/api/tmdb/genre/tv/list":
			_, _ = w.Write([]byte(`{"genres":[{"id":18,"name":"Drama"},{"id":10765,"name":"Sci-Fi & Fantasy"}]}`))
		case "/api/tmdb/watch/providers/movie", "/api/tmdb/watch/providers/tv":
			_, _ = w.Write([]byte(`{"results":[
				{"provider_id":8,"provider_name":"Netflix","logo_path":"/nf.png","display_priority":1},
				{"provider_id":119,"provider_name":"Amazon Prime Video","logo_path":"/pv.png","display_priority":2}
			]}`))
		case "/api/tmdb/movie/1/images", "/api/tmdb/tv/2/images":
			_, _ = w.Write([]byte(`{"logos":[{"file_path":"/logo1.png","iso_639_1":"en"}]}`))
		case "/api/tmdb/search/multi":
			_, _ = w.Write([]byte(`{"page":1,"total_pages":1,"total_results":1,"results":[
				{"id":99,"media_type":"movie","title":"Search Hit","release_date":"2026-06-01","vote_average":7.5,"poster_path":"/s.jpg"}
			]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"status_message":"not found"}`))
		}
	}))
	t.Cleanup(srv.Close)
	return srv, &hits
}

func newTestDiscoveryService(t *testing.T, proxyURL string) (*DiscoveryService, string) {
	t.Helper()
	dir := t.TempDir()
	cfg, err := NewConfigManager(filepath.Join(dir, "config.json"))
	if err != nil {
		t.Fatalf("NewConfigManager: %v", err)
	}
	settings := DefaultSettings()
	settings.Discovery.ProxyBaseURL = proxyURL
	settings.Discovery.Region = "IN"
	settings.Discovery.MaxGenreRails = 2
	settings.Discovery.MaxProviderRails = 2
	if _, err := cfg.Save(settings); err != nil {
		t.Fatalf("Save settings: %v", err)
	}
	svc, err := NewDiscoveryService(cfg, dir)
	if err != nil {
		t.Fatalf("NewDiscoveryService: %v", err)
	}
	t.Cleanup(svc.Close)
	return svc, dir
}

func TestDailyHeroCacheKeyAndRefresh(t *testing.T) {
	fixed := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	key, dateKey, tz := DailyHeroCacheKey(fixed, "Asia/Kolkata")
	if key != "homepage:hero:2026-12-22" || dateKey != "2026-12-22" || tz != "Asia/Kolkata" {
		t.Fatalf("unexpected hero key: %s / %s / %s", key, dateKey, tz)
	}

	proxy, hits := newMockTMDBProxy(t)
	svc, _ := newTestDiscoveryService(t, proxy.URL)
	svc.nowFunc = func() time.Time { return fixed }

	// First call fetches from proxy
	h1 := svc.GetHeroBanner(context.Background(), false)
	if len(h1.Items) != 2 {
		t.Fatalf("expected 2 hero items, got %d", len(h1.Items))
	}
	if h1.Items[0].LogoPath != "/logo1.png" {
		t.Fatalf("expected hero logo path, got %q", h1.Items[0].LogoPath)
	}
	afterFirst := hits.Load()

	// Second call same day hits SQLite cache without hitting proxy
	h2 := svc.GetHeroBanner(context.Background(), false)
	if h2.Stale {
		t.Fatalf("expected fresh daily hero cache hit")
	}
	if hits.Load() != afterFirst {
		t.Fatalf("expected zero additional proxy calls on same-day hero hit")
	}

	// +23 hours later (even near midnight) still strictly within 24h TTL -> ZERO proxy calls
	within24h := fixed.Add(23 * time.Hour)
	svc.nowFunc = func() time.Time { return within24h }
	hMid := svc.GetHeroBanner(context.Background(), false)
	if hMid.Stale {
		t.Fatalf("expected non-stale hero within 24h TTL")
	}
	if hits.Load() != afterFirst {
		t.Fatalf("expected zero additional proxy calls within 24h TTL, got %d vs %d", hits.Load(), afterFirst)
	}

	// Next day (+25h) keeps showing previous day's hero (stale) until refresh completes
	nextDay := fixed.Add(25 * time.Hour)
	svc.nowFunc = func() time.Time { return nextDay }
	h3 := svc.GetHeroBanner(context.Background(), false)
	if len(h3.Items) != 2 || !h3.Stale {
		t.Fatalf("expected previous day's stale hero while refreshing, got len=%d stale=%v", len(h3.Items), h3.Stale)
	}
}

func TestHomepageCacheDedupeOfflineAndFilters(t *testing.T) {
	proxy, _ := newMockTMDBProxy(t)
	svc, _ := newTestDiscoveryService(t, proxy.URL)

	// 1. First-time startup builds full data-driven homepage
	hp := svc.GetHomepage(context.Background())
	if len(hp.Hero.Items) == 0 || len(hp.Sections) == 0 {
		t.Fatalf("expected populated homepage, got hero=%d sections=%d", len(hp.Hero.Items), len(hp.Sections))
	}
	if len(hp.MovieGenres) != 3 {
		t.Fatalf("expected 3 dynamic movie genres, got %d", len(hp.MovieGenres))
	}
	if len(hp.Providers) != 2 {
		t.Fatalf("expected 2 dynamic providers, got %d", len(hp.Providers))
	}
	// Verify trending rails are NOT duplicated below hero, upcoming is removed, and popular_movies is deduped
	for _, sec := range hp.Sections {
		if sec.ID == "trending_movies" || sec.ID == "trending_tv" || sec.ID == "upcoming_movies" {
			t.Fatalf("expected %s to be omitted from homepage sections", sec.ID)
		}
		if sec.ID == "popular_movies" && len(sec.Items) != 2 {
			t.Fatalf("expected deduped popular_movies len=2, got %d", len(sec.Items))
		}
	}

	// 2. Disable a provider and verify filtering flag
	ds := svc.GetSettings()
	ds.DisabledProviderIDs = []int{8}
	if _, err := svc.SaveSettings(ds); err != nil {
		t.Fatalf("SaveSettings: %v", err)
	}
	provs := svc.GetStreamingProviders(context.Background(), "movie", "IN")
	for _, p := range provs {
		if p.ProviderID == 8 && p.Enabled {
			t.Fatalf("expected provider 8 to be disabled")
		}
		if p.ProviderID == 119 && !p.Enabled {
			t.Fatalf("expected provider 119 to remain enabled")
		}
	}

	// 3. Offline startup still returns cached homepage without clearing cache
	proxy.Close()
	hpOffline := svc.GetHomepage(context.Background())
	if len(hpOffline.Sections) == 0 {
		t.Fatalf("expected cached homepage sections preserved offline")
	}

	// 4. Verify SQLite stats populated
	stats := svc.GetCacheStatus()
	if stats.APICacheEntries == 0 || stats.HomepageEntries == 0 || stats.MediaEntries == 0 {
		t.Fatalf("expected populated sqlite stats: %+v", stats)
	}
}

func TestProxyClientRateLimitRetry(t *testing.T) {
	var attempts atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := attempts.Add(1)
		if n == 1 {
			w.Header().Set("Retry-After", "1")
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte(`{"status_message":"rate limited"}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	client := NewTMDBProxyClient(srv.URL, "")
	body, err := client.Get(context.Background(), "/movie/popular", nil)
	if err != nil {
		t.Fatalf("expected retry success after 429, got %v", err)
	}
	if string(body) != `{"ok":true}` {
		t.Fatalf("unexpected body: %s", string(body))
	}
	if attempts.Load() != 2 {
		t.Fatalf("expected 2 attempts, got %d", attempts.Load())
	}
}

func TestImageCacheHitMissAndLRUEviction(t *testing.T) {
	var downloads atomic.Int32
	imgSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		downloads.Add(1)
		w.Header().Set("Content-Type", "image/jpeg")
		// Write ~2 KiB deterministic payload
		buf := make([]byte, 2048)
		for i := range buf {
			buf[i] = byte(i % 251)
		}
		_, _ = w.Write(buf)
	}))
	defer imgSrv.Close()

	dir := t.TempDir()
	store, err := NewDiscoveryStore(filepath.Join(dir, "discovery.db"))
	if err != nil {
		t.Fatalf("NewDiscoveryStore: %v", err)
	}
	settings := DefaultDiscoverySettings()
	settings.ImageBaseURL = imgSrv.URL
	settings.ImageConcurrency = 1
	mgr, err := NewImageCacheManager(store, filepath.Join(dir, "images"), settings)
	if err != nil {
		t.Fatalf("NewImageCacheManager: %v", err)
	}
	defer mgr.Close()

	// Miss -> download
	p1, err := mgr.DownloadNow(context.Background(), "posters", "w500", "/one.jpg")
	if err != nil {
		t.Fatalf("DownloadNow one: %v", err)
	}
	if downloads.Load() != 1 {
		t.Fatalf("expected 1 download, got %d", downloads.Load())
	}
	// Hit -> no re-download
	p1Again, err := mgr.DownloadNow(context.Background(), "posters", "w500", "/one.jpg")
	if err != nil || p1Again != p1 {
		t.Fatalf("expected cache hit returning %s, got %s err=%v", p1, p1Again, err)
	}
	if downloads.Load() != 1 {
		t.Fatalf("expected no re-download on cache hit")
	}

	// Second image + LRU eviction when maxBytes forces eviction of oldest
	p2, err := mgr.DownloadNow(context.Background(), "posters", "w500", "/two.jpg")
	if err != nil {
		t.Fatalf("DownloadNow two: %v", err)
	}
	// Force older last_accessed on image 1
	key1 := ImageCacheKey("posters", "w500", "/one.jpg")
	if err := store.execSQL(context.Background(), fmt.Sprintf("UPDATE image_cache SET last_accessed = 100 WHERE image_key = %s;", sqlTextLiteral(key1))); err != nil {
		t.Fatalf("update last_accessed: %v", err)
	}
	mgr.mu.Lock()
	mgr.maxBytes = 2500
	mgr.mu.Unlock()
	mgr.EvictIfNeeded()

	if _, err := os.Stat(p1); !os.IsNotExist(err) {
		t.Fatalf("expected oldest image %s to be evicted", p1)
	}
	if _, err := os.Stat(p2); err != nil {
		t.Fatalf("expected newest image %s to remain cached: %v", p2, err)
	}
}

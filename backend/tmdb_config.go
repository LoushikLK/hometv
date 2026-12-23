package backend

import (
	"fmt"
	"strings"
	"time"
)

// DefaultDiscoveryRegion is the initial default watch provider region (India).
const DefaultDiscoveryRegion = "IN"

// DefaultDiscoveryLanguage is the initial default TMDB language.
const DefaultDiscoveryLanguage = "en-US"

// DefaultTMDBImageBaseURL is TMDB's public image CDN base URL.
const DefaultTMDBImageBaseURL = "https://image.tmdb.org/t/p"

// DiscoveryTTLs holds configurable cache expiration durations (in seconds).
type DiscoveryTTLs struct {
	HeroSeconds            int64 `json:"heroSeconds"`            // 24h
	TrendingSeconds        int64 `json:"trendingSeconds"`        // 6h
	PopularSeconds         int64 `json:"popularSeconds"`         // 12h
	GenresSeconds          int64 `json:"genresSeconds"`          // 30d
	GenreDiscoverSeconds   int64 `json:"genreDiscoverSeconds"`   // 12h
	ProvidersSeconds       int64 `json:"providersSeconds"`       // 7d
	ProviderDiscoverSecs   int64 `json:"providerDiscoverSecs"`   // 12h
	DetailsSeconds         int64 `json:"detailsSeconds"`         // 7d
	RecommendationsSeconds int64 `json:"recommendationsSeconds"` // 3d
	SearchSeconds          int64 `json:"searchSeconds"`          // 24h
	ImageSeconds           int64 `json:"imageSeconds"`           // 30d
}

// DiscoverySettings stores user-configurable TMDB discovery and caching settings.
type DiscoverySettings struct {
	ProxyBaseURL         string        `json:"proxyBaseUrl"`
	ProxyAuthToken       string        `json:"proxyAuthToken,omitempty"`
	ImageBaseURL         string        `json:"imageBaseUrl"`
	Region               string        `json:"region"`
	Language             string        `json:"language"`
	Timezone             string        `json:"timezone"` // "local" or IANA tz e.g. "Asia/Kolkata"
	MaxImageCacheMB      int           `json:"maxImageCacheMB"`
	ImageConcurrency     int           `json:"imageConcurrency"`
	BackgroundRefreshMin int           `json:"backgroundRefreshMin"`
	EnabledSections      []string      `json:"enabledSections"`
	DisabledProviderIDs  []int         `json:"disabledProviderIds"`
	MaxGenreRails        int           `json:"maxGenreRails"`
	MaxProviderRails     int           `json:"maxProviderRails"`
	WatchHistoryIDs      []string      `json:"watchHistoryIds,omitempty"`
	WatchlistIDs         []string      `json:"watchlistIds,omitempty"`
	TTLs                 DiscoveryTTLs `json:"ttls"`
}

// DefaultDiscoveryTTLs returns the recommended default TTLs.
func DefaultDiscoveryTTLs() DiscoveryTTLs {
	return DiscoveryTTLs{
		HeroSeconds:            24 * 3600,
		TrendingSeconds:        6 * 3600,
		PopularSeconds:         12 * 3600,
		GenresSeconds:          30 * 24 * 3600,
		GenreDiscoverSeconds:   12 * 3600,
		ProvidersSeconds:       7 * 24 * 3600,
		ProviderDiscoverSecs:   12 * 3600,
		DetailsSeconds:         7 * 24 * 3600,
		RecommendationsSeconds: 3 * 24 * 3600,
		SearchSeconds:          24 * 3600,
		ImageSeconds:           30 * 24 * 3600,
	}
}

// DefaultDiscoverySettings returns safe, offline-friendly defaults.
func DefaultDiscoverySettings() DiscoverySettings {
	return DiscoverySettings{
		ProxyBaseURL:         "",
		ImageBaseURL:         DefaultTMDBImageBaseURL,
		Region:               DefaultDiscoveryRegion,
		Language:             DefaultDiscoveryLanguage,
		Timezone:             "local",
		MaxImageCacheMB:      512,
		ImageConcurrency:     4,
		BackgroundRefreshMin: 30,
		EnabledSections: []string{
			"trending_movies",
			"trending_tv",
			"popular_movies",
			"popular_tv",
			"top_rated_movies",
			"top_rated_tv",
			"now_playing_movies",
			"upcoming_movies",
			"on_the_air_tv",
			"airing_today_tv",
			"indian_movies",
			"indian_tv",
			"hidden_gems",
			"popular_animation",
			"popular_documentaries",
			"popular_horror",
			"popular_action",
			"popular_scifi",
			"family_movies",
			"popular_anime",
			"providers",
			"genres",
		},
		DisabledProviderIDs: []int{},
		MaxGenreRails:       8,
		MaxProviderRails:    6,
		WatchHistoryIDs:     []string{},
		WatchlistIDs:        []string{},
		TTLs:                DefaultDiscoveryTTLs(),
	}
}

// NormalizeDiscoverySettings fills missing fields and enforces safe bounds.
func NormalizeDiscoverySettings(d *DiscoverySettings) {
	def := DefaultDiscoverySettings()
	d.ProxyBaseURL = strings.TrimRight(strings.TrimSpace(d.ProxyBaseURL), "/")
	d.ProxyAuthToken = strings.TrimSpace(d.ProxyAuthToken)
	d.ImageBaseURL = strings.TrimRight(strings.TrimSpace(d.ImageBaseURL), "/")
	if d.ImageBaseURL == "" {
		d.ImageBaseURL = def.ImageBaseURL
	}
	d.Region = strings.ToUpper(strings.TrimSpace(d.Region))
	if len(d.Region) != 2 {
		d.Region = def.Region
	}
	d.Language = strings.TrimSpace(d.Language)
	if d.Language == "" {
		d.Language = def.Language
	}
	d.Timezone = strings.TrimSpace(d.Timezone)
	if d.Timezone == "" {
		d.Timezone = def.Timezone
	}
	if d.MaxImageCacheMB < 64 {
		d.MaxImageCacheMB = def.MaxImageCacheMB
	}
	if d.MaxImageCacheMB > 8192 {
		d.MaxImageCacheMB = 8192
	}
	if d.ImageConcurrency < 1 {
		d.ImageConcurrency = def.ImageConcurrency
	}
	if d.ImageConcurrency > 12 {
		d.ImageConcurrency = 12
	}
	if d.BackgroundRefreshMin < 5 {
		d.BackgroundRefreshMin = def.BackgroundRefreshMin
	}
	if d.EnabledSections == nil {
		d.EnabledSections = def.EnabledSections
	}
	if d.DisabledProviderIDs == nil {
		d.DisabledProviderIDs = []int{}
	}
	if d.MaxGenreRails < 0 {
		d.MaxGenreRails = def.MaxGenreRails
	}
	if d.MaxProviderRails < 0 {
		d.MaxProviderRails = def.MaxProviderRails
	}
	if d.WatchHistoryIDs == nil {
		d.WatchHistoryIDs = []string{}
	}
	if d.WatchlistIDs == nil {
		d.WatchlistIDs = []string{}
	}
	if d.TTLs.HeroSeconds <= 0 {
		d.TTLs.HeroSeconds = def.TTLs.HeroSeconds
	}
	if d.TTLs.TrendingSeconds <= 0 {
		d.TTLs.TrendingSeconds = def.TTLs.TrendingSeconds
	}
	if d.TTLs.PopularSeconds <= 0 {
		d.TTLs.PopularSeconds = def.TTLs.PopularSeconds
	}
	if d.TTLs.GenresSeconds <= 0 {
		d.TTLs.GenresSeconds = def.TTLs.GenresSeconds
	}
	if d.TTLs.GenreDiscoverSeconds <= 0 {
		d.TTLs.GenreDiscoverSeconds = def.TTLs.GenreDiscoverSeconds
	}
	if d.TTLs.ProvidersSeconds <= 0 {
		d.TTLs.ProvidersSeconds = def.TTLs.ProvidersSeconds
	}
	if d.TTLs.ProviderDiscoverSecs <= 0 {
		d.TTLs.ProviderDiscoverSecs = def.TTLs.ProviderDiscoverSecs
	}
	if d.TTLs.DetailsSeconds <= 0 {
		d.TTLs.DetailsSeconds = def.TTLs.DetailsSeconds
	}
	if d.TTLs.RecommendationsSeconds <= 0 {
		d.TTLs.RecommendationsSeconds = def.TTLs.RecommendationsSeconds
	}
	if d.TTLs.SearchSeconds <= 0 {
		d.TTLs.SearchSeconds = def.TTLs.SearchSeconds
	}
	if d.TTLs.ImageSeconds <= 0 {
		d.TTLs.ImageSeconds = def.TTLs.ImageSeconds
	}
}

// DailyHeroCacheKey computes `homepage:hero:YYYY-MM-DD` using the configured timezone policy.
func DailyHeroCacheKey(now time.Time, timezone string) (cacheKey string, dateKey string, tzName string) {
	loc := now.Location()
	tzName = "local"
	if timezone != "" && !strings.EqualFold(timezone, "local") {
		if parsed, err := time.LoadLocation(timezone); err == nil {
			loc = parsed
			tzName = timezone
		}
	}
	localNow := now.In(loc)
	dateKey = localNow.Format("2006-01-02")
	cacheKey = fmt.Sprintf("homepage:hero:%s", dateKey)
	return cacheKey, dateKey, tzName
}

package backend

// Media represents a normalized movie or TV show independent of raw TMDB schemas.
type Media struct {
	ID               string   `json:"id"`
	TMDBID           int      `json:"tmdbId"`
	MediaType        string   `json:"mediaType"` // "movie" or "tv"
	Title            string   `json:"title"`
	OriginalTitle    string   `json:"originalTitle"`
	Overview         string   `json:"overview"`
	ReleaseDate      string   `json:"releaseDate"`
	Year             int      `json:"year"`
	Rating           float64  `json:"rating"`
	VoteCount        int      `json:"voteCount"`
	PosterPath       string   `json:"posterPath"`
	BackdropPath     string   `json:"backdropPath"`
	LogoPath         string   `json:"logoPath"`
	PosterURL        string   `json:"posterUrl,omitempty"`
	BackdropURL      string   `json:"backdropUrl,omitempty"`
	LogoURL          string   `json:"logoUrl,omitempty"`
	GenreIDs         []int    `json:"genreIds"`
	Genres           []string `json:"genres"`
	Popularity       float64  `json:"popularity"`
	OriginalLanguage string   `json:"originalLanguage"`
	ProviderIDs      []int    `json:"providerIds,omitempty"`
}

// MediaCastMember represents a normalized cast credit entry.
type MediaCastMember struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	Character   string `json:"character"`
	ProfilePath string `json:"profilePath,omitempty"`
	ProfileURL  string `json:"profileUrl,omitempty"`
}

// WatchProviderAvailability describes region-specific TMDB availability metadata.
// NOTE: Availability metadata is NOT a playback API.
type WatchProviderAvailability struct {
	ProviderID   int    `json:"providerId"`
	ProviderName string `json:"providerName"`
	LogoPath     string `json:"logoPath"`
	LogoURL      string `json:"logoUrl,omitempty"`
	OfferType    string `json:"offerType"` // "flatrate", "rent", "buy", "free", "ads"
}

// SeasonSummary represents high-level metadata for a single TV season.
type SeasonSummary struct {
	SeasonNumber int    `json:"seasonNumber"`
	Name         string `json:"name"`
	Overview     string `json:"overview,omitempty"`
	PosterPath   string `json:"posterPath,omitempty"`
	PosterURL    string `json:"posterUrl,omitempty"`
	AirDate      string `json:"airDate,omitempty"`
	EpisodeCount int    `json:"episodeCount"`
}

// TVEpisode represents a normalized episode within a TV season.
type TVEpisode struct {
	EpisodeNumber int     `json:"episodeNumber"`
	SeasonNumber  int     `json:"seasonNumber"`
	Name          string  `json:"name"`
	Overview      string  `json:"overview"`
	AirDate       string  `json:"airDate,omitempty"`
	Runtime       int     `json:"runtime,omitempty"`
	StillPath     string  `json:"stillPath,omitempty"`
	StillURL      string  `json:"stillUrl,omitempty"`
	Rating        float64 `json:"rating,omitempty"`
}

// TVSeasonDetail holds detailed metadata and episode list for a TV season.
type TVSeasonDetail struct {
	TMDBID       int         `json:"tmdbId"`
	SeasonNumber int         `json:"seasonNumber"`
	Name         string      `json:"name"`
	Overview     string      `json:"overview,omitempty"`
	AirDate      string      `json:"airDate,omitempty"`
	PosterPath   string      `json:"posterPath,omitempty"`
	PosterURL    string      `json:"posterUrl,omitempty"`
	Episodes     []TVEpisode `json:"episodes"`
}

// MediaCollection represents a movie franchise/collection (e.g., Part 1, Part 2, Part 3).
type MediaCollection struct {
	ID           int     `json:"id"`
	Name         string  `json:"name"`
	Overview     string  `json:"overview,omitempty"`
	PosterPath   string  `json:"posterPath,omitempty"`
	PosterURL    string  `json:"posterUrl,omitempty"`
	BackdropPath string  `json:"backdropPath,omitempty"`
	BackdropURL  string  `json:"backdropUrl,omitempty"`
	Parts        []Media `json:"parts,omitempty"`
}

// MediaDetail extends Media with rich movie/TV details returned by detail endpoints.
type MediaDetail struct {
	Media
	Tagline          string                      `json:"tagline,omitempty"`
	Status           string                      `json:"status,omitempty"`
	Runtime          int                         `json:"runtime,omitempty"` // minutes (movies) or episode runtime (TV)
	NumberOfSeasons  int                         `json:"numberOfSeasons,omitempty"`
	NumberOfEpisodes int                         `json:"numberOfEpisodes,omitempty"`
	Seasons          []SeasonSummary             `json:"seasons,omitempty"`
	Collection       *MediaCollection            `json:"collection,omitempty"`
	Cast             []MediaCastMember           `json:"cast,omitempty"`
	WatchProviders   []WatchProviderAvailability `json:"watchProviders,omitempty"`
	Similar          []Media                     `json:"similar,omitempty"`
	Recommendations  []Media                     `json:"recommendations,omitempty"`
	Homepage         string                      `json:"homepage,omitempty"`
}

// Genre represents a normalized TMDB movie or TV genre.
type Genre struct {
	ID        int    `json:"id"`
	MediaType string `json:"mediaType"` // "movie" or "tv"
	Name      string `json:"name"`
}

// StreamingProvider represents a region-specific OTT streaming provider from TMDB.
type StreamingProvider struct {
	ProviderID      int    `json:"providerId"`
	Name            string `json:"name"`
	LogoPath        string `json:"logoPath"`
	LogoURL         string `json:"logoUrl,omitempty"`
	DisplayPriority int    `json:"displayPriority"`
	Region          string `json:"region"`
	MediaType       string `json:"mediaType"` // "movie", "tv", or "both"
	Enabled         bool   `json:"enabled"`
}

// HeroSelection stores the daily cached hero banner rotation.
type HeroSelection struct {
	CacheKey    string  `json:"cacheKey"`
	DateKey     string  `json:"dateKey"`
	Timezone    string  `json:"timezone"`
	GeneratedAt int64   `json:"generatedAt"`
	ExpiresAt   int64   `json:"expiresAt"`
	Stale       bool    `json:"stale"`
	Items       []Media `json:"items"`
}

// HomepageSection represents a single data-driven section/rail on the homepage.
type HomepageSection struct {
	ID          string             `json:"id"`
	Type        string             `json:"type"` // "rail", "genre_rail", "provider_rail", "discovery_rail"
	Title       string             `json:"title"`
	Subtitle    string             `json:"subtitle,omitempty"`
	MediaType   string             `json:"mediaType,omitempty"` // "movie", "tv", "mixed"
	GenreID     int                `json:"genreId,omitempty"`
	Provider    *StreamingProvider `json:"provider,omitempty"`
	Items       []Media            `json:"items"`
	Page        int                `json:"page,omitempty"`
	TotalPages  int                `json:"totalPages,omitempty"`
	Stale       bool               `json:"stale,omitempty"`
	UpdatedAt   int64              `json:"updatedAt,omitempty"`
}

// PagedMedia holds a paginated discovery or search result list.
type PagedMedia struct {
	Items      []Media `json:"items"`
	Page       int     `json:"page"`
	TotalPages int     `json:"totalPages"`
	TotalCount int     `json:"totalCount"`
	Stale      bool    `json:"stale"`
	Offline    bool    `json:"offline"`
	CacheKey   string  `json:"cacheKey,omitempty"`
	UpdatedAt  int64   `json:"updatedAt,omitempty"`
}

// HomepagePayload is the complete cached/rendered homepage returned to the frontend.
type HomepagePayload struct {
	Version     int                 `json:"version"`
	GeneratedAt int64               `json:"generatedAt"`
	ExpiresAt   int64               `json:"expiresAt"`
	Offline     bool                `json:"offline"`
	Stale       bool                `json:"stale"`
	Region      string              `json:"region"`
	Language    string              `json:"language"`
	Hero        HeroSelection       `json:"hero"`
	Sections    []HomepageSection   `json:"sections"`
	MovieGenres []Genre             `json:"movieGenres,omitempty"`
	TVGenres    []Genre             `json:"tvGenres,omitempty"`
	Providers   []StreamingProvider `json:"providers,omitempty"`
	Sync        SyncStatus          `json:"sync"`
	Error       string              `json:"error,omitempty"`
}

// SyncStatus exposes background synchronization state to the frontend.
type SyncStatus struct {
	Syncing      bool   `json:"syncing"`
	ActiveJobs   int    `json:"activeJobs"`
	LastSyncAt   int64  `json:"lastSyncAt"`
	LastError    string `json:"lastError,omitempty"`
	Offline      bool   `json:"offline"`
	ProxyHealthy bool   `json:"proxyHealthy"`
}

// CacheStatus summarizes local SQLite and image cache usage.
type CacheStatus struct {
	DBPath          string     `json:"dbPath"`
	ImageCacheDir   string     `json:"imageCacheDir"`
	APICacheEntries int        `json:"apiCacheEntries"`
	HomepageEntries int        `json:"homepageEntries"`
	MediaEntries    int        `json:"mediaEntries"`
	GenreEntries    int        `json:"genreEntries"`
	ProviderEntries int        `json:"providerEntries"`
	ImageEntries    int        `json:"imageEntries"`
	ImageCacheBytes int64      `json:"imageCacheBytes"`
	ImageMaxBytes   int64      `json:"imageMaxBytes"`
	LastSyncAt      int64      `json:"lastSyncAt"`
	Offline         bool       `json:"offline"`
	Sync            SyncStatus `json:"sync"`
}

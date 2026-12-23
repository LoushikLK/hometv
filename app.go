package main

import (
	"context"
	"errors"
	"log"

	"hometv/backend"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// App is the Wails v3 service exposing safe, allowlisted backend methods to the frontend.
type App struct {
	wailsApp  *application.App
	window    *application.WebviewWindow
	apps      *backend.AppManager
	config    *backend.ConfigManager
	sources   *backend.SourceManager
	files     *backend.FileManager
	iptv      *backend.IPTVManager
	discovery *backend.DiscoveryService
	mediaSrv  *backend.MediaServer
	nativePl  *backend.NativePlayerManager
}

// NewApp creates a new HomeTV App service instance.
func NewApp() *App {
	cfg, err := backend.NewConfigManager("")
	if err != nil {
		log.Printf("Warning: failed to initialize ConfigManager: %v", err)
	}
	a := &App{
		config: cfg,
	}
	a.apps = backend.NewAppManager(a.handleExternalAppExited)
	a.sources = backend.NewSourceManager(cfg)
	a.files = backend.NewFileManager(a.sources.AllowedRoots, a.handleFileOpProgress)
	a.nativePl = backend.NewNativePlayerManager(a.files, a.handleNativePlayerEvent)
	a.iptv = backend.NewIPTVManager(cfg)
	if disc, err := backend.NewDiscoveryService(cfg, ""); err != nil {
		log.Printf("Warning: failed to initialize DiscoveryService: %v", err)
	} else {
		a.discovery = disc
	}
	if ms, err := backend.NewMediaServer(a.files); err != nil {
		log.Printf("Warning: failed to create MediaServer: %v", err)
	} else if err := ms.Start(); err != nil {
		log.Printf("Warning: failed to start MediaServer: %v", err)
	} else {
		a.mediaSrv = ms
		if a.discovery != nil {
			ms.AttachImageCache(a.discovery.ImageCache())
			a.discovery.SetImageURLBuilder(ms.BuildTMDBImageURL)
		}
	}
	return a
}

// AttachRuntime binds the Wails v3 application and primary window references.
func (a *App) AttachRuntime(app *application.App, win *application.WebviewWindow) {
	a.wailsApp = app
	a.window = win
	log.Println("HomeTV Wails v3 backend attached")
}

func (a *App) handleFileOpProgress(p backend.FileOpProgress) {
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit("hometv:fileop-progress", p)
	}
}

func (a *App) handleNativePlayerEvent(ev backend.NativePlayerEvent) {
	if ev.State == "exited" && a.window != nil {
		a.window.Restore()
		a.window.Show()
		a.window.Fullscreen()
		a.window.Focus()
	}
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit("hometv:native-player-state", ev)
	}
}

func (a *App) handleExternalAppExited(ev backend.AppExitEvent) {
	if a.window != nil {
		a.window.Restore()
		a.window.Show()
		a.window.Fullscreen()
		a.window.Focus()
	}
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit("hometv:app-exited", ev)
	}
}

// GetSystemStatus returns live OS, memory, uptime, and network status.
func (a *App) GetSystemStatus() backend.SystemStatus {
	return backend.GetSystemStatus()
}

// GetInstalledApps returns the allowlisted app registry with real installation status.
func (a *App) GetInstalledApps() []backend.AppEntry {
	return a.apps.GetInstalledApps()
}

// LaunchKodi launches Kodi in standalone mode.
func (a *App) LaunchKodi() error {
	return a.apps.LaunchKodi()
}

// LaunchChromium launches Chromium in kiosk/full-screen mode for a validated URL.
func (a *App) LaunchChromium(rawURL string) error {
	return a.apps.LaunchChromium(rawURL)
}

// LaunchApp launches an allowlisted app by ID.
func (a *App) LaunchApp(appID string) error {
	return a.apps.LaunchApp(appID)
}

// GetBluetoothStatus returns BlueZ adapter and paired/connected device state.
func (a *App) GetBluetoothStatus() backend.BluetoothStatus {
	return backend.GetBluetoothStatus()
}

// GetAudioStatus returns active PulseAudio/PipeWire/ALSA volume and mute state.
func (a *App) GetAudioStatus() backend.AudioStatus {
	return backend.GetAudioStatus()
}

// SetVolume sets the system volume level (0-100).
func (a *App) SetVolume(level int) (backend.AudioStatus, error) {
	return backend.SetVolume(level)
}

// ToggleMute toggles the default audio sink mute state.
func (a *App) ToggleMute() (backend.AudioStatus, error) {
	return backend.ToggleMute()
}

// GetRemoteStatus returns detected Linux HID/input devices.
func (a *App) GetRemoteStatus() backend.RemoteStatus {
	return backend.GetRemoteStatus()
}

// GetHomeTVSettings loads persistent HomeTV preferences.
func (a *App) GetHomeTVSettings() (backend.HomeTVSettings, error) {
	if a.config == nil {
		return backend.DefaultSettings(), errors.New("config manager unavailable")
	}
	return a.config.Load()
}

// SaveHomeTVSettings validates and persists HomeTV preferences.
func (a *App) SaveHomeTVSettings(settings backend.HomeTVSettings) (backend.HomeTVSettings, error) {
	if a.config == nil {
		return settings, errors.New("config manager unavailable")
	}
	return a.config.Save(settings)
}

// ShutdownSystem powers off the Linux host when explicitly confirmed.
func (a *App) ShutdownSystem(confirmed bool) error {
	return backend.ShutdownSystem(confirmed)
}

// RebootSystem reboots the Linux host when explicitly confirmed.
func (a *App) RebootSystem(confirmed bool) error {
	return backend.RebootSystem(confirmed)
}

// ExitToDesktop closes HomeTV cleanly when explicitly confirmed.
// Returns exit code 0 via launch.sh so the wrapper does not auto-restart HomeTV.
func (a *App) ExitToDesktop(confirmed bool) error {
	if !confirmed {
		return errors.New("exit requires explicit user confirmation")
	}
	if a.discovery != nil {
		a.discovery.Close()
	}
	if a.mediaSrv != nil {
		_ = a.mediaSrv.Close()
	}
	if a.nativePl != nil {
		_ = a.nativePl.Stop()
	}
	if a.wailsApp != nil {
		a.wailsApp.Quit()
	}
	return nil
}

// --- Media Sources & File Manager API ---

// GetMediaSources returns all user folders, mounted partitions/USB drives, and saved custom/network sources.
func (a *App) GetMediaSources() []backend.MediaSource {
	if a.sources == nil {
		return nil
	}
	return a.sources.ListSources()
}

// AddCustomSource saves a pinned custom folder or network/server source.
func (a *App) AddCustomSource(name, kind, rawPath string, readOnly bool) (backend.MediaSource, error) {
	if a.sources == nil {
		return backend.MediaSource{}, errors.New("source manager unavailable")
	}
	return a.sources.AddCustomSource(name, kind, rawPath, readOnly)
}

// RemoveCustomSource removes a saved custom/network source definition.
func (a *App) RemoveCustomSource(id string) error {
	if a.sources == nil {
		return errors.New("source manager unavailable")
	}
	return a.sources.RemoveCustomSource(id)
}

// UnmountSource safely unmounts a removable drive when explicitly confirmed.
func (a *App) UnmountSource(sourceID string, confirmed bool) error {
	if a.sources == nil {
		return errors.New("source manager unavailable")
	}
	return a.sources.UnmountSource(sourceID, confirmed)
}

// ListDirectory lists a directory inside registered source roots.
func (a *App) ListDirectory(path string, showHidden bool, sortBy, sortDir, category string) (backend.DirListing, error) {
	if a.files == nil {
		return backend.DirListing{}, errors.New("file manager unavailable")
	}
	return a.files.ListDirectory(path, showHidden, sortBy, sortDir, category)
}

// CreateFolder creates a new folder inside parentPath.
func (a *App) CreateFolder(parentPath, name string) (string, error) {
	if a.files == nil {
		return "", errors.New("file manager unavailable")
	}
	return a.files.CreateFolder(parentPath, name)
}

// RenameEntry renames a file or directory.
func (a *App) RenameEntry(path, newName string) (string, error) {
	if a.files == nil {
		return "", errors.New("file manager unavailable")
	}
	return a.files.RenameEntry(path, newName)
}

// CopyEntries copies files/folders into dstDir with the requested conflict policy.
func (a *App) CopyEntries(srcPaths []string, dstDir, conflictPolicy string) backend.FileOpResult {
	if a.files == nil {
		return backend.FileOpResult{Errors: []string{"file manager unavailable"}}
	}
	return a.files.CopyEntries(srcPaths, dstDir, conflictPolicy)
}

// MoveEntries moves files/folders into dstDir with the requested conflict policy.
func (a *App) MoveEntries(srcPaths []string, dstDir, conflictPolicy string) backend.FileOpResult {
	if a.files == nil {
		return backend.FileOpResult{Errors: []string{"file manager unavailable"}}
	}
	return a.files.MoveEntries(srcPaths, dstDir, conflictPolicy)
}

// DeleteEntries moves items to OS Trash by default, or deletes permanently when requested.
func (a *App) DeleteEntries(paths []string, permanent, confirmed bool) backend.FileOpResult {
	if a.files == nil {
		return backend.FileOpResult{Errors: []string{"file manager unavailable"}}
	}
	return a.files.DeleteEntries(paths, permanent, confirmed)
}

// GetEntryDetails returns metadata and sidecar subtitles for an entry.
func (a *App) GetEntryDetails(path string) (backend.EntryDetails, error) {
	if a.files == nil {
		return backend.EntryDetails{}, errors.New("file manager unavailable")
	}
	return a.files.GetEntryDetails(path)
}

// FindSidecarSubtitles discovers .vtt/.srt files matching a video file.
func (a *App) FindSidecarSubtitles(videoPath string) []backend.SubtitleTrack {
	if a.files == nil {
		return nil
	}
	return a.files.FindSidecarSubtitles(videoPath)
}

// ReadTextPreview reads a bounded preview of a text/nfo/md/srt file.
func (a *App) ReadTextPreview(path string, maxBytes int64) (string, error) {
	if a.files == nil {
		return "", errors.New("file manager unavailable")
	}
	return a.files.ReadTextPreview(path, maxBytes)
}

// GetMediaServerInfo returns the loopback media server base URL and session token.
func (a *App) GetMediaServerInfo() backend.MediaServerInfo {
	if a.mediaSrv == nil {
		return backend.MediaServerInfo{}
	}
	return a.mediaSrv.Info()
}

// GetMediaURL returns a tokenized streaming URL for a validated local media file.
func (a *App) GetMediaURL(path string) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildMediaURL(path)
}

// GetThumbURL returns a tokenized URL for a cached thumbnail preview of a local file or folder.
func (a *App) GetThumbURL(path string) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildThumbURL(path)
}

// GetStreamProxyURL returns a tokenized loopback proxy URL for IPTV/HLS streams (bypasses CORS).
func (a *App) GetStreamProxyURL(rawStreamURL string) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildStreamProxyURL(rawStreamURL)
}

// GetTranscodeURL returns a tokenized URL for ffmpeg on-the-fly MP4 remux/transcoding.
func (a *App) GetTranscodeURL(path string, startSec float64) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildTranscodeURL(path, startSec)
}

// GetImageViewURL returns a tokenized URL for displaying any image format (converting HEIC/TIFF/AVIF).
func (a *App) GetImageViewURL(path string) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildImageViewURL(path)
}

// GetPlayerCapabilities returns which playback engines (ffmpeg, mpv, vlc, iina) are installed.
func (a *App) GetPlayerCapabilities() backend.PlayerCapabilities {
	if a.nativePl == nil {
		return backend.PlayerCapabilities{}
	}
	return a.nativePl.DetectCapabilities()
}

// PlayWithNativePlayer launches a validated local file or stream URL fullscreen in mpv/vlc/iina.
func (a *App) PlayWithNativePlayer(target, title, preferredPlayer string, startSec float64) (string, error) {
	if a.nativePl == nil {
		return "", errors.New("native player unavailable")
	}
	return a.nativePl.Launch(target, title, preferredPlayer, startSec)
}

// StopNativePlayer closes any running native player started by HomeTV.
func (a *App) StopNativePlayer() error {
	if a.nativePl == nil {
		return nil
	}
	return a.nativePl.Stop()
}

// SendNativePlayerCommand sends playback control commands ("toggle-pause", "seek", "stop") to mpv.
func (a *App) SendNativePlayerCommand(action string, value float64) error {
	if a.nativePl == nil {
		return errors.New("native player unavailable")
	}
	return a.nativePl.SendCommand(action, value)
}

// IndexLocalMedia scans connected local user/custom/removable folders for photos ("image") or music ("audio").
func (a *App) IndexLocalMedia(category string) backend.LocalMediaIndex {
	if a.sources == nil {
		return backend.LocalMediaIndex{Kind: category}
	}
	return a.sources.IndexLocalMedia(category)
}

// GetSubtitleURL returns a tokenized WebVTT URL for a validated subtitle file.
func (a *App) GetSubtitleURL(path string) string {
	if a.mediaSrv == nil {
		return ""
	}
	return a.mediaSrv.BuildSubtitleURL(path)
}

// --- Live TV / IPTV API ---

// GetIPTVStatus returns current IPTV playlist and EPG cache state.
func (a *App) GetIPTVStatus() backend.IPTVStatus {
	if a.iptv == nil {
		return backend.IPTVStatus{}
	}
	return a.iptv.Status()
}

// RefreshIPTV fetches or loads cached M3U playlist, metadata, and optional XMLTV EPG.
func (a *App) RefreshIPTV(force bool) (backend.IPTVStatus, error) {
	if a.iptv == nil {
		return backend.IPTVStatus{}, errors.New("IPTV manager unavailable")
	}
	return a.iptv.Refresh(force)
}

// GetIPTVGroups returns sorted IPTV category groups with counts.
func (a *App) GetIPTVGroups() []backend.IPTVGroup {
	if a.iptv == nil {
		return nil
	}
	return a.iptv.GetGroups()
}

// QueryIPTVChannels returns a filtered, paginated page of IPTV channels with live Now/Next EPG.
func (a *App) QueryIPTVChannels(group, query string, offset, limit int) backend.IPTVPage {
	if a.iptv == nil {
		return backend.IPTVPage{}
	}
	return a.iptv.QueryChannels(group, query, offset, limit)
}

// GetIPTVChannelEPG returns upcoming XMLTV programmes for a specific channel.
func (a *App) GetIPTVChannelEPG(tvgID string, limit int) []backend.IPTVProgramme {
	if a.iptv == nil {
		return nil
	}
	return a.iptv.GetChannelEPG(tvgID, limit)
}

// ToggleIPTVFavorite pins or unpins a channel in persistent favorites.
func (a *App) ToggleIPTVFavorite(channelID string) (bool, error) {
	if a.iptv == nil {
		return false, errors.New("IPTV manager unavailable")
	}
	return a.iptv.ToggleFavorite(channelID)
}

// SaveIPTVSettings validates and saves playlist URL and optional XMLTV EPG URL.
func (a *App) SaveIPTVSettings(playlistURL, epgURL string) (backend.IPTVSettings, error) {
	if a.iptv == nil {
		return backend.IPTVSettings{}, errors.New("IPTV manager unavailable")
	}
	return a.iptv.SaveSettings(playlistURL, epgURL)
}

// --- TMDB Content Discovery API (Stateless Proxy + Local SQLite & Image Cache) ---

// GetHomepage returns the cached/data-driven homepage immediately and refreshes stale sections in background.
func (a *App) GetHomepage() backend.HomepagePayload {
	if a.discovery == nil {
		return backend.HomepagePayload{Offline: true, Error: "discovery service unavailable"}
	}
	return a.discovery.GetHomepage(context.Background())
}

// GetHeroBanner returns the daily cached hero banner selection.
func (a *App) GetHeroBanner() backend.HeroSelection {
	if a.discovery == nil {
		return backend.HeroSelection{Stale: true}
	}
	return a.discovery.GetHeroBanner(context.Background(), false)
}

// GetTrendingMovies returns trending movies from cache/proxy.
func (a *App) GetTrendingMovies() backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTrendingMovies(context.Background())
}

// GetTrendingTVShows returns trending TV shows from cache/proxy.
func (a *App) GetTrendingTVShows() backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTrendingTVShows(context.Background())
}

// GetPopularMovies returns popular movies (page 1 default).
func (a *App) GetPopularMovies(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetPopularMovies(context.Background(), page)
}

// GetPopularTVShows returns popular TV shows.
func (a *App) GetPopularTVShows(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetPopularTVShows(context.Background(), page)
}

// GetTopRatedMovies returns top rated movies.
func (a *App) GetTopRatedMovies(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTopRatedMovies(context.Background(), page)
}

// GetTopRatedTVShows returns top rated TV shows.
func (a *App) GetTopRatedTVShows(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTopRatedTVShows(context.Background(), page)
}

// GetNowPlayingMovies returns movies currently in theaters.
func (a *App) GetNowPlayingMovies(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetNowPlayingMovies(context.Background(), page)
}

// GetUpcomingMovies returns upcoming movies.
func (a *App) GetUpcomingMovies(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetUpcomingMovies(context.Background(), page)
}

// GetOnTheAirTVShows returns currently airing TV shows.
func (a *App) GetOnTheAirTVShows(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetOnTheAirTVShows(context.Background(), page)
}

// GetAiringTodayTVShows returns TV shows airing today.
func (a *App) GetAiringTodayTVShows(page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetAiringTodayTVShows(context.Background(), page)
}

// GetMovieGenres returns dynamically cached TMDB movie genres.
func (a *App) GetMovieGenres() []backend.Genre {
	if a.discovery == nil {
		return nil
	}
	return a.discovery.GetMovieGenres(context.Background())
}

// GetTVGenres returns dynamically cached TMDB TV genres.
func (a *App) GetTVGenres() []backend.Genre {
	if a.discovery == nil {
		return nil
	}
	return a.discovery.GetTVGenres(context.Background())
}

// GetMoviesByGenre returns movies for the given TMDB genre ID.
func (a *App) GetMoviesByGenre(genreID int, page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetMoviesByGenre(context.Background(), genreID, page)
}

// GetTVShowsByGenre returns TV shows for the given TMDB genre ID.
func (a *App) GetTVShowsByGenre(genreID int, page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTVShowsByGenre(context.Background(), genreID, page)
}

// GetStreamingProviders returns region-specific OTT providers from TMDB.
func (a *App) GetStreamingProviders(mediaType string, region string) []backend.StreamingProvider {
	if a.discovery == nil {
		return nil
	}
	return a.discovery.GetStreamingProviders(context.Background(), mediaType, region)
}

// GetMoviesByProvider returns movies available on a provider in the given region.
func (a *App) GetMoviesByProvider(providerID int, region string, page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetMoviesByProvider(context.Background(), providerID, region, page)
}

// GetTVShowsByProvider returns TV shows available on a provider in the given region.
func (a *App) GetTVShowsByProvider(providerID int, region string, page int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetTVShowsByProvider(context.Background(), providerID, region, page)
}

// GetMovieDetails returns normalized movie details including cast, watch provider metadata, and similar items.
func (a *App) GetMovieDetails(tmdbID int) (backend.MediaDetail, error) {
	if a.discovery == nil {
		return backend.MediaDetail{}, errors.New("discovery service unavailable")
	}
	return a.discovery.GetMovieDetails(context.Background(), tmdbID)
}

// GetTVDetails returns normalized TV details including cast, watch provider metadata, and similar items.
func (a *App) GetTVDetails(tmdbID int) (backend.MediaDetail, error) {
	if a.discovery == nil {
		return backend.MediaDetail{}, errors.New("discovery service unavailable")
	}
	return a.discovery.GetTVDetails(context.Background(), tmdbID)
}

// GetTVSeasonEpisodes returns detailed episodes (stills, runtimes, overviews) for a TV season.
func (a *App) GetTVSeasonEpisodes(tmdbID int, seasonNumber int) (backend.TVSeasonDetail, error) {
	if a.discovery == nil {
		return backend.TVSeasonDetail{}, errors.New("discovery service unavailable")
	}
	return a.discovery.GetTVSeasonEpisodes(context.Background(), tmdbID, seasonNumber)
}

// GetCollectionDetails returns all movies belonging to a TMDB collection (Part 1, Part 2, etc.).
func (a *App) GetCollectionDetails(collectionID int) (backend.MediaCollection, error) {
	if a.discovery == nil {
		return backend.MediaCollection{}, errors.New("discovery service unavailable")
	}
	return a.discovery.GetCollectionDetails(context.Background(), collectionID)
}

// GetSimilarMovies returns movies similar to the specified TMDB ID.
func (a *App) GetSimilarMovies(tmdbID int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetSimilarMovies(context.Background(), tmdbID)
}

// GetSimilarTVShows returns TV shows similar to the specified TMDB ID.
func (a *App) GetSimilarTVShows(tmdbID int) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.GetSimilarTVShows(context.Background(), tmdbID)
}

// SearchMedia searches TMDB movies and TV shows via the stateless proxy with local caching.
func (a *App) SearchMedia(query string) backend.PagedMedia {
	if a.discovery == nil {
		return backend.PagedMedia{Offline: true}
	}
	return a.discovery.SearchMedia(context.Background(), query)
}

// RefreshHomepage forces a fresh sync of homepage sections, hero, genres, and providers.
func (a *App) RefreshHomepage() (backend.HomepagePayload, error) {
	if a.discovery == nil {
		return backend.HomepagePayload{Offline: true}, errors.New("discovery service unavailable")
	}
	return a.discovery.RefreshHomepage(context.Background())
}

// GetCacheStatus returns local SQLite and image cache statistics.
func (a *App) GetCacheStatus() backend.CacheStatus {
	if a.discovery == nil {
		return backend.CacheStatus{Offline: true}
	}
	return a.discovery.GetCacheStatus()
}

// GetDiscoverySettings returns user-configurable TMDB discovery settings.
func (a *App) GetDiscoverySettings() backend.DiscoverySettings {
	if a.discovery == nil {
		return backend.DefaultDiscoverySettings()
	}
	return a.discovery.GetSettings()
}

// SaveDiscoverySettings saves TMDB discovery settings and updates runtime clients.
func (a *App) SaveDiscoverySettings(settings backend.DiscoverySettings) (backend.DiscoverySettings, error) {
	if a.discovery == nil {
		return settings, errors.New("discovery service unavailable")
	}
	return a.discovery.SaveSettings(settings)
}

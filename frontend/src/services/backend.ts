// HomeTV Backend Bridge (Wails v3 + TypeScript)
import { Events } from '@wailsio/runtime';
import * as AppBinding from '../../bindings/hometv/app';
import { HometvAppExited, HometvFileopProgress } from '../../bindings/events';
import type {
  AppEntry,
  AppExitEvent,
  AudioStatus,
  BluetoothStatus,
  CacheStatus,
  DirListing,
  DiscoverySettings,
  EntryDetails,
  FileOpProgress,
  FileOpResult,
  GenreItem,
  HeroSelection,
  HomepagePayload,
  HomeTVSettings,
  IPTVGroup,
  IPTVPage,
  IPTVProgramme,
  IPTVSettings,
  IPTVStatus,
  LocalMediaIndex,
  MediaDetail,
  MediaCollection,
  MediaServerInfo,
  MediaSource,
  NativePlayerEvent,
  PagedMedia,
  PlayerCapabilities,
  RemoteStatus,
  StreamingProvider,
  SubtitleTrack,
  SystemStatus,
  TVSeasonDetail,
} from '../types';

function isWailsEnv(): boolean {
  return typeof window !== 'undefined' && ('_wails' in window || navigator.userAgent.includes('Wails'));
}

export function subscribeAppExited(handler: (payload: AppExitEvent) => void): void {
  if (!isWailsEnv()) return;
  Events.On(HometvAppExited, (ev: { data?: AppExitEvent }) => {
    if (ev && ev.data) {
      handler(ev.data);
    }
  });
}

export function subscribeFileOpProgress(handler: (payload: FileOpProgress) => void): void {
  if (!isWailsEnv()) return;
  Events.On(HometvFileopProgress, (ev: { data?: FileOpProgress }) => {
    if (ev && ev.data) {
      handler(ev.data);
    }
  });
}

export function subscribeNativePlayerState(handler: (payload: NativePlayerEvent) => void): void {
  if (!isWailsEnv()) return;
  Events.On('hometv:native-player-state', (ev: { data?: NativePlayerEvent }) => {
    if (ev && ev.data) {
      handler(ev.data);
    }
  });
}

export const Backend = {
  async getSystemStatus(): Promise<SystemStatus> {
    if (!isWailsEnv()) {
      return {
        hostname: 'hometv-preview',
        os: 'Linux (Preview Mode)',
        uptime: 'Preview',
        memoryTotalMB: 4096,
        memoryUsedMB: 0,
        network: { connected: false, type: 'unknown', ssid: '', interface: '', ip: '' },
        previewMode: true,
      };
    }
    return (await AppBinding.GetSystemStatus()) as SystemStatus;
  },

  async getInstalledApps(): Promise<AppEntry[]> {
    if (!isWailsEnv()) {
      return [
        { id: 'youtube', name: 'YouTube', category: 'streaming', kind: 'chromium', url: 'https://www.youtube.com/', installed: true, description: 'Watch YouTube in full-screen Chromium' },
        { id: 'netflix', name: 'Netflix', category: 'streaming', kind: 'chromium', url: 'https://www.netflix.com/', installed: true, description: 'Stream Netflix in full-screen Chromium' },
        { id: 'primevideo', name: 'Prime Video', category: 'streaming', kind: 'chromium', url: 'https://www.primevideo.com/', installed: true, description: 'Stream Prime Video in full-screen Chromium' },
        { id: 'kodi', name: 'Kodi', category: 'media', kind: 'native', installed: false, description: 'Local media library and movie player' },
        { id: 'browser', name: 'Browser', category: 'utility', kind: 'chromium', url: 'https://duckduckgo.com/', installed: true, description: 'Full-screen Chromium web browser' },
        { id: 'settings', name: 'Settings', category: 'system', kind: 'internal', installed: true, description: 'Configure HomeTV and system preferences' },
      ];
    }
    return (await AppBinding.GetInstalledApps()) as AppEntry[];
  },

  async launchKodi(): Promise<void> {
    await AppBinding.LaunchKodi();
  },

  async launchChromium(url: string): Promise<void> {
    await AppBinding.LaunchChromium(url);
  },

  async launchApp(appID: string): Promise<void> {
    await AppBinding.LaunchApp(appID);
  },

  async getBluetoothStatus(): Promise<BluetoothStatus> {
    if (!isWailsEnv()) {
      return { available: false, powered: false, adapter: 'Preview Mode', devices: [], note: 'Run inside Wails v3 on Linux for BlueZ status.' };
    }
    return (await AppBinding.GetBluetoothStatus()) as BluetoothStatus;
  },

  async getAudioStatus(): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: 60, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.GetAudioStatus()) as AudioStatus;
  },

  async setVolume(level: number): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: level, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.SetVolume(Math.round(level))) as AudioStatus;
  },

  async toggleMute(): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: 60, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.ToggleMute()) as AudioStatus;
  },

  async getRemoteStatus(): Promise<RemoteStatus> {
    if (!isWailsEnv()) {
      return { available: false, devices: [], note: 'Run inside Wails v3 on Linux to inspect /dev/input HID devices.' };
    }
    return (await AppBinding.GetRemoteStatus()) as RemoteStatus;
  },

  async getHomeTVSettings(): Promise<HomeTVSettings | null> {
    if (!isWailsEnv()) {
      try {
        const raw = localStorage.getItem('hometv_preview_settings');
        if (raw) return JSON.parse(raw) as HomeTVSettings;
      } catch {
        // ignore storage errors
      }
      return null;
    }
    return (await AppBinding.GetHomeTVSettings()) as HomeTVSettings;
  },

  async saveHomeTVSettings(settings: HomeTVSettings): Promise<HomeTVSettings> {
    if (!isWailsEnv()) {
      try {
        localStorage.setItem('hometv_preview_settings', JSON.stringify(settings));
      } catch {
        // ignore storage errors
      }
      return settings;
    }
    return (await AppBinding.SaveHomeTVSettings(settings as never)) as HomeTVSettings;
  },

  async shutdownSystem(confirmed: boolean): Promise<void> {
    await AppBinding.ShutdownSystem(Boolean(confirmed));
  },

  async rebootSystem(confirmed: boolean): Promise<void> {
    await AppBinding.RebootSystem(Boolean(confirmed));
  },

  async exitToDesktop(confirmed: boolean): Promise<void> {
    await AppBinding.ExitToDesktop(Boolean(confirmed));
  },

  // --- Media Sources & File Manager ---

  async getMediaSources(): Promise<MediaSource[]> {
    if (!isWailsEnv()) {
      return [
        { id: 'preview-home', name: 'Home', kind: 'user_folder', path: '/home/tv', totalBytes: 500e9, usedBytes: 142e9, freeBytes: 358e9, removable: false, readOnly: false, connected: true, pinned: true, group: 'user' },
        { id: 'preview-videos', name: 'Videos', kind: 'user_folder', path: '/home/tv/Videos', totalBytes: 500e9, usedBytes: 142e9, freeBytes: 358e9, removable: false, readOnly: false, connected: true, pinned: true, group: 'user' },
        { id: 'preview-music', name: 'Music', kind: 'user_folder', path: '/home/tv/Music', totalBytes: 500e9, usedBytes: 142e9, freeBytes: 358e9, removable: false, readOnly: false, connected: true, pinned: true, group: 'user' },
        { id: 'preview-pictures', name: 'Pictures', kind: 'user_folder', path: '/home/tv/Pictures', totalBytes: 500e9, usedBytes: 142e9, freeBytes: 358e9, removable: false, readOnly: false, connected: true, pinned: true, group: 'user' },
        { id: 'preview-usb', name: 'Movies USB (Preview)', kind: 'usb', path: '/media/usb-movies', totalBytes: 2000e9, usedBytes: 1240e9, freeBytes: 760e9, removable: true, readOnly: false, connected: true, pinned: false, group: 'storage' },
        { id: 'preview-nas', name: 'LivingRoom NAS', kind: 'nas', path: 'smb://192.168.1.40/media', totalBytes: 0, usedBytes: 0, freeBytes: 0, removable: false, readOnly: false, connected: false, pinned: true, group: 'network' },
      ];
    }
    return ((await AppBinding.GetMediaSources()) ?? []) as MediaSource[];
  },

  async addCustomSource(name: string, kind: string, rawPath: string, readOnly = false): Promise<MediaSource> {
    if (!isWailsEnv()) {
      return {
        id: `preview-${Date.now()}`,
        name,
        kind,
        path: rawPath,
        totalBytes: 0,
        usedBytes: 0,
        freeBytes: 0,
        removable: false,
        readOnly,
        connected: false,
        pinned: true,
        group: kind === 'custom' ? 'user' : 'network',
      };
    }
    return (await AppBinding.AddCustomSource(name, kind, rawPath, readOnly)) as MediaSource;
  },

  async removeCustomSource(id: string): Promise<void> {
    if (!isWailsEnv()) return;
    await AppBinding.RemoveCustomSource(id);
  },

  async unmountSource(sourceId: string, confirmed: boolean): Promise<void> {
    if (!isWailsEnv()) return;
    await AppBinding.UnmountSource(sourceId, confirmed);
  },

  async listDirectory(
    path: string,
    showHidden = false,
    sortBy = 'name',
    sortDir = 'asc',
    category = 'all'
  ): Promise<DirListing> {
    if (!isWailsEnv()) {
      return {
        path,
        parentPath: path.split('/').slice(0, -1).join('/') || '/',
        breadcrumbs: path.split('/').filter(Boolean).map((seg, i, arr) => ({
          name: seg,
          path: '/' + arr.slice(0, i + 1).join('/'),
        })),
        entries: [
          { name: 'Movies', path: `${path}/Movies`, isDir: true, size: 0, modTime: Date.now(), ext: '', mimeType: 'inode/directory', category: 'folder', isHidden: false, readOnly: false },
          { name: 'Sample_4K.mp4', path: `${path}/Sample_4K.mp4`, isDir: false, size: 429496729, modTime: Date.now() - 86400000, ext: '.mp4', mimeType: 'video/mp4', category: 'video', isHidden: false, readOnly: false },
          { name: 'Harbor_Mist.flac', path: `${path}/Harbor_Mist.flac`, isDir: false, size: 32505856, modTime: Date.now() - 172800000, ext: '.flac', mimeType: 'audio/flac', category: 'audio', isHidden: false, readOnly: false },
          { name: 'Aurora_Bay.jpg', path: `${path}/Aurora_Bay.jpg`, isDir: false, size: 4194304, modTime: Date.now() - 259200000, ext: '.jpg', mimeType: 'image/jpeg', category: 'image', isHidden: false, readOnly: false },
          { name: 'README.nfo', path: `${path}/README.nfo`, isDir: false, size: 1240, modTime: Date.now() - 359200000, ext: '.nfo', mimeType: 'text/plain', category: 'text', isHidden: false, readOnly: false },
        ],
        totalCount: 5,
        readOnly: false,
      };
    }
    return (await AppBinding.ListDirectory(path, showHidden, sortBy, sortDir, category)) as DirListing;
  },

  async createFolder(parentPath: string, name: string): Promise<string> {
    return await AppBinding.CreateFolder(parentPath, name);
  },

  async renameEntry(path: string, newName: string): Promise<string> {
    return await AppBinding.RenameEntry(path, newName);
  },

  async copyEntries(srcPaths: string[], dstDir: string, conflictPolicy = 'rename'): Promise<FileOpResult> {
    return (await AppBinding.CopyEntries(srcPaths, dstDir, conflictPolicy)) as FileOpResult;
  },

  async moveEntries(srcPaths: string[], dstDir: string, conflictPolicy = 'rename'): Promise<FileOpResult> {
    return (await AppBinding.MoveEntries(srcPaths, dstDir, conflictPolicy)) as FileOpResult;
  },

  async deleteEntries(paths: string[], permanent: boolean, confirmed: boolean): Promise<FileOpResult> {
    return (await AppBinding.DeleteEntries(paths, permanent, confirmed)) as FileOpResult;
  },

  async getEntryDetails(path: string): Promise<EntryDetails> {
    return (await AppBinding.GetEntryDetails(path)) as EntryDetails;
  },

  async findSidecarSubtitles(videoPath: string): Promise<SubtitleTrack[]> {
    if (!isWailsEnv()) return [];
    return ((await AppBinding.FindSidecarSubtitles(videoPath)) ?? []) as SubtitleTrack[];
  },

  async readTextPreview(path: string, maxBytes = 262144): Promise<string> {
    if (!isWailsEnv()) {
      return `Preview mode text viewer for:\n${path}\n\nRun inside HomeTV OS (Wails v3) to read local files.`;
    }
    return await AppBinding.ReadTextPreview(path, maxBytes);
  },

  async getMediaServerInfo(): Promise<MediaServerInfo> {
    if (!isWailsEnv()) return { baseUrl: '', token: '' };
    return (await AppBinding.GetMediaServerInfo()) as MediaServerInfo;
  },

  async getMediaURL(path: string): Promise<string> {
    if (!isWailsEnv()) return '';
    return await AppBinding.GetMediaURL(path);
  },

  async getThumbURL(path: string): Promise<string> {
    if (!isWailsEnv()) return '';
    return await AppBinding.GetThumbURL(path);
  },

  async getStreamProxyURL(rawStreamURL: string): Promise<string> {
    if (!isWailsEnv()) return rawStreamURL;
    return await AppBinding.GetStreamProxyURL(rawStreamURL);
  },

  async getTranscodeURL(path: string, startSec = 0): Promise<string> {
    if (!isWailsEnv()) return '';
    return await AppBinding.GetTranscodeURL(path, startSec);
  },

  async getImageViewURL(path: string): Promise<string> {
    if (!isWailsEnv()) return '';
    return await AppBinding.GetImageViewURL(path);
  },

  async getPlayerCapabilities(): Promise<PlayerCapabilities> {
    if (!isWailsEnv()) {
      return { hasFfmpeg: false, hasMpv: false, hasVlc: false, hasIina: false, preferredNative: '', players: [] };
    }
    return (await AppBinding.GetPlayerCapabilities()) as PlayerCapabilities;
  },

  async playWithNativePlayer(target: string, title: string, preferredPlayer = '', startSec = 0): Promise<string> {
    return await AppBinding.PlayWithNativePlayer(target, title, preferredPlayer, startSec);
  },

  async stopNativePlayer(): Promise<void> {
    if (!isWailsEnv()) return;
    await AppBinding.StopNativePlayer();
  },

  async sendNativePlayerCommand(action: string, value = 0): Promise<void> {
    if (!isWailsEnv()) return;
    await AppBinding.SendNativePlayerCommand(action, value);
  },

  async indexLocalMedia(category: 'image' | 'audio'): Promise<LocalMediaIndex> {
    if (!isWailsEnv()) {
      return { kind: category, folders: [], items: [], totalCount: 0, scannedAt: Date.now() };
    }
    return (await AppBinding.IndexLocalMedia(category)) as LocalMediaIndex;
  },

  async getSubtitleURL(path: string): Promise<string> {
    if (!isWailsEnv()) return '';
    return await AppBinding.GetSubtitleURL(path);
  },

  // --- Live TV / IPTV ---

  async getIPTVStatus(): Promise<IPTVStatus> {
    if (!isWailsEnv()) {
      return {
        playlistUrl: 'https://iptv-org.github.io/iptv/index.m3u',
        epgUrl: '',
        totalChannels: 0,
        totalGroups: 0,
        epgChannels: 0,
        favoriteCount: 0,
        lastUpdatedMs: 0,
        loaded: false,
      };
    }
    return (await AppBinding.GetIPTVStatus()) as IPTVStatus;
  },

  async refreshIPTV(force = false): Promise<IPTVStatus> {
    if (!isWailsEnv()) {
      return {
        playlistUrl: 'https://iptv-org.github.io/iptv/index.m3u',
        epgUrl: '',
        totalChannels: 2,
        totalGroups: 2,
        epgChannels: 0,
        favoriteCount: 0,
        lastUpdatedMs: Date.now(),
        loaded: true,
      };
    }
    return (await AppBinding.RefreshIPTV(force)) as IPTVStatus;
  },

  async getIPTVGroups(): Promise<IPTVGroup[]> {
    if (!isWailsEnv()) {
      return [
        { name: 'All', count: 2 },
        { name: 'Favorites', count: 0 },
        { name: 'News', count: 1 },
        { name: 'Documentary', count: 1 },
      ];
    }
    return ((await AppBinding.GetIPTVGroups()) ?? []) as IPTVGroup[];
  },

  async queryIPTVChannels(group: string, query: string, offset = 0, limit = 48): Promise<IPTVPage> {
    if (!isWailsEnv()) {
      return {
        channels: [
          { id: 'demo-1', name: 'Preview News TV', group: 'News', country: 'GB', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', favorite: false },
          { id: 'demo-2', name: 'Preview Science HD', group: 'Documentary', country: 'US', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', favorite: false },
        ],
        totalCount: 2,
        offset,
        limit,
        hasMore: false,
      };
    }
    return (await AppBinding.QueryIPTVChannels(group, query, offset, limit)) as IPTVPage;
  },

  async getIPTVChannelEPG(tvgId: string, limit = 12): Promise<IPTVProgramme[]> {
    if (!isWailsEnv()) return [];
    return ((await AppBinding.GetIPTVChannelEPG(tvgId, limit)) ?? []) as IPTVProgramme[];
  },

  async toggleIPTVFavorite(channelId: string): Promise<boolean> {
    if (!isWailsEnv()) return true;
    return await AppBinding.ToggleIPTVFavorite(channelId);
  },

  async saveIPTVSettings(playlistUrl: string, epgUrl: string): Promise<IPTVSettings> {
    if (!isWailsEnv()) {
      return { playlistUrl, epgUrl, favoriteIds: [] };
    }
    return (await AppBinding.SaveIPTVSettings(playlistUrl, epgUrl)) as IPTVSettings;
  },

  // --- TMDB Content Discovery ---

  async getHomepage(): Promise<HomepagePayload> {
    if (!isWailsEnv()) {
      return {
        version: 1,
        generatedAt: Date.now(),
        expiresAt: Date.now(),
        offline: true,
        stale: true,
        region: 'IN',
        language: 'en-US',
        hero: { cacheKey: '', dateKey: '', timezone: 'local', generatedAt: 0, expiresAt: 0, stale: true, items: [] },
        sections: [],
        sync: { syncing: false, activeJobs: 0, lastSyncAt: 0, offline: true, proxyHealthy: false, lastError: 'Preview mode' },
      };
    }
    return (await AppBinding.GetHomepage()) as unknown as HomepagePayload;
  },

  async getHeroBanner(): Promise<HeroSelection> {
    if (!isWailsEnv()) {
      return { cacheKey: '', dateKey: '', timezone: 'local', generatedAt: 0, expiresAt: 0, stale: true, items: [] };
    }
    return (await AppBinding.GetHeroBanner()) as unknown as HeroSelection;
  },

  async getTrendingMovies(): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page: 1, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetTrendingMovies()) as unknown as PagedMedia;
  },

  async getTrendingTVShows(): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page: 1, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetTrendingTVShows()) as unknown as PagedMedia;
  },

  async getPopularMovies(page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetPopularMovies(page)) as unknown as PagedMedia;
  },

  async getPopularTVShows(page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetPopularTVShows(page)) as unknown as PagedMedia;
  },

  async getMovieGenres(): Promise<GenreItem[]> {
    if (!isWailsEnv()) return [];
    return ((await AppBinding.GetMovieGenres()) ?? []) as GenreItem[];
  },

  async getTVGenres(): Promise<GenreItem[]> {
    if (!isWailsEnv()) return [];
    return ((await AppBinding.GetTVGenres()) ?? []) as GenreItem[];
  },

  async getMoviesByGenre(genreId: number, page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetMoviesByGenre(genreId, page)) as unknown as PagedMedia;
  },

  async getTVShowsByGenre(genreId: number, page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetTVShowsByGenre(genreId, page)) as unknown as PagedMedia;
  },

  async getStreamingProviders(mediaType = 'movie', region = 'IN'): Promise<StreamingProvider[]> {
    if (!isWailsEnv()) return [];
    return ((await AppBinding.GetStreamingProviders(mediaType, region)) ?? []) as StreamingProvider[];
  },

  async getMoviesByProvider(providerId: number, region = 'IN', page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetMoviesByProvider(providerId, region, page)) as unknown as PagedMedia;
  },

  async getTVShowsByProvider(providerId: number, region = 'IN', page = 1): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetTVShowsByProvider(providerId, region, page)) as unknown as PagedMedia;
  },

  async getMovieDetails(tmdbId: number): Promise<MediaDetail> {
    return (await AppBinding.GetMovieDetails(tmdbId)) as unknown as MediaDetail;
  },

  async getTVDetails(tmdbId: number): Promise<MediaDetail> {
    return (await AppBinding.GetTVDetails(tmdbId)) as unknown as MediaDetail;
  },

  async getTVSeasonEpisodes(tmdbId: number, seasonNumber: number): Promise<TVSeasonDetail> {
    return (await AppBinding.GetTVSeasonEpisodes(tmdbId, seasonNumber)) as unknown as TVSeasonDetail;
  },

  async getCollectionDetails(collectionId: number): Promise<MediaCollection> {
    return (await AppBinding.GetCollectionDetails(collectionId)) as unknown as MediaCollection;
  },

  async getSimilarMovies(tmdbId: number): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page: 1, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetSimilarMovies(tmdbId)) as unknown as PagedMedia;
  },

  async getSimilarTVShows(tmdbId: number): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page: 1, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.GetSimilarTVShows(tmdbId)) as unknown as PagedMedia;
  },

  async searchMedia(query: string): Promise<PagedMedia> {
    if (!isWailsEnv()) return { items: [], page: 1, totalPages: 0, totalCount: 0, stale: true, offline: true };
    return (await AppBinding.SearchMedia(query)) as unknown as PagedMedia;
  },

  async refreshHomepage(): Promise<HomepagePayload> {
    return (await AppBinding.RefreshHomepage()) as unknown as HomepagePayload;
  },

  async getCacheStatus(): Promise<CacheStatus> {
    if (!isWailsEnv()) {
      return {
        dbPath: '',
        imageCacheDir: '',
        apiCacheEntries: 0,
        homepageEntries: 0,
        mediaEntries: 0,
        genreEntries: 0,
        providerEntries: 0,
        imageEntries: 0,
        imageCacheBytes: 0,
        imageMaxBytes: 512 * 1024 * 1024,
        lastSyncAt: 0,
        offline: true,
        sync: { syncing: false, activeJobs: 0, lastSyncAt: 0, offline: true, proxyHealthy: false },
      };
    }
    return (await AppBinding.GetCacheStatus()) as unknown as CacheStatus;
  },

  async getDiscoverySettings(): Promise<DiscoverySettings> {
    return (await AppBinding.GetDiscoverySettings()) as unknown as DiscoverySettings;
  },

  async saveDiscoverySettings(settings: DiscoverySettings): Promise<DiscoverySettings> {
    return (await AppBinding.SaveDiscoverySettings(settings as never)) as unknown as DiscoverySettings;
  },
};

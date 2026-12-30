// Shared HomeTV OS TypeScript Types

export type RouteId =
  | 'home'
  | 'tv'
  | 'movies'
  | 'shows'
  | 'music'
  | 'photos'
  | 'sources'
  | 'apps'
  | 'search'
  | 'settings';

export type StatusOverlayKind = 'wifi' | 'bluetooth' | 'audio';

export type ArtworkScene = 'cosmos' | 'horizon' | 'cinema' | 'aurora' | 'noir';

export interface AppEntry {
  id: string;
  name: string;
  category: string;
  kind: 'native' | 'chromium' | 'internal' | string;
  url?: string;
  profileName?: string;
  description: string;
  installed: boolean;
}

export interface NetworkStatus {
  connected: boolean;
  type: string;
  ssid: string;
  interface: string;
  ip: string;
}

export interface SystemStatus {
  hostname: string;
  os: string;
  uptime: string;
  memoryTotalMB: number;
  memoryUsedMB: number;
  network: NetworkStatus;
  previewMode?: boolean;
}

export interface BluetoothDevice {
  name: string;
  address: string;
  connected: boolean;
}

export interface BluetoothStatus {
  available: boolean;
  powered: boolean;
  adapter: string;
  devices: BluetoothDevice[];
  note?: string;
}

export interface AudioStatus {
  available: boolean;
  volume: number;
  muted: boolean;
  sinkName: string;
  backend: string;
}

export interface InputDeviceInfo {
  name: string;
  path: string;
  isRemoteLikely: boolean;
}

export interface RemoteStatus {
  available: boolean;
  devices: InputDeviceInfo[];
  note?: string;
}

export interface SavedSource {
  id: string;
  name: string;
  kind: 'custom' | 'smb' | 'nfs' | 'nas' | 'jellyfin' | 'plex' | string;
  path: string;
  pinned: boolean;
  readOnly?: boolean;
}

export interface FileManagerSettings {
  showHidden: boolean;
  defaultSort: 'name' | 'date' | 'size' | 'type';
  defaultSortDir: 'asc' | 'desc';
  defaultViewMode: 'grid' | 'list';
  slideshowSeconds: number;
}

export interface HomeTVSettings {
  display: {
    lowEffects: boolean;
    safeAreaPercent: number;
  };
  personalization: {
    showPlaceholderRows: boolean;
  };
  fileManager?: FileManagerSettings;
  customSources?: SavedSource[];
  resumePositions?: Record<string, number>;
  remoteKeyMap: Record<string, string[]>;
}

export type SourceKind =
  | 'partition'
  | 'usb'
  | 'user_folder'
  | 'custom'
  | 'smb'
  | 'nfs'
  | 'nas'
  | 'jellyfin'
  | 'plex';

export type FileCategory =
  | 'folder'
  | 'video'
  | 'audio'
  | 'image'
  | 'subtitle'
  | 'text'
  | 'archive'
  | 'other';

export interface MediaSource {
  id: string;
  name: string;
  kind: SourceKind | string;
  path: string;
  mountPoint?: string;
  filesystem?: string;
  device?: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  removable: boolean;
  readOnly: boolean;
  connected: boolean;
  pinned: boolean;
  itemCount?: number;
  group: 'user' | 'storage' | 'network' | string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modTime: number;
  ext: string;
  mimeType: string;
  category: FileCategory | string;
  isHidden: boolean;
  readOnly: boolean;
}

export interface Breadcrumb {
  name: string;
  path: string;
}

export interface DirListing {
  path: string;
  parentPath: string;
  breadcrumbs: Breadcrumb[];
  entries: FileEntry[];
  totalCount: number;
  readOnly: boolean;
}

export interface SubtitleTrack {
  label: string;
  lang: string;
  path: string;
  ext: string;
}

export interface EntryDetails {
  entry: FileEntry;
  itemCount?: number;
  subtitles?: SubtitleTrack[];
  perm: string;
}

export interface FileOpProgress {
  op: string;
  current: string;
  done: number;
  total: number;
  percent: number;
  error?: string;
}

export interface FileOpResult {
  affected: number;
  skipped: number;
  errors?: string[];
  lastPath?: string;
}

export interface ClipboardState {
  mode: 'copy' | 'move';
  items: FileEntry[];
}

export interface MediaServerInfo {
  baseUrl: string;
  token: string;
}

export interface NativePlayerOption {
  id: string;
  name: string;
  path: string;
}

export interface PlayerCapabilities {
  hasFfmpeg: boolean;
  hasMpv: boolean;
  hasVlc: boolean;
  hasIina: boolean;
  preferredNative: string;
  players: NativePlayerOption[];
}

export interface NativePlayerEvent {
  state: 'started' | 'exited' | 'error' | string;
  player: string;
  title: string;
  error?: string;
}

export interface IndexedFolder {
  name: string;
  path: string;
  itemCount: number;
  coverPath?: string;
  latestModTime: number;
}

export interface IndexedMediaItem {
  name: string;
  title: string;
  path: string;
  folderName: string;
  folderPath: string;
  size: number;
  modTime: number;
  ext: string;
  category: string;
  coverPath?: string;
}

export interface LocalMediaIndex {
  kind: 'image' | 'audio' | string;
  folders: IndexedFolder[];
  items: IndexedMediaItem[];
  totalCount: number;
  scannedAt: number;
}

export interface IPTVProgramme {
  channelId: string;
  title: string;
  desc?: string;
  category?: string;
  startMs: number;
  stopMs: number;
}

export interface IPTVChannel {
  id: string;
  tvgId?: string;
  name: string;
  logo?: string;
  group: string;
  country?: string;
  network?: string;
  url: string;
  favorite: boolean;
  now?: IPTVProgramme;
  next?: IPTVProgramme;
}

export interface IPTVGroup {
  name: string;
  count: number;
}

export interface IPTVStatus {
  playlistUrl: string;
  epgUrl: string;
  totalChannels: number;
  totalGroups: number;
  epgChannels: number;
  favoriteCount: number;
  lastUpdatedMs: number;
  loaded: boolean;
  error?: string;
}

export interface IPTVPage {
  channels: IPTVChannel[];
  totalCount: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface IPTVSettings {
  playlistUrl: string;
  epgUrl: string;
  favoriteIds: string[];
}

export interface AppExitEvent {
  appId: string;
  name: string;
  error?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  initials: string;
  color: string;
  role: string;
}

export interface MovieItem {
  id: string;
  title: string;
  year: string;
  runtime: string;
  rating: string;
  quality: string;
  genres: string[];
  description: string;
  cast: string[];
  director: string;
  audioTracks: string[];
  subtitles: string[];
  watched?: boolean;
  progress?: number;
  accent: string;
  secondary: string;
  scene: ArtworkScene;
  targetAppId?: string;
}

export interface EpisodeItem {
  number: number;
  season: number;
  title: string;
  runtime: string;
  description: string;
  watched?: boolean;
  progress?: number;
}

export interface ShowItem {
  id: string;
  title: string;
  year: string;
  seasonsCount: number;
  rating: string;
  quality: string;
  genres: string[];
  description: string;
  cast: string[];
  accent: string;
  secondary: string;
  scene: ArtworkScene;
  episodes: EpisodeItem[];
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationSec: number;
  favorite?: boolean;
  accent: string;
  secondary: string;
  scene: ArtworkScene;
}

export interface PhotoItem {
  id: string;
  title: string;
  album: string;
  date: string;
  resolution: string;
  accent: string;
  secondary: string;
  scene: ArtworkScene;
}

export interface MediaSourceItem {
  id: string;
  name: string;
  type: 'USB' | 'Internal' | 'SMB' | 'NFS' | 'NAS' | 'Jellyfin' | 'Plex';
  path: string;
  connected: boolean;
  usedGB: number;
  totalGB: number;
  scanning?: boolean;
  scanProgress?: number;
  lastScanned: string;
  itemCount: number;
}

export interface HomeTVState {
  route: RouteId;
  apps: AppEntry[];
  settings: HomeTVSettings;
  activeProfile: UserProfile;
  status: {
    system: SystemStatus | null;
    bluetooth: BluetoothStatus | null;
    audio: AudioStatus | null;
    remote: RemoteStatus | null;
  };
}

// --- TMDB Content Discovery Types ---

export interface DiscoveryTTLs {
  heroSeconds: number;
  trendingSeconds: number;
  popularSeconds: number;
  genresSeconds: number;
  genreDiscoverSeconds: number;
  providersSeconds: number;
  providerDiscoverSecs: number;
  detailsSeconds: number;
  recommendationsSeconds: number;
  searchSeconds: number;
  imageSeconds: number;
}

export interface DiscoverySettings {
  proxyBaseUrl: string;
  proxyAuthToken?: string;
  imageBaseUrl: string;
  bingeBaseUrl?: string;
  region: string;
  language: string;
  timezone: string;
  maxImageCacheMB: number;
  imageConcurrency: number;
  backgroundRefreshMin: number;
  enabledSections: string[];
  disabledProviderIds: number[];
  maxGenreRails: number;
  maxProviderRails: number;
  watchHistoryIds?: string[];
  watchlistIds?: string[];
  ttls: DiscoveryTTLs;
}

export interface DiscoveryMedia {
  id: string;
  tmdbId: number;
  mediaType: 'movie' | 'tv' | string;
  title: string;
  originalTitle: string;
  overview: string;
  releaseDate: string;
  year: number;
  rating: number;
  voteCount: number;
  posterPath: string;
  backdropPath: string;
  logoPath: string;
  posterUrl?: string;
  backdropUrl?: string;
  logoUrl?: string;
  genreIds: number[];
  genres: string[];
  popularity: number;
  originalLanguage: string;
  providerIds?: number[];
}

export interface MediaCastMember {
  id: number;
  name: string;
  character: string;
  profilePath?: string;
  profileUrl?: string;
}

export interface WatchProviderAvailability {
  providerId: number;
  providerName: string;
  logoPath: string;
  logoUrl?: string;
  offerType: string;
}

export interface SeasonSummary {
  seasonNumber: number;
  name: string;
  overview?: string;
  posterPath?: string;
  posterUrl?: string;
  airDate?: string;
  episodeCount: number;
}

export interface TVEpisode {
  episodeNumber: number;
  seasonNumber: number;
  name: string;
  overview: string;
  airDate?: string;
  runtime?: number;
  stillPath?: string;
  stillUrl?: string;
  rating?: number;
}

export interface TVSeasonDetail {
  tmdbId: number;
  seasonNumber: number;
  name: string;
  overview?: string;
  airDate?: string;
  posterPath?: string;
  posterUrl?: string;
  episodes: TVEpisode[];
}

export interface MediaCollection {
  id: number;
  name: string;
  overview?: string;
  posterPath?: string;
  posterUrl?: string;
  backdropPath?: string;
  backdropUrl?: string;
  parts?: DiscoveryMedia[];
}

export interface MediaDetail extends DiscoveryMedia {
  tagline?: string;
  status?: string;
  runtime?: number;
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
  seasons?: SeasonSummary[];
  collection?: MediaCollection;
  cast?: MediaCastMember[];
  watchProviders?: WatchProviderAvailability[];
  similar?: DiscoveryMedia[];
  recommendations?: DiscoveryMedia[];
  homepage?: string;
}

export interface GenreItem {
  id: number;
  mediaType: string;
  name: string;
}

export interface StreamingProvider {
  providerId: number;
  name: string;
  logoPath: string;
  logoUrl?: string;
  displayPriority: number;
  region: string;
  mediaType: string;
  enabled: boolean;
}

export interface HeroSelection {
  cacheKey: string;
  dateKey: string;
  timezone: string;
  generatedAt: number;
  expiresAt: number;
  stale: boolean;
  items: DiscoveryMedia[];
}

export interface HomepageSection {
  id: string;
  type: 'rail' | 'genre_rail' | 'provider_rail' | 'discovery_rail' | string;
  title: string;
  subtitle?: string;
  mediaType?: string;
  genreId?: number;
  provider?: StreamingProvider;
  items: DiscoveryMedia[];
  page?: number;
  totalPages?: number;
  stale?: boolean;
  updatedAt?: number;
}

export interface PagedMedia {
  items: DiscoveryMedia[];
  page: number;
  totalPages: number;
  totalCount: number;
  stale: boolean;
  offline: boolean;
  cacheKey?: string;
  updatedAt?: number;
}

export interface SyncStatus {
  syncing: boolean;
  activeJobs: number;
  lastSyncAt: number;
  lastError?: string;
  offline: boolean;
  proxyHealthy: boolean;
}

export interface HomepagePayload {
  version: number;
  generatedAt: number;
  expiresAt: number;
  offline: boolean;
  stale: boolean;
  region: string;
  language: string;
  hero: HeroSelection;
  sections: HomepageSection[];
  movieGenres?: GenreItem[];
  tvGenres?: GenreItem[];
  providers?: StreamingProvider[];
  sync: SyncStatus;
  error?: string;
}

export interface CacheStatus {
  dbPath: string;
  imageCacheDir: string;
  apiCacheEntries: number;
  homepageEntries: number;
  mediaEntries: number;
  genreEntries: number;
  providerEntries: number;
  imageEntries: number;
  imageCacheBytes: number;
  imageMaxBytes: number;
  lastSyncAt: number;
  offline: boolean;
  sync: SyncStatus;
}

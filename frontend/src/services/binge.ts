// HomeTV OS — BingeAPI Streaming Service & Server Registry
// Integrates TMDB movie & TV IDs with the BingeAPI embed player (14 servers + auto-failover).

export interface BingeServer {
  id: number;
  name: string;
  quality: '4K' | 'HD';
  label: string;
  description: string;
}

export interface BingeSettings {
  baseUrl: string;
  defaultServerId: number | null; // null = Auto (default server order)
  autoplay: boolean;
  accentColor: string; // 6-char hex without '#'
  subtitleLang: string; // ISO code e.g. 'en', 'hi', '' for default
  resumeEnabled: boolean;
}

export interface StreamProgressEntry {
  key: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
  positionSec: number;
  durationSec: number;
  serverId?: number | null;
  updatedAt: number;
}

export const BINGE_DEFAULT_BASE_URL = 'https://bingeapi.st';

let runtimeEnvBaseUrl: string | null = null;

function readViteBingeBaseUrl(): string | null {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = env?.VITE_BINGE_BASE_URL?.trim();
    return raw ? normalizeBaseUrl(raw) : null;
  } catch {
    return null;
  }
}

export function setRuntimeBingeBaseUrl(url?: string | null): void {
  const trimmed = (url || '').trim();
  runtimeEnvBaseUrl = trimmed ? normalizeBaseUrl(trimmed) : null;
}

export function getEnvBingeBaseUrl(): string {
  return runtimeEnvBaseUrl || readViteBingeBaseUrl() || BINGE_DEFAULT_BASE_URL;
}

export function hasEnvBingeBaseUrl(): boolean {
  return Boolean(runtimeEnvBaseUrl || readViteBingeBaseUrl());
}

// All 14 BingeAPI backend servers in recommended priority order (4K-capable first, then HD).
export const BINGE_SERVERS: readonly BingeServer[] = [
  { id: 80, name: 'Sirius', quality: '4K', label: 'Sirius 4K', description: 'Primary ultra-HD server' },
  { id: 87, name: 'Yildun', quality: '4K', label: 'Yildun 4K', description: 'High-bitrate 4K mirror' },
  { id: 88, name: 'Nashira', quality: '4K', label: 'Nashira 4K', description: 'Fast adaptive 4K node' },
  { id: 94, name: 'Tarazed', quality: '4K', label: 'Tarazed 4K', description: 'Backup 4K stream source' },
  { id: 95, name: 'Regulus', quality: '4K', label: 'Regulus 4K', description: 'Global 4K CDN node' },
  { id: 84, name: 'Wezen', quality: '4K', label: 'Wezen 4K', description: 'Secondary 4K mirror' },
  { id: 96, name: 'Canopus', quality: 'HD', label: 'Canopus', description: 'Reliable multi-region HD' },
  { id: 81, name: 'Aldebaran', quality: 'HD', label: 'Aldebaran', description: 'Fast HD streaming node' },
  { id: 82, name: 'Fomalhaut', quality: 'HD', label: 'Fomalhaut', description: 'Adaptive HD mirror' },
  { id: 85, name: 'Markab', quality: 'HD', label: 'Markab', description: 'Balanced HD fallback' },
  { id: 86, name: 'Vega', quality: 'HD', label: 'Vega', description: 'Low-latency HD source' },
  { id: 91, name: 'Ogma', quality: 'HD', label: 'Ogma', description: 'Secondary HD node' },
  { id: 92, name: 'Botein', quality: 'HD', label: 'Botein', description: 'Backup HD mirror' },
  { id: 93, name: 'Mira', quality: 'HD', label: 'Mira', description: 'Legacy compatibility HD' },
] as const;

export const BINGE_SUBTITLE_LANGS: readonly { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ar', label: 'Arabic' },
  { code: 'it', label: 'Italian' },
  { code: '', label: 'Off / Default' },
] as const;

const SETTINGS_KEY = 'hometv_binge_settings';
const PROGRESS_KEY = 'hometv_binge_progress';
const MAX_PROGRESS_ENTRIES = 120;

export const DEFAULT_BINGE_SETTINGS: BingeSettings = {
  baseUrl: BINGE_DEFAULT_BASE_URL,
  defaultServerId: null, // Auto failover starting with best available
  autoplay: true,
  accentColor: '6c8cff',
  subtitleLang: 'en',
  resumeEnabled: true,
};

export function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return BINGE_DEFAULT_BASE_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
    }
  } catch {
    // Fallback to default if invalid URL
  }
  return BINGE_DEFAULT_BASE_URL;
}

export function normalizeHexColor(raw: string): string {
  const cleaned = (raw || '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toLowerCase() : DEFAULT_BINGE_SETTINGS.accentColor;
}

export function getBingeSettings(): BingeSettings {
  const envUrl = getEnvBingeBaseUrl();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_BINGE_SETTINGS, baseUrl: envUrl };
    const parsed = JSON.parse(raw) as Partial<BingeSettings>;
    const serverId = typeof parsed.defaultServerId === 'number' && BINGE_SERVERS.some((s) => s.id === parsed.defaultServerId)
      ? parsed.defaultServerId
      : null;
    return {
      baseUrl: envUrl,
      defaultServerId: serverId,
      autoplay: parsed.autoplay !== undefined ? Boolean(parsed.autoplay) : DEFAULT_BINGE_SETTINGS.autoplay,
      accentColor: normalizeHexColor(parsed.accentColor ?? DEFAULT_BINGE_SETTINGS.accentColor),
      subtitleLang: typeof parsed.subtitleLang === 'string' ? parsed.subtitleLang : DEFAULT_BINGE_SETTINGS.subtitleLang,
      resumeEnabled: parsed.resumeEnabled !== undefined ? Boolean(parsed.resumeEnabled) : DEFAULT_BINGE_SETTINGS.resumeEnabled,
    };
  } catch {
    return { ...DEFAULT_BINGE_SETTINGS, baseUrl: envUrl };
  }
}

export function saveBingeSettings(next: Partial<BingeSettings>): BingeSettings {
  const current = getBingeSettings();
  const merged: BingeSettings = {
    baseUrl: getEnvBingeBaseUrl(),
    defaultServerId:
      next.defaultServerId === undefined
        ? current.defaultServerId
        : next.defaultServerId !== null && BINGE_SERVERS.some((s) => s.id === next.defaultServerId)
          ? next.defaultServerId
          : null,
    autoplay: next.autoplay !== undefined ? Boolean(next.autoplay) : current.autoplay,
    accentColor: normalizeHexColor(next.accentColor ?? current.accentColor),
    subtitleLang: next.subtitleLang !== undefined ? String(next.subtitleLang).trim() : current.subtitleLang,
    resumeEnabled: next.resumeEnabled !== undefined ? Boolean(next.resumeEnabled) : current.resumeEnabled,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
  return merged;
}

export function resetBingeSettings(): BingeSettings {
  try {
    localStorage.removeItem(SETTINGS_KEY);
  } catch {
    // ignore
  }
  return { ...DEFAULT_BINGE_SETTINGS, baseUrl: getEnvBingeBaseUrl() };
}

export function getBingeServerById(id: number | null | undefined): BingeServer | null {
  if (id === null || id === undefined) return null;
  return BINGE_SERVERS.find((s) => s.id === id) ?? null;
}

export function getBingeServerByName(name: string): BingeServer | null {
  const target = (name || '').trim().toLowerCase();
  if (!target) return null;
  return BINGE_SERVERS.find((s) => s.name.toLowerCase() === target || target.includes(s.name.toLowerCase())) ?? null;
}

/**
 * Builds a comma-separated server priority list putting `preferredServerId` first
 * while keeping all remaining servers for automatic failover.
 */
export function buildServerOrder(preferredServerId: number | null | undefined): string {
  const ids = BINGE_SERVERS.map((s) => s.id);
  if (preferredServerId !== null && preferredServerId !== undefined && ids.includes(preferredServerId)) {
    const rest = ids.filter((id) => id !== preferredServerId);
    return [preferredServerId, ...rest].join(',');
  }
  return ids.join(',');
}

export interface BuildEmbedUrlOptions {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
  serverId?: number | null;
  autoplay?: boolean;
  accentColor?: string;
  subtitleLang?: string;
  resume?: boolean;
  baseUrl?: string;
}

/**
 * Constructs the BingeAPI embed URL for a TMDB movie or TV episode with full server
 * priority ordering and player customization parameters.
 */
export function buildBingeEmbedUrl(opts: BuildEmbedUrlOptions): string {
  const settings = getBingeSettings();
  const base = normalizeBaseUrl(opts.baseUrl ?? settings.baseUrl);
  const id = Math.max(0, Math.floor(opts.tmdbId));

  let path: string;
  if (opts.mediaType === 'tv') {
    const season = Math.max(1, Math.floor(opts.season ?? 1));
    const episode = Math.max(1, Math.floor(opts.episode ?? 1));
    path = `${base}/embed/tv/${id}/${season}/${episode}`;
  } else {
    path = `${base}/embed/movie/${id}`;
  }

  const params = new URLSearchParams();
  const serverId = opts.serverId !== undefined ? opts.serverId : settings.defaultServerId;
  params.set('servers', buildServerOrder(serverId));
  params.set('autoplay', (opts.autoplay ?? settings.autoplay) ? '1' : '0');
  params.set('color', normalizeHexColor(opts.accentColor ?? settings.accentColor));

  const subLang = opts.subtitleLang !== undefined ? opts.subtitleLang : settings.subtitleLang;
  if (subLang) {
    params.set('sub_lang', subLang);
    params.set('sub_os', '1');
  }
  const resume = opts.resume !== undefined ? opts.resume : settings.resumeEnabled;
  params.set('resume', resume ? '1' : '0');

  return `${path}?${params.toString()}`;
}

export function getBingeOrigin(baseUrl?: string): string {
  const resolved = normalizeBaseUrl(baseUrl ?? getBingeSettings().baseUrl);
  try {
    return new URL(resolved).origin;
  } catch {
    return 'https://bingeapi.st';
  }
}

// --- Watch Progress & Last Episode Persistence ---

function loadProgressMap(): Record<string, StreamProgressEntry> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StreamProgressEntry>) : {};
  } catch {
    return {};
  }
}

function saveProgressMap(map: Record<string, StreamProgressEntry>): void {
  try {
    const entries = Object.values(map);
    if (entries.length > MAX_PROGRESS_ENTRIES) {
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      const trimmed: Record<string, StreamProgressEntry> = {};
      for (const e of entries.slice(0, MAX_PROGRESS_ENTRIES)) {
        trimmed[e.key] = e;
      }
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function makeProgressKey(mediaType: 'movie' | 'tv', tmdbId: number, season?: number, episode?: number): string {
  if (mediaType === 'tv') {
    return `tv:${tmdbId}:${Math.max(1, season ?? 1)}:${Math.max(1, episode ?? 1)}`;
  }
  return `movie:${tmdbId}`;
}

export function saveStreamProgress(entry: Omit<StreamProgressEntry, 'key' | 'updatedAt'>): void {
  const key = makeProgressKey(entry.mediaType, entry.tmdbId, entry.season, entry.episode);
  const map = loadProgressMap();
  map[key] = {
    ...entry,
    key,
    updatedAt: Date.now(),
  };
  saveProgressMap(map);
}

export function getStreamProgress(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
  season?: number,
  episode?: number
): StreamProgressEntry | null {
  const key = makeProgressKey(mediaType, tmdbId, season, episode);
  const map = loadProgressMap();
  return map[key] ?? null;
}

export function getLastWatchedForShow(tmdbId: number): StreamProgressEntry | null {
  const prefix = `tv:${tmdbId}:`;
  const map = loadProgressMap();
  let best: StreamProgressEntry | null = null;
  for (const [k, v] of Object.entries(map)) {
    if (k.startsWith(prefix)) {
      if (!best || v.updatedAt > best.updatedAt) {
        best = v;
      }
    }
  }
  return best;
}

export function clearAllStreamProgress(): void {
  try {
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore
  }
}

// --- PostMessage Event Parsing & Commands ---

export type BingePlayerCommand =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'seek'
  | 'volume'
  | 'mute'
  | 'unmute'
  | 'fullscreen'
  | 'exitfullscreen';

/**
 * Sends a playback control command to the embedded BingeAPI iframe player
 * via its official `postMessage` command API.
 */
export function sendBingeCommand(
  iframe: HTMLIFrameElement | null,
  command: BingePlayerCommand,
  value?: number,
  targetOrigin = '*'
): boolean {
  if (!iframe?.contentWindow) return false;
  try {
    const msg: { source: string; command: BingePlayerCommand; value?: number } = {
      source: 'bingeapi_player_command',
      command,
    };
    if (value !== undefined) msg.value = value;
    iframe.contentWindow.postMessage(msg, targetOrigin || '*');
    return true;
  } catch {
    return false;
  }
}

export interface BingePlayerEvent {
  type: 'play' | 'pause' | 'timeupdate' | 'ended' | 'error' | 'server' | 'ready' | 'unknown';
  currentTime?: number;
  duration?: number;
  serverId?: number;
  serverName?: string;
  error?: string;
}

/**
 * Safely parses `postMessage` payloads emitted by the BingeAPI iframe player.
 */
export function parseBingePostMessage(data: unknown): BingePlayerEvent | null {
  if (!data) return null;
  let obj: Record<string, unknown> | null = null;

  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  } else if (typeof data === 'object') {
    obj = data as Record<string, unknown>;
  }

  if (!obj) return null;

  const rawEvent = String(obj.event ?? obj.type ?? obj.action ?? '').toLowerCase();
  const payload = (
    obj.info && typeof obj.info === 'object'
      ? obj.info
      : obj.data && typeof obj.data === 'object'
        ? obj.data
        : obj
  ) as Record<string, unknown>;

  if (!rawEvent) return null;

  const currentTime = typeof payload.currentTime === 'number'
    ? payload.currentTime
    : typeof payload.time === 'number'
      ? payload.time
      : typeof payload.position === 'number'
        ? payload.position
        : typeof payload.seconds === 'number'
          ? payload.seconds
          : undefined;

  const duration = typeof payload.duration === 'number' ? payload.duration : undefined;

  const rawServerId = payload.serverId ?? payload.server_id ?? (typeof payload.server === 'number' ? payload.server : undefined);
  const serverId = typeof rawServerId === 'number' && Number.isFinite(rawServerId) ? rawServerId : undefined;
  const serverName = typeof payload.serverName === 'string'
    ? payload.serverName
    : typeof payload.server_name === 'string'
      ? payload.server_name
      : typeof payload.server === 'string'
        ? payload.server
        : undefined;

  if (rawEvent === 'ready' || rawEvent === 'loaded') return { type: 'ready' };
  if (rawEvent === 'play' || rawEvent === 'playing') return { type: 'play', currentTime, duration };
  if (rawEvent === 'pause' || rawEvent === 'paused') return { type: 'pause', currentTime, duration };
  if (rawEvent === 'timeupdate' || rawEvent === 'progress' || rawEvent === 'time') {
    return { type: 'timeupdate', currentTime, duration };
  }
  if (rawEvent === 'ended' || rawEvent === 'complete' || rawEvent === 'finished') {
    return { type: 'ended', currentTime, duration };
  }
  if (rawEvent === 'error' || rawEvent === 'fail') {
    return { type: 'error', error: typeof payload.message === 'string' ? payload.message : 'Stream playback error' };
  }
  if (rawEvent.includes('server')) {
    return { type: 'server', serverId, serverName };
  }

  return { type: 'unknown' };
}

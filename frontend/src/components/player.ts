// HomeTV OS Universal Media Player Overlay (Hybrid: HTML5 + HLS.js + FFmpeg Transcode + Native MPV/VLC)
import Hls from 'hls.js';
import { createCinematicBackdrop, type ArtworkScene } from '../services/artwork';
import { nav, type NavAction } from '../services/navigation';
import { Backend } from '../services/backend';
import {
  BINGE_SERVERS,
  BINGE_SUBTITLE_LANGS,
  buildBingeEmbedUrl,
  getBingeOrigin,
  getBingeServerById,
  getBingeServerByName,
  getBingeSettings,
  parseBingePostMessage,
  saveStreamProgress,
  sendBingeCommand,
} from '../services/binge';
import { showToast } from './toast';
import { openDialog } from './dialog';
import type { SubtitleTrack } from '../types';

export interface PlayerOptions {
  kind: 'video' | 'live' | 'music';
  title: string;
  subtitle?: string;
  meta?: string;
  src?: string; // Real loopback media URL when playing local files
  rawStreamUrl?: string; // Original IPTV/network stream URL (for proxy & native player fallback)
  filePath?: string; // Original local path for subtitle discovery, transcode, native player & resume
  subtitlesList?: SubtitleTrack[];
  durationSec?: number;
  initialSec?: number;
  accent?: string;
  secondary?: string;
  scene?: ArtworkScene;
  audioTracks?: string[];
  subtitles?: string[];
  onProgress?: (sec: number, duration: number) => void;
  onEnded?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onOpenExternal?: () => void;
  onClose?: () => void;
}

let hideHudTimer: number | null = null;
let tickTimer: number | null = null;
let playerActive = false;
let activeMediaKeyHandler: ((action: NavAction) => void) | null = null;
let activeProgressSave: (() => void) | null = null;
let activeMessageListener: ((ev: MessageEvent) => void) | null = null;
let activeDrawerCloser: (() => boolean) | null = null;
let activeCleanup: (() => void) | null = null;
let activeHls: Hls | null = null;

function destroyActiveHls(): void {
  if (activeHls) {
    try {
      activeHls.destroy();
    } catch {
      // ignore destroy errors
    }
    activeHls = null;
  }
}

const layer = (): HTMLElement | null => document.getElementById('player-layer');

export function isPlayerOpen(): boolean {
  return playerActive;
}

/**
 * Allows the global Back handler to close an open in-player drawer (Servers / Episodes)
 * before closing the entire player overlay.
 */
export function handlePlayerBack(): boolean {
  if (!playerActive) return false;
  if (activeDrawerCloser && activeDrawerCloser()) {
    return true;
  }
  closePlayer();
  return true;
}

export function dispatchPlayerMediaKey(action: NavAction): boolean {
  if (!playerActive || !activeMediaKeyHandler) return false;
  activeMediaKeyHandler(action);
  return true;
}

export function closePlayer(): void {
  const el = layer();
  if (!el || !playerActive) return;
  activeProgressSave?.();
  activeProgressSave = null;
  activeMediaKeyHandler = null;
  activeDrawerCloser = null;
  activeCleanup?.();
  activeCleanup = null;
  nav.setActionInterceptor(null);
  if (activeMessageListener) {
    window.removeEventListener('message', activeMessageListener);
    activeMessageListener = null;
  }
  playerActive = false;
  if (hideHudTimer !== null) {
    window.clearTimeout(hideHudTimer);
    hideHudTimer = null;
  }
  if (tickTimer !== null) {
    window.clearInterval(tickTimer);
    tickTimer = null;
  }
  destroyActiveHls();
  const mediaEl = el.querySelector<HTMLMediaElement>('video, audio');
  if (mediaEl) {
    mediaEl.pause();
    mediaEl.removeAttribute('src');
    mediaEl.load();
  }
  const iframeEl = el.querySelector<HTMLIFrameElement>('iframe');
  if (iframeEl) {
    iframeEl.src = 'about:blank';
  }
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
  nav.popScope();
}

export function openPlayer(opts: PlayerOptions): void {
  const el = layer();
  if (!el) return;

  if (playerActive) {
    closePlayer();
  }

  playerActive = true;
  const hasRealMedia = Boolean(opts.src);
  let duration = Math.max(1, opts.durationSec ?? 5400);
  let currentSec = Math.min(duration, Math.max(0, opts.initialSec ?? (opts.kind === 'live' && !hasRealMedia ? 1400 : 0)));
  let playing = true;
  let speedIdx = 1;
  const speeds = [0.75, 1, 1.25, 1.5, 2];
  let fitCover = false;
  let shuffleOn = false;
  let repeatMode: 'off' | 'all' | 'one' = 'off';
  let audioIdx = 0;
  const audioList = opts.audioTracks?.length ? opts.audioTracks : ['Default'];

  const subTracks: Array<{ label: string; url?: string }> = [{ label: 'Off' }];
  if (opts.subtitlesList?.length) {
    for (const s of opts.subtitlesList) {
      subTracks.push({ label: s.label });
    }
  } else if (opts.subtitles?.length) {
    for (const s of opts.subtitles) {
      subTracks.push({ label: s });
    }
  }
  let subIdx = 0;

  const backdrop = createCinematicBackdrop(
    opts.title,
    opts.accent || '#6C8CFF',
    opts.secondary || '#141923',
    opts.scene || 'cinema'
  );

  el.innerHTML = `
    <div class="player-stage" tabindex="-1">
      ${hasRealMedia && (opts.kind === 'video' || opts.kind === 'live') ? `
        <video class="player-video-el" id="player-media-el" autoplay playsinline preload="auto"></video>
      ` : `
        <img class="player-backdrop ${opts.kind === 'music' ? 'is-music' : ''}" src="${backdrop}" alt="" />
        ${hasRealMedia && opts.kind === 'music' ? `<audio id="player-media-el" autoplay preload="metadata"></audio>` : ''}
      `}
      <div class="player-vignette" aria-hidden="true"></div>

      ${opts.kind === 'music' ? `
        <div class="player-music-center">
          <div class="player-album-art" style="box-shadow: 0 28px 80px rgba(0,0,0,0.65), 0 0 60px ${opts.accent || '#6C8CFF'}33;">
            <img src="${backdrop}" alt="" />
          </div>
          <h1 class="player-music-title">${escapeHtml(opts.title)}</h1>
          <p class="player-music-artist">${escapeHtml(opts.subtitle || '')}</p>
          <p class="player-music-meta">${escapeHtml(opts.meta || '')}</p>
        </div>
      ` : ''}

      <div class="player-hud" id="player-hud">
        <div class="player-hud-top">
          <div>
            ${opts.kind === 'live' ? '<span class="live-badge">LIVE</span>' : ''}
            <h2 class="player-title">${escapeHtml(opts.title)}</h2>
            ${opts.subtitle ? `<p class="player-subtitle">${escapeHtml(opts.subtitle)}</p>` : ''}
          </div>
          <button type="button" class="btn-secondary glass-pill" data-player-btn="close" data-focusable="true">
            <span>Back</span>
          </button>
        </div>

        <div class="player-hud-bottom">
          <div class="player-timeline">
            <span class="player-time" id="player-time-cur">${formatSec(currentSec)}</span>
            <div class="player-bar" id="player-bar-track" style="cursor:pointer;">
              <div class="player-bar-fill" id="player-bar-fill" style="width:${(currentSec / duration) * 100}%"></div>
            </div>
            <span class="player-time" id="player-time-dur">${opts.kind === 'live' ? 'LIVE' : formatSec(duration)}</span>
          </div>

          <div class="player-controls" data-focus-group="player-controls" data-focus-axis="horizontal">
            <button type="button" class="player-ctrl-btn" data-player-btn="rewind" data-focusable="true" title="-15s">-15s</button>
            <button type="button" class="player-ctrl-btn" data-player-btn="prev" data-focusable="true" title="Previous">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>
            </button>
            <button type="button" class="player-ctrl-btn is-primary" data-player-btn="playpause" data-focusable="true" id="player-pp-btn">
              Pause
            </button>
            <button type="button" class="player-ctrl-btn" data-player-btn="next" data-focusable="true" title="Next">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
            </button>
            <button type="button" class="player-ctrl-btn" data-player-btn="forward" data-focusable="true" title="+30s">+30s</button>
            ${opts.kind !== 'music' ? `
              <button type="button" class="player-ctrl-pill" data-player-btn="subs" data-focusable="true" id="player-sub-btn">
                Sub: ${escapeHtml(subTracks[subIdx].label)}
              </button>
              <button type="button" class="player-ctrl-pill" data-player-btn="speed" data-focusable="true" id="player-speed-btn">
                ${speeds[speedIdx]}×
              </button>
              <button type="button" class="player-ctrl-pill" data-player-btn="fit" data-focusable="true" id="player-fit-btn">
                Fit
              </button>
              ${!hasRealMedia ? `
                <button type="button" class="player-ctrl-pill" data-player-btn="audio" data-focusable="true" id="player-audio-btn">
                  Audio: ${escapeHtml(audioList[audioIdx])}
                </button>
              ` : ''}
            ` : `
              <button type="button" class="player-ctrl-pill" data-player-btn="shuffle" data-focusable="true" id="player-shuffle-btn">Shuffle: Off</button>
              <button type="button" class="player-ctrl-pill" data-player-btn="repeat" data-focusable="true" id="player-repeat-btn">Repeat: Off</button>
            `}
          </div>
        </div>
      </div>
    </div>
  `;

  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');

  const mediaEl = el.querySelector<HTMLMediaElement>('#player-media-el');
  const hud = el.querySelector<HTMLElement>('#player-hud');
  const ppBtn = el.querySelector<HTMLButtonElement>('#player-pp-btn');
  const curEl = el.querySelector<HTMLElement>('#player-time-cur');
  const durEl = el.querySelector<HTMLElement>('#player-time-dur');
  const fillEl = el.querySelector<HTMLElement>('#player-bar-fill');
  const barTrack = el.querySelector<HTMLElement>('#player-bar-track');

  const syncProgress = () => {
    if (curEl) curEl.textContent = formatSec(currentSec);
    if (durEl && opts.kind !== 'live') durEl.textContent = formatSec(duration);
    if (fillEl) fillEl.style.width = `${duration > 0 ? Math.min(100, (currentSec / duration) * 100) : 0}%`;
  };

  const showHud = () => {
    hud?.classList.remove('is-hidden');
    if (hideHudTimer !== null) window.clearTimeout(hideHudTimer);
    if (playing && opts.kind !== 'music') {
      hideHudTimer = window.setTimeout(() => hud?.classList.add('is-hidden'), 4500);
    }
  };

  const seekBy = (delta: number) => {
    const next = Math.min(duration, Math.max(0, currentSec + delta));
    currentSec = next;
    if (mediaEl) {
      try {
        mediaEl.currentTime = next;
      } catch {
        // ignore if metadata not yet loaded
      }
    }
    syncProgress();
    showHud();
  };

  const togglePlay = () => {
    if (mediaEl) {
      if (mediaEl.paused) {
        void mediaEl.play().catch(() => {});
        playing = true;
      } else {
        mediaEl.pause();
        playing = false;
      }
    } else {
      playing = !playing;
    }
    if (ppBtn) ppBtn.textContent = playing ? 'Pause' : 'Play';
    showHud();
  };

  activeProgressSave = () => {
    if (hasRealMedia && opts.onProgress && duration > 30 && currentSec > 10) {
      opts.onProgress(currentSec, duration);
    }
  };

  let triedTranscode = false;
  let fallbackTriggered = false;
  const nativeTarget = opts.filePath || opts.rawStreamUrl || opts.src || '';

  const openNativeFallbackDialog = async (reason: string, autoTryLabel = '') => {
    if (fallbackTriggered || !playerActive) return;
    fallbackTriggered = true;
    showHud();
    const caps = await Backend.getPlayerCapabilities();
    if (!playerActive) return;

    if (caps.players.length > 0) {
      const actions = caps.players.map((p, idx) => ({
        label: `Play with ${p.name}`,
        primary: idx === 0,
        onClick: async () => {
          closePlayer();
          try {
            showToast(`Opening in ${p.name}...`);
            await Backend.playWithNativePlayer(nativeTarget, opts.title, p.id, currentSec);
          } catch (err) {
            showToast(`Failed to launch ${p.name}: ${err instanceof Error ? err.message : String(err)}`, { type: 'error' });
          }
        },
      }));
      actions.push({
        label: 'Close',
        primary: false,
        onClick: async () => { closePlayer(); },
      });
      openDialog({
        title: autoTryLabel || 'Switching to System Player',
        subtitle: opts.title,
        bodyEl: reason,
        actions,
      });
      return;
    }

    if (opts.onOpenExternal) {
      openDialog({
        title: 'Codec Not Supported Internally',
        subtitle: opts.title,
        bodyEl: `${reason}\n\nInstall mpv, vlc, or ffmpeg for full format support, or launch externally in Kodi.`,
        actions: [
          { label: 'Open in Kodi', primary: true, onClick: () => { closePlayer(); opts.onOpenExternal?.(); } },
          { label: 'Close Player', primary: false, onClick: () => closePlayer() },
        ],
      });
    } else {
      showToast('Playback error: install mpv, vlc, or ffmpeg for this format', { type: 'error' });
    }
  };

  if (mediaEl && opts.src) {
    const rawUrl = opts.rawStreamUrl || opts.src;
    const lowerUrl = rawUrl.toLowerCase();
    const isNonHttpLiveScheme = /^(rtsp|rtsps|rtmp|rtmps|mms|mmsh|udp|rtp):\/\//.test(lowerUrl);
    const isHlsStream = opts.kind === 'live' && (lowerUrl.includes('.m3u8') || lowerUrl.includes('m3u8'));

    if (opts.kind === 'live' && isNonHttpLiveScheme) {
      void openNativeFallbackDialog(
        'This live stream protocol (RTSP/RTMP/MMS/UDP) requires a native media player like MPV or VLC.',
        'Native Player Required'
      );
    } else if (isHlsStream && Hls.isSupported()) {
      void (async () => {
        const proxiedUrl = await Backend.getStreamProxyURL(rawUrl);
        if (!playerActive) return;
        destroyActiveHls();
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 30,
        });
        activeHls = hls;
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          destroyActiveHls();
          void openNativeFallbackDialog(
            'This HLS stream could not be decoded by the built-in player. Play it with a system player for full codec support.'
          );
        });
        hls.loadSource(proxiedUrl || rawUrl);
        hls.attachMedia(mediaEl);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          void mediaEl.play().catch(() => showHud());
        });
      })();
    } else if (opts.kind === 'live' && /^https?:\/\//.test(lowerUrl)) {
      void (async () => {
        const proxiedUrl = await Backend.getStreamProxyURL(rawUrl);
        if (!playerActive) return;
        mediaEl.src = proxiedUrl || rawUrl;
        void mediaEl.play().catch(() => showHud());
      })();
    } else {
      mediaEl.src = opts.src;
    }

    if (opts.subtitlesList?.length && opts.kind === 'video') {
      void Promise.all(opts.subtitlesList.map(async (s, i) => {
        const subUrl = await Backend.getSubtitleURL(s.path);
        if (!subUrl || !playerActive) return;
        subTracks[i + 1].url = subUrl;
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.label = s.label;
        track.srclang = s.lang || 'en';
        track.src = subUrl;
        track.default = false;
        mediaEl.appendChild(track);
      }));
    }

    mediaEl.addEventListener('loadedmetadata', () => {
      if (opts.kind !== 'live' && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
        duration = mediaEl.duration;
      }
      if (opts.kind !== 'live' && currentSec > 5 && currentSec < duration - 10 && !triedTranscode) {
        mediaEl.currentTime = currentSec;
      }
      syncProgress();
    });
    mediaEl.addEventListener('timeupdate', () => {
      currentSec = mediaEl.currentTime || 0;
      syncProgress();
    });
    mediaEl.addEventListener('play', () => {
      playing = true;
      if (ppBtn) ppBtn.textContent = 'Pause';
    });
    mediaEl.addEventListener('pause', () => {
      playing = false;
      if (ppBtn) ppBtn.textContent = 'Play';
    });
    mediaEl.addEventListener('ended', () => {
      if (repeatMode === 'one') {
        mediaEl.currentTime = 0;
        void mediaEl.play().catch(() => {});
        return;
      }
      if (opts.onEnded) {
        opts.onEnded();
      } else if (opts.onNext) {
        opts.onNext();
      }
    });
    mediaEl.addEventListener('error', () => {
      if (!playerActive || fallbackTriggered) return;
      // 1. For local video/audio files, try ffmpeg on-the-fly transcoding first
      if (opts.filePath && !triedTranscode) {
        triedTranscode = true;
        void (async () => {
          const caps = await Backend.getPlayerCapabilities();
          if (!playerActive) return;
          if (caps.hasFfmpeg) {
            const txUrl = await Backend.getTranscodeURL(opts.filePath!, currentSec);
            if (txUrl && playerActive) {
              showToast('Transcoding format for playback...');
              mediaEl.src = txUrl;
              void mediaEl.play().catch(() => {});
              return;
            }
          }
          await openNativeFallbackDialog(
            'This container/codec (for example MKV, HEVC, AVI, AC3, or DTS) cannot be decoded directly by the built-in web player.'
          );
        })();
        return;
      }
      void openNativeFallbackDialog(
        'This stream or media format could not be played by the built-in web player.'
      );
    });
  } else {
    tickTimer = window.setInterval(() => {
      if (playing && currentSec < duration) {
        currentSec += 1;
        syncProgress();
      }
    }, 1000);
  }

  activeMediaKeyHandler = (action: NavAction) => {
    switch (action) {
      case 'playPause':
        togglePlay();
        break;
      case 'rewind':
        seekBy(-15);
        break;
      case 'fastForward':
        seekBy(30);
        break;
      case 'prevTrack':
        opts.onPrev?.();
        break;
      case 'nextTrack':
        opts.onNext?.();
        break;
    }
  };

  barTrack?.addEventListener('click', (e) => {
    const rect = barTrack.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    seekBy(ratio * duration - currentSec);
  });

  el.addEventListener('keydown', showHud);
  el.addEventListener('pointermove', showHud);

  el.querySelector('[data-player-btn="close"]')?.addEventListener('click', () => {
    closePlayer();
    opts.onClose?.();
  });
  ppBtn?.addEventListener('click', togglePlay);
  el.querySelector('[data-player-btn="rewind"]')?.addEventListener('click', () => seekBy(-15));
  el.querySelector('[data-player-btn="forward"]')?.addEventListener('click', () => seekBy(30));
  el.querySelector('[data-player-btn="prev"]')?.addEventListener('click', () => {
    if (opts.onPrev) opts.onPrev();
    else seekBy(-15);
  });
  el.querySelector('[data-player-btn="next"]')?.addEventListener('click', () => {
    if (opts.onNext) opts.onNext();
    else seekBy(30);
  });
  el.querySelector('[data-player-btn="audio"]')?.addEventListener('click', () => {
    audioIdx = (audioIdx + 1) % audioList.length;
    const btn = el.querySelector('#player-audio-btn');
    if (btn) btn.textContent = `Audio: ${audioList[audioIdx]}`;
    showToast(`Audio track: ${audioList[audioIdx]}`);
    showHud();
  });
  el.querySelector('[data-player-btn="subs"]')?.addEventListener('click', () => {
    subIdx = (subIdx + 1) % subTracks.length;
    const btn = el.querySelector('#player-sub-btn');
    if (btn) btn.textContent = `Sub: ${subTracks[subIdx].label}`;
    if (mediaEl) {
      for (let i = 0; i < mediaEl.textTracks.length; i++) {
        mediaEl.textTracks[i].mode = i === subIdx - 1 ? 'showing' : 'disabled';
      }
    }
    showToast(`Subtitles: ${subTracks[subIdx].label}`);
    showHud();
  });
  el.querySelector('[data-player-btn="speed"]')?.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % speeds.length;
    if (mediaEl) mediaEl.playbackRate = speeds[speedIdx];
    const btn = el.querySelector('#player-speed-btn');
    if (btn) btn.textContent = `${speeds[speedIdx]}×`;
    showToast(`Speed: ${speeds[speedIdx]}×`);
    showHud();
  });
  el.querySelector('[data-player-btn="fit"]')?.addEventListener('click', () => {
    fitCover = !fitCover;
    mediaEl?.classList.toggle('is-cover', fitCover);
    const btn = el.querySelector('#player-fit-btn');
    if (btn) btn.textContent = fitCover ? 'Cover' : 'Fit';
    showHud();
  });
  el.querySelector('[data-player-btn="shuffle"]')?.addEventListener('click', () => {
    shuffleOn = !shuffleOn;
    const btn = el.querySelector('#player-shuffle-btn');
    if (btn) btn.textContent = `Shuffle: ${shuffleOn ? 'On' : 'Off'}`;
    showToast(`Shuffle ${shuffleOn ? 'enabled' : 'disabled'}`);
  });
  el.querySelector('[data-player-btn="repeat"]')?.addEventListener('click', () => {
    repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    const btn = el.querySelector('#player-repeat-btn');
    if (btn) btn.textContent = `Repeat: ${repeatMode === 'off' ? 'Off' : repeatMode === 'all' ? 'All' : 'One'}`;
    showToast(`Repeat: ${repeatMode}`);
  });

  nav.pushScope(el, '#player-pp-btn');
  showHud();
}

export interface EmbedPlayerOptions {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  subtitle?: string;
  backdropUrl?: string;
  season?: number;
  episode?: number;
  totalSeasons?: number;
  initialServerId?: number | null;
  onClose?: () => void;
}

/**
 * Opens a full-bleed embedded BingeAPI player inside HomeTV's universal
 * `#player-layer` overlay with a remote-navigable Smart TV HUD powered by
 * BingeAPI's official `postMessage` command & event API.
 */
export function openEmbedPlayer(opts: EmbedPlayerOptions): void {
  const el = layer();
  if (!el) return;

  if (playerActive) {
    closePlayer();
  }

  playerActive = true;
  const settings = getBingeSettings();
  const expectedOrigin = getBingeOrigin(settings.baseUrl);

  let currentSeason = opts.mediaType === 'tv' ? Math.max(1, opts.season ?? 1) : 1;
  let currentEpisode = opts.mediaType === 'tv' ? Math.max(1, opts.episode ?? 1) : 1;
  const totalSeasons = Math.max(1, opts.totalSeasons ?? currentSeason);
  let selectedServerId: number | null = opts.initialServerId !== undefined ? opts.initialServerId : settings.defaultServerId;
  let activeServerName = getBingeServerById(selectedServerId)?.label ?? 'Auto';
  let currentSubLang = settings.subtitleLang;
  let isPlaying = settings.autoplay;
  let isMuted = false;
  let lastPositionSec = 0;
  let lastDurationSec = 0;
  let pendingSeekSec = 0;
  let openDrawer: 'none' | 'episodes' | 'subs' | 'servers' = 'none';
  let loadTimeoutId: number | null = null;

  const fallbackArt = createCinematicBackdrop(
    opts.title,
    opts.mediaType === 'tv' ? '#21C8A8' : '#6C8CFF',
    '#0E1522',
    opts.mediaType === 'tv' ? 'horizon' : 'cosmos'
  );
  const bgSrc = opts.backdropUrl || fallbackArt;

  const getSubLabel = (code: string): string =>
    BINGE_SUBTITLE_LANGS.find((l) => l.code === code)?.label ?? (code ? code.toUpperCase() : 'Off');

  const getSubtitleText = (): string => {
    const parts: string[] = [];
    if (opts.mediaType === 'tv') {
      parts.push(`S${currentSeason} • E${currentEpisode}`);
    } else if (opts.subtitle) {
      parts.push(opts.subtitle);
    }
    if (activeServerName) {
      parts.push(activeServerName);
    }
    return parts.join(' • ');
  };

  el.innerHTML = `
    <div class="player-stage player-embed-stage" tabindex="-1">
      <div class="player-embed-loading" id="embed-loading-layer">
        <img class="player-backdrop" src="${escapeHtml(bgSrc)}" alt="" />
        <div class="player-vignette"></div>
        <div class="player-embed-loading-inner">
          <div class="launch-spinner" aria-hidden="true"></div>
          <div class="player-embed-loading-title">${escapeHtml(opts.title)}</div>
        </div>
      </div>

      <iframe
        id="embed-stream-iframe"
        class="player-embed-frame"
        tabindex="-1"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope"
        allowfullscreen
        referrerpolicy="origin"
        title="${escapeHtml(opts.title)}"
      ></iframe>

      <div class="player-hud player-hud-embed" id="embed-player-hud">
        <div class="player-hud-top player-hud-embed-top">
          <div class="player-embed-meta">
            <h2 class="player-title">${escapeHtml(opts.title)}</h2>
            <p class="player-subtitle" id="embed-subtitle">${escapeHtml(getSubtitleText())}</p>
          </div>

          <div class="player-embed-actions" data-focus-group="embed-hud-actions" data-focus-axis="horizontal">
            ${opts.mediaType === 'tv' ? `
              <button type="button" class="player-ctrl-pill" data-embed-btn="prev-ep" data-focusable="true">Prev Ep</button>
              <button type="button" class="player-ctrl-pill" data-embed-btn="next-ep" data-focusable="true">Next Ep</button>
              <button type="button" class="player-ctrl-pill" data-embed-btn="episodes" data-focusable="true" id="embed-episodes-btn">Episodes</button>
            ` : ''}
            <button type="button" class="btn-secondary glass-pill" data-embed-btn="close" data-focusable="true" id="embed-close-btn">
              <span>Back</span>
            </button>
          </div>
        </div>

        <div class="player-hud-bottom player-hud-embed-bottom">
          <div class="player-timeline">
            <span class="player-time" id="embed-time-cur">${formatSec(lastPositionSec)}</span>
            <div class="player-bar" id="embed-bar-track" style="cursor:pointer;">
              <div class="player-bar-fill" id="embed-bar-fill" style="width:0%"></div>
            </div>
            <span class="player-time" id="embed-time-dur">${lastDurationSec > 0 ? formatSec(lastDurationSec) : '--:--'}</span>
          </div>

          <div class="player-controls" data-focus-group="embed-hud-controls" data-focus-axis="horizontal">
            <button type="button" class="player-ctrl-btn" data-embed-btn="rewind" data-focusable="true" title="-15s">-15s</button>
            <button type="button" class="player-ctrl-btn is-primary" data-embed-btn="playpause" data-focusable="true" id="embed-pp-btn">
              ${isPlaying ? 'Pause' : 'Play'}
            </button>
            <button type="button" class="player-ctrl-btn" data-embed-btn="forward" data-focusable="true" title="+30s">+30s</button>
            <button type="button" class="player-ctrl-pill" data-embed-btn="mute" data-focusable="true" id="embed-mute-btn">
              Mute: Off
            </button>
            <button type="button" class="player-ctrl-pill" data-embed-btn="subs" data-focusable="true" id="embed-sub-btn">
              Sub: ${escapeHtml(getSubLabel(currentSubLang))}
            </button>
            <button type="button" class="player-ctrl-pill" data-embed-btn="servers" data-focusable="true" id="embed-server-btn">
              Server: ${escapeHtml(activeServerName)}
            </button>
          </div>
        </div>
      </div>

      <div class="player-drawer glass-surface-strong" id="embed-subs-drawer" aria-hidden="true">
        <div class="player-drawer-header" data-focus-group="embed-subs-header" data-focus-axis="horizontal">
          <h3>Subtitles</h3>
          <button type="button" class="btn-secondary glass-pill" data-embed-btn="close-drawer" data-focusable="true">Done</button>
        </div>
        <div class="player-choice-grid" id="embed-sub-grid" data-focus-group="embed-sub-grid" data-focus-axis="horizontal">
          ${BINGE_SUBTITLE_LANGS.map((l) => `
            <button
              type="button"
              class="filter-chip player-choice-chip ${currentSubLang === l.code ? 'active' : ''}"
              data-sub-code="${escapeHtml(l.code)}"
              data-focusable="true"
              data-focus-subtle="true"
            >${escapeHtml(l.label)}</button>
          `).join('')}
        </div>
      </div>

      <div class="player-drawer glass-surface-strong" id="embed-servers-drawer" aria-hidden="true">
        <div class="player-drawer-header" data-focus-group="embed-servers-header" data-focus-axis="horizontal">
          <h3>Servers</h3>
          <button type="button" class="btn-secondary glass-pill" data-embed-btn="close-drawer" data-focusable="true">Done</button>
        </div>
        <div class="player-choice-grid" id="embed-server-grid" data-focus-group="embed-server-grid" data-focus-axis="horizontal">
          <button
            type="button"
            class="filter-chip player-choice-chip ${selectedServerId === null ? 'active' : ''}"
            data-server-id=""
            data-focusable="true"
            data-focus-subtle="true"
          >Auto Failover (All 14)</button>
          ${BINGE_SERVERS.map((s) => `
            <button
              type="button"
              class="filter-chip player-choice-chip ${selectedServerId === s.id ? 'active' : ''}"
              data-server-id="${s.id}"
              data-focusable="true"
              data-focus-subtle="true"
            >${escapeHtml(s.label)} <span class="player-chip-meta">${escapeHtml(s.quality)}</span></button>
          `).join('')}
        </div>
      </div>

      ${opts.mediaType === 'tv' ? `
        <div class="player-drawer glass-surface-strong" id="embed-episodes-drawer" aria-hidden="true">
          <div class="player-drawer-header" data-focus-group="embed-drawer-header" data-focus-axis="horizontal">
            <h3>Episodes</h3>
            <button type="button" class="btn-secondary glass-pill" data-embed-btn="close-drawer" data-focusable="true">Done</button>
          </div>
          <div class="player-ep-picker">
            <div class="player-ep-row">
              <span class="player-ep-label">Season</span>
              <div class="player-ep-stepper" data-focus-group="embed-season-step" data-focus-axis="horizontal">
                <button type="button" class="player-ctrl-btn" data-ep-action="season-dec" data-focusable="true">−</button>
                <span class="player-ep-value" id="embed-season-val">${currentSeason}</span>
                <button type="button" class="player-ctrl-btn" data-ep-action="season-inc" data-focusable="true">+</button>
                <span class="player-ep-hint">of ${totalSeasons}</span>
              </div>
            </div>
            <div class="player-ep-row">
              <span class="player-ep-label">Episode</span>
              <div class="player-ep-stepper" data-focus-group="embed-ep-step" data-focus-axis="horizontal">
                <button type="button" class="player-ctrl-btn" data-ep-action="ep-dec" data-focusable="true">−</button>
                <span class="player-ep-value" id="embed-ep-val">${currentEpisode}</span>
                <button type="button" class="player-ctrl-btn" data-ep-action="ep-inc" data-focusable="true">+</button>
              </div>
            </div>
            <div class="player-ep-quick-grid" id="embed-ep-quick-grid" data-focus-group="embed-ep-quick" data-focus-axis="horizontal"></div>
            <div class="player-ep-footer" data-focus-group="embed-ep-footer" data-focus-axis="horizontal">
              <button type="button" class="btn-primary" data-ep-action="apply" data-focusable="true">Play Episode</button>
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `;

  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');

  const iframe = el.querySelector<HTMLIFrameElement>('#embed-stream-iframe');
  const loadingLayer = el.querySelector<HTMLElement>('#embed-loading-layer');
  const hud = el.querySelector<HTMLElement>('#embed-player-hud');
  const subtitleEl = el.querySelector<HTMLElement>('#embed-subtitle');
  const ppBtn = el.querySelector<HTMLButtonElement>('#embed-pp-btn');
  const muteBtn = el.querySelector<HTMLButtonElement>('#embed-mute-btn');
  const subBtn = el.querySelector<HTMLButtonElement>('#embed-sub-btn');
  const serverBtn = el.querySelector<HTMLButtonElement>('#embed-server-btn');
  const curEl = el.querySelector<HTMLElement>('#embed-time-cur');
  const durEl = el.querySelector<HTMLElement>('#embed-time-dur');
  const fillEl = el.querySelector<HTMLElement>('#embed-bar-fill');
  const barTrack = el.querySelector<HTMLElement>('#embed-bar-track');
  const episodesDrawer = el.querySelector<HTMLElement>('#embed-episodes-drawer');
  const subsDrawer = el.querySelector<HTMLElement>('#embed-subs-drawer');
  const serversDrawer = el.querySelector<HTMLElement>('#embed-servers-drawer');

  const updateMetaUI = () => {
    if (subtitleEl) {
      const sub = getSubtitleText();
      subtitleEl.textContent = sub;
      subtitleEl.style.display = sub ? 'block' : 'none';
    }
    if (ppBtn) ppBtn.textContent = isPlaying ? 'Pause' : 'Play';
    if (muteBtn) muteBtn.textContent = `Mute: ${isMuted ? 'On' : 'Off'}`;
    if (subBtn) subBtn.textContent = `Sub: ${getSubLabel(currentSubLang)}`;
    if (serverBtn) serverBtn.textContent = `Server: ${activeServerName}`;
  };

  const syncProgressUI = () => {
    if (curEl) curEl.textContent = formatSec(lastPositionSec);
    if (durEl) durEl.textContent = lastDurationSec > 0 ? formatSec(lastDurationSec) : '--:--';
    if (fillEl) {
      const pct = lastDurationSec > 0 ? Math.min(100, Math.max(0, (lastPositionSec / lastDurationSec) * 100)) : 0;
      fillEl.style.width = `${pct}%`;
    }
  };

  const syncSubChips = () => {
    const chips = subsDrawer?.querySelectorAll<HTMLButtonElement>('button[data-sub-code]');
    if (!chips) return;
    for (const chip of chips) {
      chip.classList.toggle('active', (chip.dataset.subCode ?? '') === currentSubLang);
    }
  };

  const syncServerChips = () => {
    const chips = serversDrawer?.querySelectorAll<HTMLButtonElement>('button[data-server-id]');
    if (!chips) return;
    for (const chip of chips) {
      const raw = chip.dataset.serverId ?? '';
      const id = raw === '' ? null : Number(raw);
      chip.classList.toggle('active', id === selectedServerId);
    }
  };

  const persistProgress = () => {
    saveStreamProgress({
      mediaType: opts.mediaType,
      tmdbId: opts.tmdbId,
      season: opts.mediaType === 'tv' ? currentSeason : undefined,
      episode: opts.mediaType === 'tv' ? currentEpisode : undefined,
      positionSec: Math.round(lastPositionSec),
      durationSec: Math.round(lastDurationSec),
      serverId: selectedServerId,
    });
  };
  activeProgressSave = persistProgress;

  let hudHidden = false;

  const showHud = (pin = false) => {
    hudHidden = false;
    hud?.classList.remove('is-hidden');
    if (hideHudTimer !== null) {
      window.clearTimeout(hideHudTimer);
      hideHudTimer = null;
    }
    if (!pin && openDrawer === 'none') {
      hideHudTimer = window.setTimeout(() => {
        if (openDrawer === 'none') {
          hudHidden = true;
          hud?.classList.add('is-hidden');
        }
      }, 4500);
    }
  };

  const sendCmd = (command: Parameters<typeof sendBingeCommand>[1], value?: number) => {
    sendBingeCommand(iframe, command, value, '*');
  };

  const handleTogglePlay = () => {
    isPlaying = !isPlaying;
    sendCmd(isPlaying ? 'play' : 'pause');
    updateMetaUI();
    showHud();
  };

  const handleSeekBy = (delta: number) => {
    const target = lastDurationSec > 0
      ? Math.min(lastDurationSec, Math.max(0, lastPositionSec + delta))
      : Math.max(0, lastPositionSec + delta);
    lastPositionSec = target;
    sendCmd('seek', Math.round(target));
    syncProgressUI();
    showHud();
  };

  const handleToggleMute = () => {
    isMuted = !isMuted;
    sendCmd(isMuted ? 'mute' : 'unmute');
    updateMetaUI();
    showHud();
  };

  const loadStream = (preservePosition = false) => {
    if (!iframe) return;
    pendingSeekSec = preservePosition && lastPositionSec > 5 ? Math.round(lastPositionSec) : 0;
    if (!preservePosition) {
      lastPositionSec = 0;
      lastDurationSec = 0;
    }
    updateMetaUI();
    syncProgressUI();
    loadingLayer?.classList.remove('is-hidden');

    const url = buildBingeEmbedUrl({
      mediaType: opts.mediaType,
      tmdbId: opts.tmdbId,
      season: opts.mediaType === 'tv' ? currentSeason : undefined,
      episode: opts.mediaType === 'tv' ? currentEpisode : undefined,
      serverId: selectedServerId,
      subtitleLang: currentSubLang,
      autoplay: true,
    });

    if (loadTimeoutId !== null) window.clearTimeout(loadTimeoutId);
    loadTimeoutId = window.setTimeout(() => {
      loadingLayer?.classList.add('is-hidden');
    }, 5000);

    iframe.src = url;
    isPlaying = true;
    updateMetaUI();
    persistProgress();
    showHud();
  };

  iframe?.addEventListener('load', () => {
    if (loadTimeoutId !== null) {
      window.clearTimeout(loadTimeoutId);
      loadTimeoutId = null;
    }
    loadingLayer?.classList.add('is-hidden');
    // Keep remote/keyboard focus inside HomeTV's HUD so D-pad controls & Back always work.
    nav.restoreFocus();
  });

  let draftSeason = currentSeason;
  let draftEpisode = currentEpisode;

  const ensureEpisodeQuickGrid = () => {
    const qGrid = el.querySelector<HTMLElement>('#embed-ep-quick-grid');
    if (!qGrid || qGrid.childElementCount > 0) return;
    for (let i = 1; i <= 12; i++) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `filter-chip ${draftEpisode === i ? 'active' : ''}`;
      chip.dataset.epNum = String(i);
      chip.setAttribute('data-focusable', 'true');
      chip.setAttribute('data-focus-subtle', 'true');
      chip.textContent = `E${i}`;
      chip.addEventListener('click', () => {
        draftEpisode = i;
        syncEpisodePickerUI();
      });
      qGrid.appendChild(chip);
    }
  };

  const syncEpisodePickerUI = () => {
    const sVal = el.querySelector<HTMLElement>('#embed-season-val');
    const eVal = el.querySelector<HTMLElement>('#embed-ep-val');
    const qGrid = el.querySelector<HTMLElement>('#embed-ep-quick-grid');
    if (sVal) sVal.textContent = String(draftSeason);
    if (eVal) eVal.textContent = String(draftEpisode);
    if (qGrid) {
      ensureEpisodeQuickGrid();
      const chips = qGrid.querySelectorAll<HTMLButtonElement>('button[data-ep-num]');
      for (const chip of chips) {
        chip.classList.toggle('active', Number(chip.dataset.epNum) === draftEpisode);
      }
    }
  };

  const closeDrawers = (): boolean => {
    if (openDrawer === 'none') return false;
    episodesDrawer?.classList.remove('open');
    episodesDrawer?.setAttribute('aria-hidden', 'true');
    subsDrawer?.classList.remove('open');
    subsDrawer?.setAttribute('aria-hidden', 'true');
    serversDrawer?.classList.remove('open');
    serversDrawer?.setAttribute('aria-hidden', 'true');
    openDrawer = 'none';
    nav.popScope();
    showHud();
    return true;
  };
  activeDrawerCloser = closeDrawers;

  activeCleanup = () => {
    if (loadTimeoutId !== null) {
      window.clearTimeout(loadTimeoutId);
      loadTimeoutId = null;
    }
    if (openDrawer !== 'none') {
      openDrawer = 'none';
      nav.popScope();
    }
  };

  const openEpisodesDrawer = () => {
    if (!episodesDrawer) return;
    if (openDrawer === 'episodes') {
      closeDrawers();
      return;
    }
    if (openDrawer !== 'none') closeDrawers();
    draftSeason = currentSeason;
    draftEpisode = currentEpisode;
    syncEpisodePickerUI();
    openDrawer = 'episodes';
    episodesDrawer.classList.add('open');
    episodesDrawer.setAttribute('aria-hidden', 'false');
    showHud(true);
    nav.pushScope(episodesDrawer, '[data-ep-action="apply"]');
  };

  const openSubsDrawer = () => {
    if (!subsDrawer) return;
    if (openDrawer === 'subs') {
      closeDrawers();
      return;
    }
    if (openDrawer !== 'none') closeDrawers();
    syncSubChips();
    openDrawer = 'subs';
    subsDrawer.classList.add('open');
    subsDrawer.setAttribute('aria-hidden', 'false');
    showHud(true);
    nav.pushScope(subsDrawer, `button[data-sub-code="${CSS.escape(currentSubLang)}"]`);
  };

  const openServersDrawer = () => {
    if (!serversDrawer) return;
    if (openDrawer === 'servers') {
      closeDrawers();
      return;
    }
    if (openDrawer !== 'none') closeDrawers();
    syncServerChips();
    openDrawer = 'servers';
    serversDrawer.classList.add('open');
    serversDrawer.setAttribute('aria-hidden', 'false');
    showHud(true);
    const activeSelector = selectedServerId === null
      ? 'button[data-server-id=""]'
      : `button[data-server-id="${selectedServerId}"]`;
    nav.pushScope(serversDrawer, activeSelector);
  };

  // Listen to BingeAPI iframe postMessage events for live playback state, progress & server changes
  activeMessageListener = (ev: MessageEvent) => {
    if (!playerActive) return;
    const fromIframe = Boolean(iframe?.contentWindow && ev.source === iframe.contentWindow);
    if (!fromIframe && expectedOrigin && ev.origin && ev.origin !== expectedOrigin) {
      return;
    }
    const parsed = parseBingePostMessage(ev.data);
    if (!parsed) return;

    if (typeof parsed.currentTime === 'number' && parsed.currentTime >= 0) {
      lastPositionSec = parsed.currentTime;
    }
    if (typeof parsed.duration === 'number' && parsed.duration > 0) {
      lastDurationSec = parsed.duration;
    }

    switch (parsed.type) {
      case 'ready':
      case 'play':
        isPlaying = true;
        if (loadTimeoutId !== null) {
          window.clearTimeout(loadTimeoutId);
          loadTimeoutId = null;
        }
        loadingLayer?.classList.add('is-hidden');
        if (pendingSeekSec > 5) {
          const seekTo = pendingSeekSec;
          pendingSeekSec = 0;
          sendCmd('seek', seekTo);
        }
        updateMetaUI();
        syncProgressUI();
        break;
      case 'pause':
        isPlaying = false;
        updateMetaUI();
        syncProgressUI();
        if (lastPositionSec > 10) persistProgress();
        break;
      case 'timeupdate':
        syncProgressUI();
        if (lastPositionSec > 10) persistProgress();
        break;
      case 'server': {
        const matched = (parsed.serverId !== undefined ? getBingeServerById(parsed.serverId) : null)
          ?? (parsed.serverName ? getBingeServerByName(parsed.serverName) : null);
        if (matched) {
          activeServerName = matched.label;
        } else if (parsed.serverName) {
          activeServerName = parsed.serverName;
        }
        updateMetaUI();
        break;
      }
      case 'ended':
        isPlaying = false;
        updateMetaUI();
        persistProgress();
        if (opts.mediaType === 'tv') {
          showToast(`Finished S${currentSeason} E${currentEpisode}`);
          showHud(true);
        }
        break;
    }
  };
  window.addEventListener('message', activeMessageListener);

  // Wire HUD interactions & remote wake-up
  const handlePrevEpisode = () => {
    if (opts.mediaType !== 'tv') return;
    if (currentEpisode > 1) {
      currentEpisode -= 1;
    } else if (currentSeason > 1) {
      currentSeason -= 1;
      currentEpisode = 1;
    } else {
      return;
    }
    loadStream(false);
  };

  const handleNextEpisode = () => {
    if (opts.mediaType !== 'tv') return;
    currentEpisode += 1;
    loadStream(false);
  };

  activeMediaKeyHandler = (action: NavAction) => {
    showHud();
    switch (action) {
      case 'playPause':
        handleTogglePlay();
        break;
      case 'rewind':
        handleSeekBy(-15);
        break;
      case 'fastForward':
        handleSeekBy(30);
        break;
      case 'prevTrack':
        handlePrevEpisode();
        break;
      case 'nextTrack':
        handleNextEpisode();
        break;
    }
  };

  nav.setActionInterceptor((action: NavAction) => {
    if (action === 'back' || action === 'home' || action === 'volumeUp' || action === 'volumeDown' || action === 'volumeMute') {
      return false;
    }
    if (action === 'selectToggle') {
      handleTogglePlay();
      return true;
    }
    if (action === 'playPause' || action === 'rewind' || action === 'fastForward' || action === 'prevTrack' || action === 'nextTrack') {
      showHud();
      return false;
    }
    if (hudHidden && openDrawer === 'none') {
      showHud();
      nav.restoreFocus();
      return true;
    }
    showHud();
    return false;
  });

  barTrack?.addEventListener('click', (e) => {
    if (lastDurationSec <= 0) return;
    const rect = barTrack.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const target = ratio * lastDurationSec;
    lastPositionSec = target;
    sendCmd('seek', Math.round(target));
    syncProgressUI();
    showHud();
  });

  el.addEventListener('pointermove', () => showHud());
  el.addEventListener('focusin', () => showHud());

  el.querySelector('[data-embed-btn="close"]')?.addEventListener('click', () => {
    closePlayer();
    opts.onClose?.();
  });
  ppBtn?.addEventListener('click', handleTogglePlay);
  el.querySelector('[data-embed-btn="rewind"]')?.addEventListener('click', () => handleSeekBy(-15));
  el.querySelector('[data-embed-btn="forward"]')?.addEventListener('click', () => handleSeekBy(30));
  muteBtn?.addEventListener('click', handleToggleMute);
  el.querySelector('[data-embed-btn="subs"]')?.addEventListener('click', openSubsDrawer);
  el.querySelector('[data-embed-btn="servers"]')?.addEventListener('click', openServersDrawer);
  el.querySelector('[data-embed-btn="episodes"]')?.addEventListener('click', openEpisodesDrawer);
  el.querySelectorAll('[data-embed-btn="close-drawer"]').forEach((btn) => {
    btn.addEventListener('click', closeDrawers);
  });
  el.querySelector('[data-embed-btn="prev-ep"]')?.addEventListener('click', handlePrevEpisode);
  el.querySelector('[data-embed-btn="next-ep"]')?.addEventListener('click', handleNextEpisode);

  subsDrawer?.querySelectorAll<HTMLButtonElement>('button[data-sub-code]').forEach((chip) => {
    chip.addEventListener('click', () => {
      currentSubLang = chip.dataset.subCode ?? '';
      syncSubChips();
      updateMetaUI();
      closeDrawers();
      showToast(`Subtitles: ${getSubLabel(currentSubLang)}`);
      loadStream(true);
    });
  });

  serversDrawer?.querySelectorAll<HTMLButtonElement>('button[data-server-id]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const raw = chip.dataset.serverId ?? '';
      selectedServerId = raw === '' ? null : Number(raw);
      activeServerName = getBingeServerById(selectedServerId)?.label ?? 'Auto';
      syncServerChips();
      updateMetaUI();
      closeDrawers();
      showToast(`Server: ${activeServerName}`);
      loadStream(true);
    });
  });

  if (episodesDrawer) {
    episodesDrawer.querySelector('[data-ep-action="season-dec"]')?.addEventListener('click', () => {
      draftSeason = Math.max(1, draftSeason - 1);
      draftEpisode = 1;
      syncEpisodePickerUI();
    });
    episodesDrawer.querySelector('[data-ep-action="season-inc"]')?.addEventListener('click', () => {
      draftSeason = Math.min(Math.max(totalSeasons, draftSeason + 1), 99);
      draftEpisode = 1;
      syncEpisodePickerUI();
    });
    episodesDrawer.querySelector('[data-ep-action="ep-dec"]')?.addEventListener('click', () => {
      draftEpisode = Math.max(1, draftEpisode - 1);
      syncEpisodePickerUI();
    });
    episodesDrawer.querySelector('[data-ep-action="ep-inc"]')?.addEventListener('click', () => {
      draftEpisode = Math.min(999, draftEpisode + 1);
      syncEpisodePickerUI();
    });
    episodesDrawer.querySelector('[data-ep-action="apply"]')?.addEventListener('click', () => {
      currentSeason = draftSeason;
      currentEpisode = draftEpisode;
      closeDrawers();
      loadStream(false);
    });
  }

  nav.pushScope(el, '#embed-pp-btn');
  loadStream(false);
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function escapeHtml(str: string): string {
  return String(str || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m] ?? m));
}

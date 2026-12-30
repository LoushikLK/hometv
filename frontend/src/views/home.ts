// HomeTV OS Main Home Screen View (Data-Driven TMDB Discovery + Local Launcher)
import { createAppLauncherRow } from '../components/rows';
import {
  createDiscoveryHero,
  createDiscoveryRail,
  createEmptyDiscoveryHero,
  createGenreRail,
  createLoadingSkeleton,
  createOfflineIndicator,
  createProviderRail,
  openDiscoveryDetails,
} from '../components/discovery';
import { Backend } from '../services/backend';
import { createCinematicBackdrop } from '../services/artwork';
import { openMediaDetailDialog } from '../components/dialog';
import { openPlayer } from '../components/player';
import { loadCustomApps } from './category';
import type { AppEntry, GenreItem, HomepagePayload, IPTVChannel, MovieItem, RouteId, ShowItem, StreamingProvider } from '../types';

export function renderHomeView(
  container: HTMLElement,
  {
    apps,
    onLaunchApp,
    onNavigate,
  }: {
    apps: AppEntry[];
    onLaunchApp: (app: AppEntry) => void;
    onNavigate: (route: RouteId) => void;
  }
): void {
  const stack = document.createElement('div');
  stack.className = 'home-stack view-transition-enter';

  // Hero slot (full-bleed edge-to-edge overflow behind top bar & fading under Apps row)
  const heroSlot = document.createElement('div');
  heroSlot.className = 'home-hero-slot';
  const skeleton = createLoadingSkeleton();
  heroSlot.appendChild(skeleton.querySelector('.skeleton-hero') ?? document.createElement('div'));
  stack.appendChild(heroSlot);

  const statusSlot = document.createElement('div');
  statusSlot.className = 'home-content-above-hero';
  stack.appendChild(statusSlot);

  // Apps Row (Predefined Chromium web apps + custom saved apps + Kodi/Settings)
  const hasChromium = apps.some((a) => a.kind === 'chromium' && a.installed);
  const customApps = loadCustomApps().map((c) => ({ ...c, installed: hasChromium || c.installed }));
  const allApps = [...apps, ...customApps];
  if (allApps.length > 0) {
    const appsRow = createAppLauncherRow({
      groupId: 'home-apps',
      title: 'Apps & Streaming',
      subtitle: 'Predefined Chromium web apps & local media',
      apps: allApps,
      onLaunchApp,
    });
    appsRow.classList.add('home-content-above-hero');
    stack.appendChild(appsRow);
  }

  // Favorite Live Channels Slot (directly accessible from Home)
  const favoriteChannelsSlot = document.createElement('div');
  favoriteChannelsSlot.className = 'home-content-above-hero';
  stack.appendChild(favoriteChannelsSlot);
  void loadFavoriteChannelsRail(favoriteChannelsSlot, stack, onNavigate);

  // Dynamic TMDB Discovery Rails Slot (horizontal 16:9 cards)
  const discoverySlot = document.createElement('div');
  discoverySlot.className = 'home-stack home-content-above-hero';
  discoverySlot.style.gap = 'clamp(22px, 2.8vh, 36px)';
  stack.appendChild(discoverySlot);

  const renderFallbackHero = (msg: string) => {
    heroSlot.innerHTML = '';
    heroSlot.appendChild(createEmptyDiscoveryHero({
      message: msg,
      onOpenSettings: () => onNavigate('settings'),
      onRefresh: () => {
        void Backend.refreshHomepage().then((next) => {
          if (!document.contains(stack)) return;
          renderDiscoveryPayload(next, heroSlot, statusSlot, discoverySlot, onNavigate);
        }).catch(() => {
          if (!document.contains(stack)) return;
          renderFallbackHero('Could not reach TMDB proxy. Check your network or proxy URL in Settings → Content Discovery.');
        });
      },
    }));
  };

  // Load cached homepage from SQLite immediately (non-blocking)
  void Backend.getHomepage().then((payload) => {
    if (!document.contains(stack)) return;
    renderDiscoveryPayload(payload, heroSlot, statusSlot, discoverySlot, onNavigate);
  }).catch(() => {
    if (!document.contains(stack)) return;
    statusSlot.innerHTML = '';
    statusSlot.appendChild(createOfflineIndicator('Offline Mode — unable to load discovery cache'));
    renderFallbackHero('Your daily featured banner is cached locally for 24 hours once connected to your TMDB proxy.');
    renderEmptyDiscoveryState(discoverySlot, onNavigate);
  });

  // Remote hints
  const hintBar = document.createElement('footer');
  hintBar.className = 'remote-hint-bar';
  hintBar.innerHTML = `
    <span class="remote-hint"><kbd>◄</kbd> Sidebar</span>
    <span class="remote-hint"><kbd>▲▼◄►</kbd> Navigate</span>
    <span class="remote-hint"><kbd>OK</kbd> Select</span>
    <span class="remote-hint"><kbd>Back</kbd> Return</span>
  `;
  stack.appendChild(hintBar);

  container.innerHTML = '';
  container.appendChild(stack);
}

function renderEmptyDiscoveryState(discoverySlot: HTMLElement, onNavigate: (route: RouteId) => void): void {
  const empty = document.createElement('div');
  empty.className = 'empty-row-card glass-card';
  empty.setAttribute('data-focus-group', 'home-discovery-empty');
  empty.setAttribute('data-focus-axis', 'horizontal');
  empty.innerHTML = `
    <div class="empty-row-text">
      <h3>No discovery content cached yet</h3>
      <p>Configure your stateless TMDB Proxy URL in Settings → Content Discovery and press Refresh Homepage Now.</p>
    </div>
    <button type="button" class="btn-secondary glass-pill" data-focusable="true">
      <span>Open Settings</span>
    </button>
  `;
  empty.querySelector('button')?.addEventListener('click', () => onNavigate('settings'));
  discoverySlot.innerHTML = '';
  discoverySlot.appendChild(empty);
}

function renderDiscoveryPayload(
  payload: HomepagePayload,
  heroSlot: HTMLElement,
  statusSlot: HTMLElement,
  discoverySlot: HTMLElement,
  onNavigate: (route: RouteId) => void
): void {
  statusSlot.innerHTML = '';
  const hasContent = (payload.hero?.items?.length || 0) > 0 || (payload.sections?.length || 0) > 0;
  if (payload.offline && hasContent) {
    statusSlot.appendChild(createOfflineIndicator('Offline Mode — showing cached content'));
  } else if (payload.offline && payload.error && payload.error.includes('not configured')) {
    statusSlot.appendChild(createOfflineIndicator('Configure TMDB Proxy in Settings → Content Discovery for live catalog'));
  } else if (payload.offline) {
    statusSlot.appendChild(createOfflineIndicator('TMDB Proxy unreachable — showing cached content'));
  }

  heroSlot.innerHTML = '';
  if (payload.hero && payload.hero.items && payload.hero.items.length > 0) {
    heroSlot.appendChild(createDiscoveryHero({
      items: payload.hero.items,
      dateKey: payload.hero.dateKey,
      stale: payload.hero.stale,
      onDetails: openDiscoveryDetails,
    }));
  } else {
    const heroMsg = payload.error && payload.error.includes('not configured')
      ? 'Set your stateless TMDB Proxy URL in Settings → Content Discovery to load daily trending movies and series. Banners are cached locally for 24 hours.'
      : 'No cached hero banner yet. Connect to your TMDB proxy and press Refresh Banner — once fetched, it stays cached locally for 24 hours.';
    heroSlot.appendChild(createEmptyDiscoveryHero({
      message: heroMsg,
      onOpenSettings: () => onNavigate('settings'),
      onRefresh: () => {
        void Backend.refreshHomepage().then((next) => {
          if (!document.contains(heroSlot)) return;
          renderDiscoveryPayload(next, heroSlot, statusSlot, discoverySlot, onNavigate);
        });
      },
    }));
  }

  discoverySlot.innerHTML = '';
  if (!hasContent) {
    renderEmptyDiscoveryState(discoverySlot, onNavigate);
    return;
  }

  for (const section of payload.sections || []) {
    if (!section.items || section.items.length === 0) continue;
    discoverySlot.appendChild(createDiscoveryRail(section, openDiscoveryDetails));
  }

  const filterResultSlot = document.createElement('div');
  if (payload.providers && payload.providers.length > 0) {
    discoverySlot.appendChild(createProviderRail(payload.providers, payload.region || 'IN', (p: StreamingProvider) => {
      void Backend.getMoviesByProvider(p.providerId, payload.region || 'IN', 1).then((res) => {
        filterResultSlot.innerHTML = '';
        if (res.items && res.items.length > 0) {
          filterResultSlot.appendChild(createDiscoveryRail({
            id: `picked-provider-${p.providerId}`,
            type: 'provider_rail',
            title: `Popular on ${p.name}`,
            subtitle: `Availability metadata • Region ${payload.region || 'IN'}`,
            provider: p,
            items: res.items,
          }, openDiscoveryDetails));
        }
      });
    }));
  }
  if (payload.movieGenres && payload.movieGenres.length > 0) {
    discoverySlot.appendChild(createGenreRail(payload.movieGenres, (g: GenreItem) => {
      void Backend.getMoviesByGenre(g.id, 1).then((res) => {
        filterResultSlot.innerHTML = '';
        if (res.items && res.items.length > 0) {
          filterResultSlot.appendChild(createDiscoveryRail({
            id: `picked-genre-${g.id}`,
            type: 'genre_rail',
            title: `${g.name} Movies`,
            subtitle: 'Dynamic genre discovery',
            genreId: g.id,
            items: res.items,
          }, openDiscoveryDetails));
        }
      });
    }));
  }
  discoverySlot.appendChild(filterResultSlot);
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

function channelInitials(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9 ]+/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TV';
}

function formatClock(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function progProgress(startMs?: number, stopMs?: number): number {
  if (!startMs || !stopMs || stopMs <= startMs) return 0;
  const now = Date.now();
  if (now <= startMs) return 0;
  if (now >= stopMs) return 100;
  return Math.round(((now - startMs) / (stopMs - startMs)) * 100);
}

async function loadFavoriteChannelsRail(
  slot: HTMLElement,
  root: HTMLElement,
  onNavigate: (route: RouteId) => void
): Promise<void> {
  try {
    let status = await Backend.getIPTVStatus();
    if (!document.contains(root)) return;
    if (status.favoriteCount === 0) {
      slot.innerHTML = '';
      slot.appendChild(createEmptyFavoriteChannelsRow(onNavigate));
      return;
    }
    if (!status.loaded) {
      status = await Backend.refreshIPTV(false);
      if (!document.contains(root)) return;
    }
    const page = await Backend.queryIPTVChannels('Favorites', '', 0, 24);
    if (!document.contains(root)) return;
    const channels = page.channels || [];
    slot.innerHTML = '';
    if (channels.length === 0) {
      slot.appendChild(createEmptyFavoriteChannelsRow(onNavigate));
      return;
    }
    slot.appendChild(createFavoriteChannelsRow(channels, onNavigate));
  } catch {
    if (document.contains(root)) {
      slot.innerHTML = '';
      slot.appendChild(createEmptyFavoriteChannelsRow(onNavigate));
    }
  }
}

function createEmptyFavoriteChannelsRow(onNavigate: (route: RouteId) => void): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row home-fav-channels-row';
  section.innerHTML = `
    <div class="row-header">
      <h2 class="row-title">Favorite Channels</h2>
      <span class="row-subtitle">Quick access to Live TV</span>
    </div>
    <div class="empty-row-card glass-card" data-focus-group="home-fav-channels" data-focus-axis="horizontal">
      <div class="empty-row-text">
        <h3>No favorite channels yet</h3>
        <p>Open Live TV and select <strong>☆ Favorite</strong> on any channel to pin it here for one-click playback from Home.</p>
      </div>
      <button type="button" class="btn-secondary glass-pill" data-focusable="true">
        <span>Open Live TV</span>
      </button>
    </div>
  `;
  section.querySelector('button')?.addEventListener('click', () => onNavigate('tv'));
  return section;
}

function createFavoriteChannelsRow(
  channels: IPTVChannel[],
  onNavigate: (route: RouteId) => void
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row home-fav-channels-row';

  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `
    <h2 class="row-title">Favorite Channels</h2>
    <div class="home-fav-header-meta">
      <span class="row-subtitle">${channels.length} saved • Press OK to watch live</span>
      <button type="button" class="home-fav-all-btn" data-focusable="true" data-focus-subtle="true">Live TV →</button>
    </div>
  `;
  header.querySelector('.home-fav-all-btn')?.addEventListener('click', () => onNavigate('tv'));
  section.appendChild(header);

  const track = document.createElement('div');
  track.className = 'row-track home-fav-track';
  track.setAttribute('data-focus-group', 'home-fav-channels');
  track.setAttribute('data-focus-axis', 'horizontal');

  const playChannelAt = (index: number) => {
    const ch = channels[index];
    if (!ch) return;
    const sub = ch.now
      ? `${ch.now.title} (${formatClock(ch.now.startMs)} – ${formatClock(ch.now.stopMs)})${ch.next ? ` • Next: ${ch.next.title}` : ''}`
      : `${ch.group}${ch.country ? ` • ${ch.country}` : ''}`;

    openPlayer({
      kind: 'live',
      title: ch.name,
      subtitle: sub,
      src: ch.url,
      rawStreamUrl: ch.url,
      accent: '#21C8A8',
      secondary: '#0E2428',
      scene: 'aurora',
      onPrev: channels.length > 1 ? () => playChannelAt((index - 1 + channels.length) % channels.length) : undefined,
      onNext: channels.length > 1 ? () => playChannelAt((index + 1) % channels.length) : undefined,
    });
  };

  channels.forEach((ch, idx) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'tv-card home-fav-card glass-card';
    card.setAttribute('data-focusable', 'true');

    const initials = channelInitials(ch.name);
    const pct = progProgress(ch.now?.startMs, ch.now?.stopMs);
    const epgText = ch.now
      ? `${formatClock(ch.now.startMs)} • ${ch.now.title}`
      : ch.next
        ? `Next ${formatClock(ch.next.startMs)}: ${ch.next.title}`
        : `${ch.group}${ch.country ? ` • ${ch.country}` : ''}`;

    card.innerHTML = `
      <div class="tv-card-top">
        <div class="tv-card-logo">
          ${ch.logo ? `<img src="${escapeHtml(ch.logo)}" loading="lazy" alt="" onerror="this.parentElement.textContent='${escapeHtml(initials)}'" />` : escapeHtml(initials)}
        </div>
        <div class="tv-card-titles">
          <div class="tv-card-name" title="${escapeHtml(ch.name)}">${escapeHtml(ch.name)}</div>
          <div class="tv-card-meta">
            <span class="tv-live-dot" style="width:6px;height:6px;box-shadow:none;"></span>
            <span>${escapeHtml(ch.group)}</span>
            <span class="tv-fav-star">★</span>
          </div>
        </div>
      </div>
      <div class="tv-card-epg">${escapeHtml(epgText)}</div>
      ${ch.now ? `<div class="tv-card-progress"><div class="tv-card-progress-fill" style="width:${pct}%"></div></div>` : ''}
    `;

    card.addEventListener('click', () => playChannelAt(idx));
    track.appendChild(card);
  });

  section.appendChild(track);
  return section;
}

export function showMovieDetail(movie: MovieItem, apps: AppEntry[], onLaunchApp: (app: AppEntry) => void): void {
  const targetApp = apps.find((a) => a.id === movie.targetAppId);
  openMediaDetailDialog({
    title: movie.title,
    category: 'Movie',
    year: movie.year,
    duration: movie.runtime,
    quality: movie.quality,
    rating: movie.rating,
    genres: movie.genres,
    description: movie.description,
    backdropSrc: createCinematicBackdrop(movie.title, movie.accent, movie.secondary, movie.scene),
    note: `Director: ${movie.director} • Cast: ${movie.cast.join(', ')} • Audio: ${movie.audioTracks[0]} • Subtitles: ${movie.subtitles.join(', ')}`,
    primaryLabel: movie.progress ? 'Resume Movie' : 'Play Movie',
    onPrimary: () => openPlayer({
      kind: 'video',
      title: movie.title,
      subtitle: `${movie.year} • ${movie.runtime} • ${movie.quality}`,
      durationSec: 7800,
      initialSec: movie.progress ? Math.round((movie.progress / 100) * 7800) : 0,
      accent: movie.accent,
      secondary: movie.secondary,
      scene: movie.scene,
      audioTracks: movie.audioTracks,
      subtitles: movie.subtitles,
    }),
    secondaryLabel: targetApp ? `Open in ${targetApp.name}` : undefined,
    onSecondary: targetApp ? () => onLaunchApp(targetApp) : undefined,
  });
}

export function showShowDetail(show: ShowItem): void {
  const firstPending = show.episodes.find((e) => !e.watched) || show.episodes[0];
  openMediaDetailDialog({
    title: show.title,
    category: 'TV Series',
    year: show.year,
    duration: `${show.seasonsCount} Season${show.seasonsCount > 1 ? 's' : ''}`,
    quality: show.quality,
    rating: show.rating,
    genres: show.genres,
    description: show.description,
    backdropSrc: createCinematicBackdrop(show.title, show.accent, show.secondary, show.scene),
    note: `Cast: ${show.cast.join(', ')} • Next Up: S${firstPending.season} E${firstPending.number} — ${firstPending.title} (${firstPending.runtime})`,
    primaryLabel: `Play S${firstPending.season} E${firstPending.number}`,
    onPrimary: () => openPlayer({
      kind: 'video',
      title: `${show.title} — ${firstPending.title}`,
      subtitle: `Season ${firstPending.season}, Episode ${firstPending.number} • ${firstPending.runtime}`,
      durationSec: 3100,
      initialSec: firstPending.progress ? Math.round((firstPending.progress / 100) * 3100) : 0,
      accent: show.accent,
      secondary: show.secondary,
      scene: show.scene,
    }),
  });
}

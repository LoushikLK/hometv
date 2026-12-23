// HomeTV Reusable TMDB Discovery Components
import { createCinematicBackdrop, setAmbientMood } from '../services/artwork';
import {
  getLastWatchedForShow,
  getStreamProgress,
} from '../services/binge';
import { isDialogOpen } from './dialog';
import { openEmbedPlayer } from './player';
import { openMediaDetailPage } from '../views/detail';
import type { DiscoveryMedia, GenreItem, HomepageSection, StreamingProvider } from '../types';

const HERO_AUTO_MS = 9000;
let discoveryHeroTimer: number | null = null;

export function stopDiscoveryHeroTimer(): void {
  if (discoveryHeroTimer !== null) {
    window.clearInterval(discoveryHeroTimer);
    discoveryHeroTimer = null;
  }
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

function placeholderArt(title: string, mediaType: string): string {
  return createCinematicBackdrop(
    title,
    mediaType === 'tv' ? '#21C8A8' : '#6C8CFF',
    mediaType === 'tv' ? '#0E2428' : '#131C32',
    mediaType === 'tv' ? 'horizon' : 'cosmos'
  );
}

export function createOfflineIndicator(text: string): HTMLElement {
  const pill = document.createElement('div');
  pill.className = 'discovery-offline-pill';
  pill.setAttribute('role', 'status');
  pill.innerHTML = `<span class="discovery-offline-dot" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  return pill;
}

export function createLoadingSkeleton(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'home-stack';
  wrap.innerHTML = `
    <div class="skeleton-hero" aria-label="Loading featured content"></div>
    <section class="content-row">
      <div class="row-header"><h2 class="row-title">Loading Discovery...</h2></div>
      <div class="skeleton-rail-row">
        ${Array.from({ length: 7 }).map(() => `<div class="skeleton-poster"></div>`).join('')}
      </div>
    </section>
  `;
  return wrap;
}

export function createDiscoveryHero({
  items,
  dateKey,
  stale,
  onDetails,
}: {
  items: DiscoveryMedia[];
  dateKey?: string;
  stale?: boolean;
  onDetails: (item: DiscoveryMedia) => void;
}): HTMLElement {
  stopDiscoveryHeroTimer();

  const section = document.createElement('section');
  section.className = 'hero-section discovery-tv-hero';
  section.setAttribute('aria-label', 'Daily Trending Hero Banner');
  section.setAttribute('aria-roledescription', 'carousel');
  if (items.length === 0) return section;

  let currentIndex = 0;
  let paused = false;

  const backdropWrap = document.createElement('div');
  backdropWrap.className = 'hero-backdrop-wrap';
  const layerA = document.createElement('img');
  layerA.className = 'hero-artwork is-active';
  layerA.alt = '';
  layerA.decoding = 'async';
  const layerB = document.createElement('img');
  layerB.className = 'hero-artwork';
  layerB.alt = '';
  layerB.decoding = 'async';
  backdropWrap.appendChild(layerA);
  backdropWrap.appendChild(layerB);
  section.appendChild(backdropWrap);

  let activeLayer = layerA;
  let idleLayer = layerB;

  const scrim = document.createElement('div');
  scrim.className = 'hero-scrim';
  section.appendChild(scrim);

  const content = document.createElement('div');
  content.className = 'hero-content';
  content.innerHTML = `
    <div class="hero-badge-row" id="disc-hero-badges"></div>
    <img id="disc-hero-logo" class="hero-logo-img" alt="" style="display:none;" />
    <h1 class="hero-title" id="disc-hero-title"></h1>
    <p class="hero-description" id="disc-hero-overview"></p>
    <div class="hero-genre-row" id="disc-hero-genres"></div>
    <div class="hero-actions" data-focus-group="hero-actions" data-focus-axis="horizontal">
      <button type="button" class="btn-primary" data-hero-btn="watch" data-focusable="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
        <span id="disc-hero-watch-label">Watch Now</span>
      </button>
      <button type="button" class="btn-secondary glass-pill" data-hero-btn="details" data-focusable="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
        <span>View Details</span>
      </button>
    </div>
  `;
  section.appendChild(content);

  const navCluster = document.createElement('div');
  navCluster.className = 'hero-nav-cluster';

  const arrowRow = document.createElement('div');
  arrowRow.className = 'hero-arrow-row';
  const counterEl = document.createElement('span');
  counterEl.className = 'hero-counter';

  const indicators = document.createElement('div');
  indicators.className = 'hero-indicators';
  if (items.length > 1) {
    arrowRow.setAttribute('data-focus-group', 'hero-actions');
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'hero-arrow-btn';
    prevBtn.setAttribute('data-focusable', 'true');
    prevBtn.setAttribute('data-focus-subtle', 'true');
    prevBtn.setAttribute('aria-label', 'Previous featured title');
    prevBtn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 18l-6-6 6-6"/></svg>`;
    prevBtn.addEventListener('click', () => {
      showSlide(currentIndex - 1, true);
      restartTimer();
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'hero-arrow-btn';
    nextBtn.setAttribute('data-focusable', 'true');
    nextBtn.setAttribute('data-focus-subtle', 'true');
    nextBtn.setAttribute('aria-label', 'Next featured title');
    nextBtn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 18l6-6-6-6"/></svg>`;
    nextBtn.addEventListener('click', () => {
      showSlide(currentIndex + 1, true);
      restartTimer();
    });

    counterEl.textContent = `1 / ${items.length}`;
    arrowRow.appendChild(prevBtn);
    arrowRow.appendChild(counterEl);
    arrowRow.appendChild(nextBtn);

    indicators.setAttribute('data-focus-group', 'hero-actions');
    items.forEach((it, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `hero-dot ${idx === 0 ? 'active' : ''}`;
      dot.setAttribute('data-focusable', 'true');
      dot.setAttribute('data-focus-subtle', 'true');
      dot.setAttribute('aria-label', `Featured ${idx + 1}: ${it.title}`);
      dot.innerHTML = '<span class="hero-dot-fill"></span>';
      dot.addEventListener('click', () => {
        showSlide(idx, true);
        restartTimer();
      });
      indicators.appendChild(dot);
    });

    navCluster.appendChild(arrowRow);
    navCluster.appendChild(indicators);
    section.appendChild(navCluster);
  }

  const badgeRow = content.querySelector<HTMLElement>('#disc-hero-badges');
  const logoImg = content.querySelector<HTMLImageElement>('#disc-hero-logo');
  const titleEl = content.querySelector<HTMLElement>('#disc-hero-title');
  const overviewEl = content.querySelector<HTMLElement>('#disc-hero-overview');
  const genreRow = content.querySelector<HTMLElement>('#disc-hero-genres');
  const watchLabel = content.querySelector<HTMLElement>('#disc-hero-watch-label');

  function renderSlide(item: DiscoveryMedia, animate: boolean): void {
    const fallback = placeholderArt(item.title, item.mediaType);
    const src = item.backdropUrl || fallback;

    idleLayer.onerror = () => {
      idleLayer.onerror = null;
      idleLayer.src = fallback;
    };
    if (animate) {
      idleLayer.src = src;
      idleLayer.classList.add('is-active');
      activeLayer.classList.remove('is-active');
      const prev = activeLayer;
      activeLayer = idleLayer;
      idleLayer = prev;
    } else {
      activeLayer.onerror = () => {
        activeLayer.onerror = null;
        activeLayer.src = fallback;
      };
      activeLayer.src = src;
      activeLayer.classList.add('is-active');
      idleLayer.classList.remove('is-active');
    }

    setAmbientMood(item.mediaType === 'tv' ? '#21C8A8' : '#6C8CFF', '#131C32');

    if (badgeRow) {
      const pills: string[] = [
        `<span class="hero-category">${item.mediaType === 'tv' ? 'Trending Series' : 'Trending Movie'}</span>`,
      ];
      if (item.rating > 0) pills.push(`<span class="hero-pill-meta hero-pill-rating">★ ${item.rating.toFixed(1)}</span>`);
      if (item.year > 0) pills.push(`<span class="hero-meta">${item.year}</span>`);
      if (dateKey) pills.push(`<span class="hero-meta">${stale ? 'Cached' : 'Daily Pick'} • ${escapeHtml(dateKey)}</span>`);
      badgeRow.innerHTML = pills.join('');
    }

    if (logoImg && titleEl) {
      if (item.logoUrl) {
        logoImg.style.display = 'block';
        logoImg.src = item.logoUrl;
        logoImg.alt = item.title;
        titleEl.style.display = 'none';
        logoImg.onerror = () => {
          logoImg.style.display = 'none';
          titleEl.style.display = 'block';
        };
      } else {
        logoImg.style.display = 'none';
        titleEl.style.display = 'block';
      }
      titleEl.textContent = item.title;
    }

    if (overviewEl) overviewEl.textContent = item.overview || '';
    if (watchLabel) {
      if (item.mediaType === 'tv') {
        const last = getLastWatchedForShow(item.tmdbId);
        watchLabel.textContent = last ? `Resume S${last.season ?? 1} E${last.episode ?? 1}` : 'Watch S1 E1';
      } else {
        const prog = getStreamProgress('movie', item.tmdbId);
        watchLabel.textContent = prog && prog.positionSec > 15 ? 'Resume Movie' : 'Watch Now';
      }
    }
    if (genreRow) {
      const g = item.genres || [];
      genreRow.innerHTML = g.slice(0, 4).map((name) => `<span class="hero-genre-chip">${escapeHtml(name)}</span>`).join('');
      genreRow.style.display = g.length > 0 ? 'flex' : 'none';
    }

    if (items.length > 1) {
      counterEl.textContent = `${currentIndex + 1} / ${items.length}`;
    }
    indicators.querySelectorAll<HTMLButtonElement>('.hero-dot').forEach((d, idx) => {
      const isActive = idx === currentIndex;
      d.classList.toggle('active', isActive);
      const fill = d.querySelector<HTMLElement>('.hero-dot-fill');
      if (fill && isActive) {
        fill.style.animation = 'none';
        void fill.offsetWidth;
        fill.style.animation = '';
      }
    });
  }

  function showSlide(nextIdx: number, animate = true): void {
    const idx = (nextIdx + items.length) % items.length;
    if (idx === currentIndex && animate) return;
    currentIndex = idx;
    renderSlide(items[currentIndex], animate);
  }

  function restartTimer(): void {
    stopDiscoveryHeroTimer();
    if (items.length <= 1) return;
    discoveryHeroTimer = window.setInterval(() => {
      if (paused || isDialogOpen() || document.body.classList.contains('low-effects') || !document.contains(section)) {
        if (!document.contains(section)) stopDiscoveryHeroTimer();
        return;
      }
      showSlide(currentIndex + 1, true);
    }, HERO_AUTO_MS);
  }

  content.querySelector('[data-hero-btn="watch"]')?.addEventListener('click', () => {
    const item = items[currentIndex];
    const isTV = item.mediaType === 'tv';
    const last = isTV ? getLastWatchedForShow(item.tmdbId) : null;
    openEmbedPlayer({
      mediaType: isTV ? 'tv' : 'movie',
      tmdbId: item.tmdbId,
      title: item.title,
      subtitle: item.year > 0 ? `${item.year}` : undefined,
      backdropUrl: item.backdropUrl || item.posterUrl,
      season: isTV ? (last?.season ?? 1) : undefined,
      episode: isTV ? (last?.episode ?? 1) : undefined,
    });
  });

  content.querySelector('[data-hero-btn="details"]')?.addEventListener('click', () => {
    onDetails(items[currentIndex]);
  });

  section.addEventListener('focusin', () => { paused = true; section.classList.add('is-paused'); });
  section.addEventListener('focusout', () => { paused = false; section.classList.remove('is-paused'); });

  renderSlide(items[0], false);
  restartTimer();
  return section;
}

export function createDiscoveryMediaCard(item: DiscoveryMedia, onSelect: (m: DiscoveryMedia) => void): HTMLButtonElement {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'media-card glass-card';
  card.setAttribute('data-focusable', 'true');

  const fallback = placeholderArt(item.title, item.mediaType);
  const imgSrc = item.backdropUrl || item.posterUrl || fallback;
  const metaParts: string[] = [];
  if (item.year > 0) metaParts.push(String(item.year));
  if (item.rating > 0) metaParts.push(`★ ${item.rating.toFixed(1)}`);

  card.innerHTML = `
    <div class="media-poster">
      <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" />
      <div class="media-poster-scrim"></div>
      <div class="media-badge-row">
        <span class="media-type-pill">${item.mediaType === 'tv' ? 'TV' : 'Movie'}</span>
      </div>
      <div class="media-overlay-info">
        <div class="media-title">${escapeHtml(item.title)}</div>
        <div class="media-meta">${escapeHtml(metaParts.join(' • '))}</div>
      </div>
    </div>
  `;

  const img = card.querySelector('img');
  if (img) {
    img.onerror = () => {
      img.onerror = null;
      img.src = fallback;
    };
  }
  card.addEventListener('click', () => onSelect(item));
  return card;
}

export function createDiscoveryPosterCard(item: DiscoveryMedia, onSelect: (m: DiscoveryMedia) => void): HTMLButtonElement {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster-card glass-card';
  card.style.width = '100%';
  card.style.flex = 'unset';
  card.setAttribute('data-focusable', 'true');

  const fallback = placeholderArt(item.title, item.mediaType);
  const imgSrc = item.posterUrl || item.backdropUrl || fallback;
  const metaParts: string[] = [];
  if (item.year > 0) metaParts.push(String(item.year));
  if (item.rating > 0) metaParts.push(`★ ${item.rating.toFixed(1)}`);

  card.innerHTML = `
    <div class="poster-art">
      <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" />
      <div class="media-poster-scrim"></div>
      ${item.rating > 0 ? `<div class="media-badge-row"><span class="media-badge">★ ${item.rating.toFixed(1)}</span></div>` : ''}
      <div class="media-overlay-info">
        <div class="media-title">${escapeHtml(item.title)}</div>
        <div class="media-meta">${escapeHtml(metaParts.join(' • '))}</div>
      </div>
    </div>
  `;

  const img = card.querySelector('img');
  if (img) {
    img.onerror = () => {
      img.onerror = null;
      img.src = fallback;
    };
  }
  card.addEventListener('click', () => onSelect(item));
  return card;
}

export function createEmptyDiscoveryHero({
  message,
  onOpenSettings,
  onRefresh,
}: {
  message: string;
  onOpenSettings: () => void;
  onRefresh: () => void;
}): HTMLElement {
  stopDiscoveryHeroTimer();

  const section = document.createElement('section');
  section.className = 'hero-section discovery-tv-hero';
  section.setAttribute('aria-label', 'Featured Hero Banner');

  const bg = placeholderArt('HomeTV Discovery', 'movie');
  section.innerHTML = `
    <div class="hero-backdrop-wrap" aria-hidden="true">
      <img class="hero-artwork is-active" src="${escapeHtml(bg)}" alt="" decoding="async" />
    </div>
    <div class="hero-scrim" aria-hidden="true"></div>
    <div class="hero-content">
      <div class="hero-badge-row">
        <span class="hero-category">Featured • 24h Cache</span>
        <span class="hero-pill-meta">Offline Ready</span>
      </div>
      <h1 class="hero-title">HomeTV Discovery</h1>
      <p class="hero-description">${escapeHtml(message)}</p>
      <div class="hero-actions" data-focus-group="hero-actions" data-focus-axis="horizontal">
        <button type="button" class="btn-primary" data-hero-action="settings" data-focusable="true">
          <span>Configure TMDB Proxy</span>
        </button>
        <button type="button" class="btn-secondary glass-pill" data-hero-action="refresh" data-focusable="true">
          <span>Refresh Banner</span>
        </button>
      </div>
    </div>
  `;

  section.querySelector('[data-hero-action="settings"]')?.addEventListener('click', onOpenSettings);
  section.querySelector('[data-hero-action="refresh"]')?.addEventListener('click', onRefresh);
  return section;
}

export function createDiscoveryRail(section: HomepageSection, onSelect: (m: DiscoveryMedia) => void): HTMLElement {
  const el = document.createElement('section');
  el.className = 'content-row';

  let titleHTML = escapeHtml(section.title);
  if (section.type === 'provider_rail' && section.provider?.logoUrl) {
    titleHTML = `<span class="discovery-provider-badge"><img class="discovery-provider-logo" src="${escapeHtml(section.provider.logoUrl)}" alt="" loading="lazy" />${titleHTML}</span>`;
  }

  el.innerHTML = `
    <div class="row-header">
      <h2 class="row-title">${titleHTML}</h2>
      <span class="row-subtitle">${escapeHtml(section.subtitle || (section.stale ? 'Cached offline' : ''))}</span>
    </div>
  `;

  const track = document.createElement('div');
  track.className = 'row-track';
  track.setAttribute('data-focus-group', `disc-${section.id}`);
  track.setAttribute('data-focus-axis', 'horizontal');

  for (const item of section.items) {
    track.appendChild(createDiscoveryMediaCard(item, onSelect));
  }
  el.appendChild(track);
  return el;
}

export function createGenreRail(genres: GenreItem[], onPickGenre: (g: GenreItem) => void): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row';
  section.innerHTML = `<div class="row-header"><h2 class="row-title">Browse by Genre</h2><span class="row-subtitle">Dynamic TMDB categories</span></div>`;

  const row = document.createElement('div');
  row.className = 'discovery-provider-strip';
  row.setAttribute('data-focus-group', 'disc-genres');
  row.setAttribute('data-focus-axis', 'horizontal');

  for (const g of genres) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-chip';
    btn.setAttribute('data-focusable', 'true');
    btn.setAttribute('data-focus-subtle', 'true');
    btn.textContent = g.name;
    btn.addEventListener('click', () => onPickGenre(g));
    row.appendChild(btn);
  }
  section.appendChild(row);
  return section;
}

export function createProviderRail(providers: StreamingProvider[], region: string, onPickProvider: (p: StreamingProvider) => void): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row';
  section.innerHTML = `<div class="row-header"><h2 class="row-title">Streaming Services</h2><span class="row-subtitle">Region ${escapeHtml(region)} • Availability metadata</span></div>`;

  const row = document.createElement('div');
  row.className = 'discovery-provider-strip';
  row.setAttribute('data-focus-group', 'disc-providers');
  row.setAttribute('data-focus-axis', 'horizontal');

  for (const p of providers.filter((x) => x.enabled)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'provider-chip-card glass-card';
    btn.setAttribute('data-focusable', 'true');
    btn.setAttribute('data-focus-subtle', 'true');
    btn.innerHTML = `
      ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="" loading="lazy" />` : ''}
      <span>${escapeHtml(p.name)}</span>
    `;
    btn.addEventListener('click', () => onPickProvider(p));
    row.appendChild(btn);
  }
  section.appendChild(row);
  return section;
}

export function openDiscoveryDetails(item: DiscoveryMedia): void {
  openMediaDetailPage(item);
}

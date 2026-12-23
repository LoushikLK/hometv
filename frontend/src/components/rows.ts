// HomeTV Reusable Content & App Row Components (TypeScript)
import {
  createCinematicBackdrop,
  getAppIconSVG,
  getAppVisualMeta,
  setAmbientMood,
  type ArtworkScene,
} from '../services/artwork';
import type { AppEntry } from '../types';

export interface MediaItem {
  id: string;
  title: string;
  category?: string;
  meta?: string;
  description?: string;
  year?: string;
  duration?: string;
  quality?: string;
  rating?: string;
  genres?: string[];
  accent?: string;
  secondary?: string;
  scene?: ArtworkScene;
  targetAppId?: string;
  progress?: number;
}

export function createAppLauncherRow({
  groupId = 'app-launcher',
  title = 'Your Apps',
  subtitle = 'Press OK to launch full-screen',
  apps = [],
  onLaunchApp,
}: {
  groupId?: string;
  title?: string;
  subtitle?: string;
  apps: AppEntry[];
  onLaunchApp: (app: AppEntry) => void;
}): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row';

  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `<h2 class="row-title">${escapeHtml(title)}</h2><span class="row-subtitle">${escapeHtml(subtitle)}</span>`;
  section.appendChild(header);

  const track = document.createElement('div');
  track.className = 'row-track row-track-apps';
  track.setAttribute('data-focus-group', groupId);
  track.setAttribute('data-focus-axis', 'horizontal');

  for (const app of apps) {
    const visual = getAppVisualMeta(app.id);
    const tile = document.createElement('div');
    tile.className = 'app-tile';

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `app-card ${app.installed ? '' : 'is-missing'}`;
    card.setAttribute('data-focusable', 'true');
    card.setAttribute('data-app-id', app.id);
    card.setAttribute('aria-label', app.name);
    card.style.setProperty('--tile-accent', visual.accent);
    card.style.setProperty('--focus-glow', visual.glow);
    card.style.setProperty('--focus-ring', visual.ring);
    card.style.setProperty('--tile-bg', visual.tileBg);

    const statusBadge = app.installed
      ? ''
      : `<span class="app-status-pill missing">Missing</span>`;

    card.innerHTML = `
      <div class="app-card-sheen" aria-hidden="true"></div>
      ${statusBadge}
      <div class="app-logo">${getAppIconSVG(app.id)}</div>
    `;

    const label = document.createElement('div');
    label.className = 'app-tile-label';
    label.textContent = app.name;

    card.addEventListener('click', () => onLaunchApp(app));
    card.addEventListener('focus', () => {
      tile.classList.add('is-focused');
      setAmbientMood(visual.accent, visual.secondary);
    });
    card.addEventListener('blur', () => tile.classList.remove('is-focused'));
    card.addEventListener('pointerenter', () => setAmbientMood(visual.accent, visual.secondary));

    tile.appendChild(card);
    tile.appendChild(label);
    track.appendChild(tile);
  }

  section.appendChild(track);
  return section;
}

export function createContinueWatchingRow({
  items = [],
  onResume,
  onOpenKodi,
}: {
  items?: MediaItem[];
  onResume: (item: MediaItem) => void;
  onOpenKodi: () => void;
}): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row';

  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `<h2 class="row-title">Continue Watching</h2><span class="row-subtitle">Local media &amp; recent sessions</span>`;
  section.appendChild(header);

  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-row-card glass-card';
    empty.setAttribute('data-focus-group', 'continue-watching');
    empty.setAttribute('data-focus-axis', 'horizontal');
    empty.innerHTML = `
      <div class="empty-row-text">
        <h3>Ready for your next watch</h3>
        <p>Launch Kodi for your local movie library, or jump into YouTube, Netflix, and Prime Video above.</p>
      </div>
      <button type="button" class="btn-secondary glass-pill" data-focusable="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
        <span>Open Kodi</span>
      </button>
    `;
    empty.querySelector('button')?.addEventListener('click', onOpenKodi);
    section.appendChild(empty);
    return section;
  }

  const track = document.createElement('div');
  track.className = 'row-track';
  track.setAttribute('data-focus-group', 'continue-watching');
  track.setAttribute('data-focus-axis', 'horizontal');

  for (const item of items) {
    track.appendChild(createMediaCard(item, () => onResume(item)));
  }

  section.appendChild(track);
  return section;
}

export function createMediaRow({
  groupId,
  title,
  subtitle = '',
  items = [],
  onSelectItem,
}: {
  groupId: string;
  title: string;
  subtitle?: string;
  items: MediaItem[];
  onSelectItem: (item: MediaItem) => void;
}): HTMLElement {
  const section = document.createElement('section');
  section.className = 'content-row';

  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `<h2 class="row-title">${escapeHtml(title)}</h2><span class="row-subtitle">${escapeHtml(subtitle)}</span>`;
  section.appendChild(header);

  const track = document.createElement('div');
  track.className = 'row-track';
  track.setAttribute('data-focus-group', groupId);
  track.setAttribute('data-focus-axis', 'horizontal');

  for (const item of items) {
    track.appendChild(createMediaCard(item, () => onSelectItem(item)));
  }

  section.appendChild(track);
  return section;
}

export function createMediaCard(item: MediaItem, onClick: () => void): HTMLButtonElement {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'media-card glass-card';
  card.setAttribute('data-focusable', 'true');

  const accent = item.accent || '#78AFFF';
  const secondary = item.secondary || '#182034';
  card.style.setProperty('--focus-ring', 'rgba(255, 255, 255, 0.36)');
  card.style.setProperty('--focus-glow', `${accent}33`);

  const poster = createCinematicBackdrop(item.title, accent, secondary, item.scene || 'cosmos');
  const progressBar = typeof item.progress === 'number'
    ? `<div class="media-progress-track"><div class="media-progress-fill" style="width:${Math.min(100, Math.max(0, item.progress))}%"></div></div>`
    : '';

  const badges: string[] = [];
  if (item.quality) badges.push(`<span class="media-badge">${escapeHtml(item.quality)}</span>`);
  if (item.rating) badges.push(`<span class="media-badge media-badge-rating">★ ${escapeHtml(item.rating)}</span>`);

  const metaParts: string[] = [];
  if (item.year) metaParts.push(item.year);
  if (item.duration) metaParts.push(item.duration);
  const metaLine = metaParts.length > 0 ? metaParts.join(' • ') : (item.meta || '');

  card.innerHTML = `
    <div class="media-poster">
      <img src="${poster}" alt="" loading="lazy" decoding="async" />
      <div class="media-poster-scrim" aria-hidden="true"></div>
      ${badges.length > 0 ? `<div class="media-badge-row">${badges.join('')}</div>` : ''}
      ${progressBar}
      <div class="media-overlay-info">
        <div class="media-title">${escapeHtml(item.title)}</div>
        <div class="media-meta">${escapeHtml(metaLine)}</div>
      </div>
    </div>
  `;

  card.addEventListener('click', onClick);
  card.addEventListener('focus', () => setAmbientMood(accent, secondary));
  return card;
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

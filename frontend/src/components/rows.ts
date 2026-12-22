// HomeTV Reusable Content & App Row Components (TypeScript)
import { createPlaceholderBackdrop, getAppIconSVG } from '../services/artwork';
import type { AppEntry } from '../types';

export interface MediaItem {
  id: string;
  title: string;
  meta?: string;
  accent?: string;
  secondary?: string;
  targetAppId?: string;
  progress?: number;
}

export function createAppLauncherRow({
  groupId = 'app-launcher',
  title = 'Apps',
  subtitle = 'Configured launch targets',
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
  track.className = 'row-track';
  track.setAttribute('data-focus-group', groupId);
  track.setAttribute('data-focus-axis', 'horizontal');

  for (const app of apps) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'app-card glass-card';
    card.setAttribute('data-focusable', 'true');
    card.setAttribute('data-app-id', app.id);

    const statusBadge = app.installed
      ? `<span class="app-status-pill">${app.kind === 'chromium' ? 'Web' : (app.kind === 'internal' ? 'System' : 'Ready')}</span>`
      : `<span class="app-status-pill missing">Not Installed</span>`;

    card.innerHTML = `
      <div class="app-card-top">
        <div class="app-icon-wrap">${getAppIconSVG(app.id)}</div>
        ${statusBadge}
      </div>
      <div>
        <div class="app-card-title">${escapeHtml(app.name)}</div>
        <div class="app-card-sub">${escapeHtml(app.description || '')}</div>
      </div>
    `;

    card.addEventListener('click', () => onLaunchApp(app));
    track.appendChild(card);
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
        <h3>No recent playback history</h3>
        <p>Launch Kodi for local movies and shows, or open a streaming app above.</p>
      </div>
      <button type="button" class="btn-secondary glass-pill" data-focusable="true">Open Kodi</button>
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
    const card = createMediaCard(item, () => onResume(item));
    track.appendChild(card);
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

  const poster = createPlaceholderBackdrop(item.title, item.accent || '#78AFFF', item.secondary || '#182034');
  const progressBar = typeof item.progress === 'number'
    ? `<div class="media-progress-track"><div class="media-progress-fill" style="width:${Math.min(100, Math.max(0, item.progress))}%"></div></div>`
    : '';

  card.innerHTML = `
    <div class="media-poster">
      <img src="${poster}" alt="" loading="lazy" decoding="async" />
      ${progressBar}
    </div>
    <div class="media-info">
      <div class="media-title">${escapeHtml(item.title)}</div>
      <div class="media-meta">${escapeHtml(item.meta || 'Placeholder item')}</div>
    </div>
  `;

  card.addEventListener('click', onClick);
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

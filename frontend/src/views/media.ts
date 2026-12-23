// HomeTV OS Local Music Library & Photos Gallery Views
import { Backend } from '../services/backend';
import { nav } from '../services/navigation';
import { openImageViewer } from '../components/image_viewer';
import { openPlayer } from '../components/player';
import { formatFileSize, formatShortDate } from '../components/file_actions';
import type { FileEntry, IndexedFolder, IndexedMediaItem, LocalMediaIndex, MediaServerInfo } from '../types';

export interface MediaViewOptions {
  slideshowSeconds?: number;
  onOpenSources?: () => void;
}

let cachedPhotos: LocalMediaIndex | null = null;
let cachedMusic: LocalMediaIndex | null = null;
let cachedServer: MediaServerInfo | null = null;
let activePhotoFolder = '';
let activeMusicFolder = '';

function buildThumbUrl(server: MediaServerInfo | null, targetPath?: string): string {
  if (!server || !server.baseUrl || !server.token || !targetPath) return '';
  const params = new URLSearchParams({ token: server.token, path: targetPath });
  return `${server.baseUrl}/thumb?${params.toString()}`;
}

function attachThumb(container: HTMLElement, src: string, className = 'fm-thumb-img'): void {
  if (!src) return;
  const img = document.createElement('img');
  img.className = className;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = '';
  img.addEventListener('load', () => container.classList.add('has-thumb'));
  img.addEventListener('error', () => img.remove());
  img.src = src;
  container.prepend(img);
}

function toFileEntry(item: IndexedMediaItem): FileEntry {
  return {
    name: item.name,
    path: item.path,
    isDir: false,
    size: item.size,
    modTime: item.modTime,
    ext: item.ext,
    mimeType: item.category === 'audio' ? 'audio/*' : 'image/*',
    category: item.category,
    isHidden: false,
    readOnly: false,
  };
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

function makePillBtn(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `fm-tool-btn ${active ? 'is-active' : ''}`;
  btn.setAttribute('data-focusable', 'true');
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function photoIconSVG(): string {
  return `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5.5-5.5L5 20"/></svg>`;
}

function musicIconSVG(): string {
  return `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>`;
}

function folderIconSVG(): string {
  return `<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" opacity="0.9"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>`;
}

async function loadIndex(kind: 'image' | 'audio', force = false): Promise<{ index: LocalMediaIndex; server: MediaServerInfo }> {
  const serverPromise = cachedServer && !force ? Promise.resolve(cachedServer) : Backend.getMediaServerInfo();
  const cached = kind === 'image' ? cachedPhotos : cachedMusic;
  const indexPromise = cached && !force ? Promise.resolve(cached) : Backend.indexLocalMedia(kind);
  const [server, index] = await Promise.all([serverPromise, indexPromise]);
  cachedServer = server;
  if (kind === 'image') cachedPhotos = index;
  else cachedMusic = index;
  return { index, server };
}

function renderLoading(container: HTMLElement, title: string, subtitle: string): void {
  container.innerHTML = `
    <div class="home-stack view-transition-enter">
      <div class="row-header">
        <h2 class="row-title">${escapeHtml(title)}</h2>
        <span class="row-subtitle">${escapeHtml(subtitle)}</span>
      </div>
      <div class="fm-empty">
        <h3>Indexing local files…</h3>
        <p>Scanning your user folders, custom folders, and connected removable drives.</p>
      </div>
    </div>
  `;
}

function renderFolderGrid(
  folders: IndexedFolder[],
  activeFolder: string,
  server: MediaServerInfo | null,
  fallbackIcon: string,
  accentClass: string,
  itemNoun: string,
  onSelect: (folderPath: string) => void
): HTMLElement {
  const grid = document.createElement('div');
  grid.className = 'media-folder-grid';
  grid.setAttribute('data-focus-group', 'media-folders');
  grid.setAttribute('data-focus-axis', 'horizontal');

  for (const fld of folders) {
    const isActive = activeFolder === fld.path;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `media-folder-card ${isActive ? 'is-active' : ''}`;
    card.setAttribute('data-focusable', 'true');
    card.innerHTML = `
      <div class="fm-card-visual ${accentClass}">
        <span class="fm-card-fallback-icon">${fallbackIcon}</span>
        <span class="fm-card-badge">${fld.itemCount} ${escapeHtml(itemNoun)}${fld.itemCount === 1 ? '' : 's'}</span>
      </div>
      <div class="fm-card-name" title="${escapeHtml(fld.name)}">${escapeHtml(fld.name)}</div>
      <div class="fm-card-meta"><span>${escapeHtml(formatShortDate(fld.latestModTime))}</span><span>Folder</span></div>
    `;
    const visual = card.querySelector<HTMLElement>('.fm-card-visual');
    const coverSrc = buildThumbUrl(server, fld.coverPath || fld.path);
    if (visual && coverSrc) attachThumb(visual, coverSrc);
    card.addEventListener('click', () => onSelect(isActive ? '' : fld.path));
    grid.appendChild(card);
  }
  return grid;
}

export async function renderPhotosView(container: HTMLElement, opts: MediaViewOptions = {}): Promise<void> {
  const draw = async (force = false) => {
    if (!cachedPhotos || force) {
      renderLoading(container, 'Photos & Albums', 'Indexing local photo folders…');
    }
    const { index, server } = await loadIndex('image', force);
    if (activePhotoFolder && !index.folders.some((f) => f.path === activePhotoFolder)) {
      activePhotoFolder = '';
    }
    const filtered = activePhotoFolder
      ? index.items.filter((i) => i.folderPath === activePhotoFolder)
      : index.items;
    const currentFolderObj = index.folders.find((f) => f.path === activePhotoFolder);
    const slideshowSec = opts.slideshowSeconds ?? 6;

    const wrap = document.createElement('div');
    wrap.className = 'home-stack view-transition-enter media-library-shell';

    // Header & Toolbar
    const header = document.createElement('div');
    header.className = 'media-lib-header';
    header.innerHTML = `
      <div>
        <h2 class="row-title">Photos &amp; Albums</h2>
        <span class="row-subtitle">${index.totalCount} photo${index.totalCount === 1 ? '' : 's'} across ${index.folders.length} local folder${index.folders.length === 1 ? '' : 's'}</span>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'fm-actions';
    actions.setAttribute('data-focus-group', 'photos-toolbar');
    actions.setAttribute('data-focus-axis', 'horizontal');
    if (filtered.length > 0) {
      actions.appendChild(makePillBtn('Start Slideshow', true, () => {
        openImageViewer(filtered.map(toFileEntry), 0, slideshowSec, true);
      }));
    }
    if (activePhotoFolder) {
      actions.appendChild(makePillBtn('All Folders', false, () => {
        activePhotoFolder = '';
        void draw(false);
      }));
    }
    actions.appendChild(makePillBtn('Rescan', false, () => void draw(true)));
    header.appendChild(actions);
    wrap.appendChild(header);

    if (index.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fm-empty';
      empty.innerHTML = `
        <h3>No local photos found</h3>
        <p>Add photos to your Pictures, Downloads, or Desktop folder, or connect a USB drive or custom folder in Sources.</p>
      `;
      if (opts.onOpenSources) {
        const btnWrap = document.createElement('div');
        btnWrap.style.marginTop = '16px';
        btnWrap.appendChild(makePillBtn('Open Sources', true, opts.onOpenSources));
        empty.appendChild(btnWrap);
      }
      wrap.appendChild(empty);
      container.innerHTML = '';
      container.appendChild(wrap);
      nav.focusFirst(container);
      return;
    }

    // Folders Section
    if (index.folders.length > 0) {
      const fHead = document.createElement('div');
      fHead.className = 'row-header';
      fHead.innerHTML = `<h3 class="row-title" style="font-size:var(--fs-title)">Folders</h3><span class="row-subtitle">Select a folder to filter photos</span>`;
      wrap.appendChild(fHead);
      wrap.appendChild(renderFolderGrid(
        index.folders,
        activePhotoFolder,
        server,
        folderIconSVG(),
        'fm-cat-image',
        'photo',
        (folderPath) => {
          activePhotoFolder = folderPath;
          void draw(false);
        }
      ));
    }

    // Photos Grid
    const pHead = document.createElement('div');
    pHead.className = 'row-header';
    pHead.innerHTML = `
      <h3 class="row-title" style="font-size:var(--fs-title)">${escapeHtml(currentFolderObj ? currentFolderObj.name : 'All Photos')}</h3>
      <span class="row-subtitle">${filtered.length} item${filtered.length === 1 ? '' : 's'}</span>
    `;
    wrap.appendChild(pHead);

    const grid = document.createElement('div');
    grid.className = 'fm-grid';
    grid.setAttribute('data-focus-group', 'photos-grid');
    grid.setAttribute('data-focus-axis', 'horizontal');

    const entries = filtered.map(toFileEntry);
    filtered.forEach((item, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'fm-card';
      card.setAttribute('data-focusable', 'true');
      card.innerHTML = `
        <div class="fm-card-visual fm-cat-image">
          <span class="fm-card-fallback-icon">${photoIconSVG()}</span>
          <span class="fm-card-badge">${escapeHtml(item.ext.replace('.', '').toUpperCase() || 'IMG')}</span>
        </div>
        <div class="fm-card-name" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
        <div class="fm-card-meta"><span>${escapeHtml(item.folderName)}</span><span>${escapeHtml(formatFileSize(item.size))}</span></div>
      `;
      const visual = card.querySelector<HTMLElement>('.fm-card-visual');
      const src = buildThumbUrl(server, item.path);
      if (visual && src) attachThumb(visual, src);
      card.addEventListener('click', () => openImageViewer(entries, idx, slideshowSec, false));
      grid.appendChild(card);
    });
    wrap.appendChild(grid);

    container.innerHTML = '';
    container.appendChild(wrap);
    nav.focusFirst(container);
  };

  await draw(false);
}

async function launchMusicTrack(queue: IndexedMediaItem[], index: number): Promise<void> {
  const item = queue[index];
  if (!item) return;
  const url = await Backend.getMediaURL(item.path);
  openPlayer({
    kind: 'music',
    title: item.title,
    subtitle: `${item.folderName} • Track ${index + 1} of ${queue.length}`,
    meta: `${formatFileSize(item.size)} • ${item.ext.replace('.', '').toUpperCase()}`,
    src: url,
    filePath: item.path,
    accent: '#21C8A8',
    secondary: '#0E2428',
    scene: 'aurora',
    onPrev: queue.length > 1 ? () => void launchMusicTrack(queue, (index - 1 + queue.length) % queue.length) : undefined,
    onNext: queue.length > 1 ? () => void launchMusicTrack(queue, (index + 1) % queue.length) : undefined,
  });
}

export async function renderMusicView(container: HTMLElement, opts: MediaViewOptions = {}): Promise<void> {
  const draw = async (force = false) => {
    if (!cachedMusic || force) {
      renderLoading(container, 'Music Library', 'Indexing local audio folders…');
    }
    const { index, server } = await loadIndex('audio', force);
    if (activeMusicFolder && !index.folders.some((f) => f.path === activeMusicFolder)) {
      activeMusicFolder = '';
    }
    const filtered = activeMusicFolder
      ? index.items.filter((i) => i.folderPath === activeMusicFolder)
      : index.items;
    const currentFolderObj = index.folders.find((f) => f.path === activeMusicFolder);

    const wrap = document.createElement('div');
    wrap.className = 'home-stack view-transition-enter media-library-shell';

    // Header & Toolbar
    const header = document.createElement('div');
    header.className = 'media-lib-header';
    header.innerHTML = `
      <div>
        <h2 class="row-title">Music Library</h2>
        <span class="row-subtitle">${index.totalCount} track${index.totalCount === 1 ? '' : 's'} across ${index.folders.length} local folder${index.folders.length === 1 ? '' : 's'}</span>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'fm-actions';
    actions.setAttribute('data-focus-group', 'music-toolbar');
    actions.setAttribute('data-focus-axis', 'horizontal');
    if (filtered.length > 0) {
      actions.appendChild(makePillBtn('Play All', true, () => void launchMusicTrack(filtered, 0)));
    }
    if (activeMusicFolder) {
      actions.appendChild(makePillBtn('All Folders', false, () => {
        activeMusicFolder = '';
        void draw(false);
      }));
    }
    actions.appendChild(makePillBtn('Rescan', false, () => void draw(true)));
    header.appendChild(actions);
    wrap.appendChild(header);

    if (index.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fm-empty';
      empty.innerHTML = `
        <h3>No local music found</h3>
        <p>Add audio files (MP3, FLAC, M4A, WAV, OGG) to your Music or Downloads folder, or connect a USB drive or custom folder in Sources.</p>
      `;
      if (opts.onOpenSources) {
        const btnWrap = document.createElement('div');
        btnWrap.style.marginTop = '16px';
        btnWrap.appendChild(makePillBtn('Open Sources', true, opts.onOpenSources));
        empty.appendChild(btnWrap);
      }
      wrap.appendChild(empty);
      container.innerHTML = '';
      container.appendChild(wrap);
      nav.focusFirst(container);
      return;
    }

    // Folders / Albums Section
    if (index.folders.length > 0) {
      const fHead = document.createElement('div');
      fHead.className = 'row-header';
      fHead.innerHTML = `<h3 class="row-title" style="font-size:var(--fs-title)">Folders</h3><span class="row-subtitle">Select a folder to filter tracks</span>`;
      wrap.appendChild(fHead);
      wrap.appendChild(renderFolderGrid(
        index.folders,
        activeMusicFolder,
        server,
        musicIconSVG(),
        'fm-cat-audio',
        'track',
        (folderPath) => {
          activeMusicFolder = folderPath;
          void draw(false);
        }
      ));
    }

    // Tracks List
    const tHead = document.createElement('div');
    tHead.className = 'row-header';
    tHead.innerHTML = `
      <h3 class="row-title" style="font-size:var(--fs-title)">${escapeHtml(currentFolderObj ? currentFolderObj.name : 'All Tracks')}</h3>
      <span class="row-subtitle">${filtered.length} audio file${filtered.length === 1 ? '' : 's'}</span>
    `;
    wrap.appendChild(tHead);

    const list = document.createElement('div');
    list.className = 'fm-list';
    list.setAttribute('data-focus-group', 'music-tracks');
    list.setAttribute('data-focus-axis', 'vertical');

    filtered.forEach((item, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'fm-list-row';
      row.setAttribute('data-focusable', 'true');
      row.innerHTML = `
        <span class="fm-list-thumb fm-cat-audio">
          <span class="fm-card-fallback-icon">${musicIconSVG()}</span>
        </span>
        <span class="media-track-main">
          <span class="fm-list-name">${escapeHtml(item.title)}</span>
          <span class="media-track-sub">${escapeHtml(item.folderName)}</span>
        </span>
        <span class="fm-list-col hide-narrow">${escapeHtml(item.ext.replace('.', '').toUpperCase())}</span>
        <span class="fm-list-col hide-narrow">${escapeHtml(formatShortDate(item.modTime))}</span>
        <span class="fm-list-col">${escapeHtml(formatFileSize(item.size))}</span>
      `;
      const thumbBox = row.querySelector<HTMLElement>('.fm-list-thumb');
      const coverSrc = buildThumbUrl(server, item.coverPath || item.path);
      if (thumbBox && coverSrc) attachThumb(thumbBox, coverSrc);
      row.addEventListener('click', () => void launchMusicTrack(filtered, idx));
      list.appendChild(row);
    });
    wrap.appendChild(list);

    container.innerHTML = '';
    container.appendChild(wrap);
    nav.focusFirst(container);
  };

  await draw(false);
}

// HomeTV OS Remote-First Media Sources & File Manager (Partitions, User Folders, USB, Network)
import { Backend } from '../services/backend';
import { nav } from '../services/navigation';
import { showConfirmDialog, showErrorDialog } from '../components/dialog';
import { showToast } from '../components/toast';
import {
  formatFileSize,
  formatShortDate,
  openAddSourceDialog,
  openFileActionsSheet,
  openNewFolderDialog,
} from '../components/file_actions';
import { openPlayer } from '../components/player';
import { openImageViewer } from '../components/image_viewer';
import { openTextViewer } from '../components/text_viewer';
import type { ClipboardState, DirListing, FileEntry, HomeTVSettings, MediaServerInfo, MediaSource } from '../types';

interface SourcesUIState {
  sources: MediaSource[];
  activeSourceId: string;
  currentPath: string;
  listing: DirListing | null;
  mediaServer: MediaServerInfo | null;
  sortBy: 'name' | 'date' | 'size' | 'type';
  sortDir: 'asc' | 'desc';
  category: 'all' | 'folder' | 'video' | 'audio' | 'image' | 'text';
  viewMode: 'grid' | 'list';
  showHidden: boolean;
  selectMode: boolean;
  selectedPaths: Set<string>;
  clipboard: ClipboardState | null;
  focusMemory: Map<string, string>;
}

const ui: SourcesUIState = {
  sources: [],
  activeSourceId: '',
  currentPath: '',
  listing: null,
  mediaServer: null,
  sortBy: 'name',
  sortDir: 'asc',
  category: 'all',
  viewMode: 'grid',
  showHidden: false,
  selectMode: false,
  selectedPaths: new Set(),
  clipboard: null,
  focusMemory: new Map(),
};

let lastContainer: HTMLElement | null = null;
let lastOptions: SourcesViewOptions | null = null;

export interface SourcesViewOptions {
  settings: HomeTVSettings;
  onSaveResume?: (path: string, sec: number) => void;
  onLaunchKodi?: () => void;
}

export function canSourcesGoBack(): boolean {
  if (!ui.currentPath || !ui.listing) return false;
  const activeSrc = ui.sources.find((s) => s.id === ui.activeSourceId);
  if (!activeSrc) return false;
  return ui.currentPath !== activeSrc.path && Boolean(ui.listing.parentPath);
}

export function sourcesGoBack(): boolean {
  if (!canSourcesGoBack() || !ui.listing?.parentPath || !lastContainer || !lastOptions) return false;
  void loadDirectory(ui.listing.parentPath, lastContainer, lastOptions);
  return true;
}

export function cleanupSourcesContext(): void {
  nav.setContextHandlers({ onContextMenu: null, onSelectToggle: null });
}

export async function renderSourcesView(container: HTMLElement, opts: SourcesViewOptions): Promise<void> {
  lastContainer = container;
  lastOptions = opts;

  if (opts.settings.fileManager) {
    ui.sortBy = opts.settings.fileManager.defaultSort || ui.sortBy;
    ui.sortDir = opts.settings.fileManager.defaultSortDir || ui.sortDir;
    ui.viewMode = opts.settings.fileManager.defaultViewMode || ui.viewMode;
    ui.showHidden = opts.settings.fileManager.showHidden ?? ui.showHidden;
  }

  nav.setContextHandlers({
    onContextMenu: () => handleContextKey(),
    onSelectToggle: () => handleSelectToggleKey(),
  });

  const [sources, serverInfo] = await Promise.all([
    Backend.getMediaSources(),
    Backend.getMediaServerInfo(),
  ]);
  ui.sources = sources;
  ui.mediaServer = serverInfo;
  if (!ui.activeSourceId || !ui.sources.some((s) => s.id === ui.activeSourceId)) {
    const preferred = ui.sources.find((s) => s.group === 'user' && s.connected && s.path)
      || ui.sources.find((s) => s.connected && s.path);
    ui.activeSourceId = preferred?.id || '';
    ui.currentPath = preferred?.path || '';
  }

  renderShell(container, opts);
  if (ui.currentPath) {
    await loadDirectory(ui.currentPath, container, opts);
  }
}

async function loadDirectory(path: string, container: HTMLElement, opts: SourcesViewOptions): Promise<void> {
  try {
    const listing = await Backend.listDirectory(path, ui.showHidden, ui.sortBy, ui.sortDir, ui.category);
    ui.currentPath = listing.path;
    ui.listing = listing;
    ui.selectedPaths.clear();
    renderShell(container, opts);

    const remembered = ui.focusMemory.get(listing.path);
    const contentPane = container.querySelector<HTMLElement>('.fm-entries-wrap');
    if (contentPane) {
      if (remembered) {
        const target = Array.from(contentPane.querySelectorAll<HTMLElement>('[data-entry-path]'))
          .find((el) => el.getAttribute('data-entry-path') === remembered);
        if (target) {
          nav.focusElement(target);
          return;
        }
      }
      if (!nav.focusFirst(contentPane)) {
        const rail = container.querySelector<HTMLElement>('.fm-rail');
        if (rail) nav.focusFirst(rail);
      }
    }
  } catch (err) {
    showErrorDialog('Cannot Open Folder', err instanceof Error ? err.message : String(err));
  }
}

function renderShell(container: HTMLElement, opts: SourcesViewOptions): void {
  const activeSource = ui.sources.find((s) => s.id === ui.activeSourceId);
  const userSources = ui.sources.filter((s) => s.group === 'user');
  const storageSources = ui.sources.filter((s) => s.group === 'storage');
  const networkSources = ui.sources.filter((s) => s.group === 'network');
  const entries = ui.listing?.entries ?? [];

  const shell = document.createElement('div');
  shell.className = 'fm-shell view-transition-enter';

  // Top Breadcrumb & Toolbar
  const toolbar = document.createElement('div');
  toolbar.className = 'fm-toolbar';

  const crumbs = document.createElement('div');
  crumbs.className = 'fm-breadcrumbs';
  crumbs.setAttribute('data-focus-group', 'fm-crumbs');
  crumbs.setAttribute('data-focus-axis', 'horizontal');

  if (canSourcesGoBack()) {
    const upBtn = makeToolBtn('← Up', false, () => void loadDirectory(ui.listing!.parentPath, container, opts));
    crumbs.appendChild(upBtn);
  }

  const bcList = ui.listing?.breadcrumbs ?? [];
  bcList.slice(-4).forEach((bc, idx, arr) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `fm-crumb-btn ${idx === arr.length - 1 ? 'is-current' : ''}`;
    btn.setAttribute('data-focusable', 'true');
    btn.textContent = bc.name;
    btn.addEventListener('click', () => void loadDirectory(bc.path, container, opts));
    crumbs.appendChild(btn);
    if (idx < arr.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'fm-crumb-sep';
      sep.textContent = '/';
      crumbs.appendChild(sep);
    }
  });
  toolbar.appendChild(crumbs);

  const actions = document.createElement('div');
  actions.className = 'fm-actions';
  actions.setAttribute('data-focus-group', 'fm-actions');
  actions.setAttribute('data-focus-axis', 'horizontal');

  actions.appendChild(makeToolBtn(`Sort: ${ui.sortBy} ${ui.sortDir === 'asc' ? '↑' : '↓'}`, false, () => {
    const order: Array<'name' | 'date' | 'size' | 'type'> = ['name', 'date', 'size', 'type'];
    const nextIdx = (order.indexOf(ui.sortBy) + 1) % order.length;
    if (nextIdx === 0) ui.sortDir = ui.sortDir === 'asc' ? 'desc' : 'asc';
    ui.sortBy = order[nextIdx];
    void loadDirectory(ui.currentPath, container, opts);
  }));
  actions.appendChild(makeToolBtn(ui.viewMode === 'grid' ? 'Grid' : 'List', false, () => {
    ui.viewMode = ui.viewMode === 'grid' ? 'list' : 'grid';
    renderShell(container, opts);
  }));
  actions.appendChild(makeToolBtn(ui.showHidden ? 'Hidden: On' : 'Hidden', ui.showHidden, () => {
    ui.showHidden = !ui.showHidden;
    void loadDirectory(ui.currentPath, container, opts);
  }));
  actions.appendChild(makeToolBtn('+ Folder', false, () => {
    if (!ui.currentPath || ui.listing?.readOnly) {
      showToast('This location is read-only', { type: 'error' });
      return;
    }
    openNewFolderDialog(ui.currentPath, () => void loadDirectory(ui.currentPath, container, opts));
  }));
  actions.appendChild(makeToolBtn(ui.selectMode ? `Select (${ui.selectedPaths.size})` : 'Select', ui.selectMode, () => {
    ui.selectMode = !ui.selectMode;
    if (!ui.selectMode) ui.selectedPaths.clear();
    renderShell(container, opts);
  }));
  actions.appendChild(makeToolBtn('Refresh', false, () => void renderSourcesView(container, opts)));

  toolbar.appendChild(actions);
  shell.appendChild(toolbar);

  // Two-Pane Layout
  const layout = document.createElement('div');
  layout.className = 'fm-layout';

  // Left Sources Rail
  const rail = document.createElement('aside');
  rail.className = 'fm-rail';
  rail.setAttribute('data-focus-group', 'fm-sources-rail');
  rail.setAttribute('data-focus-axis', 'vertical');

  const appendGroup = (title: string, items: MediaSource[]) => {
    if (items.length === 0) return;
    const grp = document.createElement('div');
    grp.className = 'fm-rail-group';
    const heading = document.createElement('div');
    heading.className = 'fm-rail-heading';
    heading.textContent = title;
    grp.appendChild(heading);

    for (const s of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fm-source-btn ${s.id === ui.activeSourceId ? 'is-active' : ''}`;
      btn.setAttribute('data-focusable', 'true');
      const pct = s.totalBytes > 0 ? Math.min(100, Math.round((s.usedBytes / s.totalBytes) * 100)) : 0;
      const metaLeft = s.totalBytes > 0 ? `${formatFileSize(s.freeBytes)} free` : (s.connected ? s.kind.toUpperCase() : 'Offline');
      const metaRight = s.removable ? 'USB' : s.readOnly ? 'RO' : s.kind === 'user_folder' ? 'Folder' : '';
      btn.innerHTML = `
        <div class="fm-source-row">
          <span class="fm-source-name">
            <span class="fm-source-dot ${s.connected ? 'is-on' : ''}"></span>
            <span>${escapeHtml(s.name)}</span>
          </span>
        </div>
        ${s.totalBytes > 0 ? `<div class="fm-source-bar"><div class="fm-source-bar-fill" style="width:${pct}%"></div></div>` : ''}
        <div class="fm-source-meta"><span>${escapeHtml(metaLeft)}</span><span>${escapeHtml(metaRight)}</span></div>
      `;
      btn.addEventListener('click', () => {
        if (s.group === 'network' && !s.path.startsWith('/')) {
          showConfirmDialog({
            title: s.name,
            message: `Saved ${s.kind.toUpperCase()} source:\n${s.path}\n\nMount this share locally on Linux to browse files directly, or remove this saved entry.`,
            confirmLabel: 'Remove Entry',
            onConfirm: async () => {
              await Backend.removeCustomSource(s.id);
              showToast(`Removed ${s.name}`);
              await renderSourcesView(container, opts);
            },
          });
          return;
        }
        ui.activeSourceId = s.id;
        ui.currentPath = s.path;
        ui.category = 'all';
        void loadDirectory(s.path, container, opts);
      });
      grp.appendChild(btn);
    }
    rail.appendChild(grp);
  };

  appendGroup('User Folders', userSources);
  appendGroup('Storage & Drives', storageSources);
  appendGroup('Network & Servers', networkSources);

  if (activeSource?.removable) {
    const ejectBtn = makeToolBtn('Eject USB Safely', false, () => {
      showConfirmDialog({
        title: `Eject ${activeSource.name}?`,
        message: 'Make sure no media is playing from this drive before unmounting.',
        confirmLabel: 'Eject',
        onConfirm: async () => {
          try {
            await Backend.unmountSource(activeSource.id, true);
            showToast(`Ejected ${activeSource.name}`, { type: 'success' });
            ui.activeSourceId = '';
            await renderSourcesView(container, opts);
          } catch (err) {
            showErrorDialog('Eject Failed', err instanceof Error ? err.message : String(err));
          }
        },
      });
    });
    ejectBtn.classList.add('fm-add-source-btn');
    rail.appendChild(ejectBtn);
  }

  const addBtn = makeToolBtn('+ Add Source', false, () => {
    openAddSourceDialog(() => {
      void renderSourcesView(container, opts);
    });
  });
  addBtn.classList.add('fm-add-source-btn');
  rail.appendChild(addBtn);
  layout.appendChild(rail);

  // Right Content Pane
  const pane = document.createElement('section');
  pane.className = 'fm-content-pane';

  // Category Filter Pills
  const filterRow = document.createElement('div');
  filterRow.className = 'fm-filter-row';
  const pills = document.createElement('div');
  pills.className = 'fm-filter-pills';
  pills.setAttribute('data-focus-group', 'fm-filters');
  pills.setAttribute('data-focus-axis', 'horizontal');

  const categories: Array<{ id: SourcesUIState['category']; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'folder', label: 'Folders' },
    { id: 'video', label: 'Video' },
    { id: 'audio', label: 'Audio' },
    { id: 'image', label: 'Images' },
    { id: 'text', label: 'Text' },
  ];
  for (const c of categories) {
    pills.appendChild(makeToolBtn(c.label, ui.category === c.id, () => {
      ui.category = c.id;
      void loadDirectory(ui.currentPath, container, opts);
    }));
  }
  const count = document.createElement('span');
  count.className = 'fm-count-label';
  count.textContent = `${entries.length} item${entries.length === 1 ? '' : 's'}`;
  filterRow.appendChild(pills);
  filterRow.appendChild(count);
  pane.appendChild(filterRow);

  // Clipboard Bar
  if (ui.clipboard && ui.clipboard.items.length > 0) {
    const clip = document.createElement('div');
    clip.className = 'fm-clipboard-bar';
    clip.setAttribute('data-focus-group', 'fm-clipboard');
    clip.setAttribute('data-focus-axis', 'horizontal');
    clip.innerHTML = `<span class="fm-clipboard-text">${ui.clipboard.mode === 'copy' ? 'Copy' : 'Move'} clipboard: ${ui.clipboard.items.length} item(s)</span>`;
    const clipActions = document.createElement('div');
    clipActions.className = 'fm-clipboard-actions';
    clipActions.appendChild(makeToolBtn('Paste Here', true, async () => {
      if (!ui.clipboard || !ui.currentPath) return;
      const paths = ui.clipboard.items.map((i) => i.path);
      const res = ui.clipboard.mode === 'copy'
        ? await Backend.copyEntries(paths, ui.currentPath, 'rename')
        : await Backend.moveEntries(paths, ui.currentPath, 'rename');
      if (res.errors?.length) {
        showErrorDialog('Paste Completed with Errors', res.errors.join('\n'));
      } else {
        showToast(`${ui.clipboard.mode === 'copy' ? 'Copied' : 'Moved'} ${res.affected} item(s)`, { type: 'success' });
      }
      if (ui.clipboard.mode === 'move') ui.clipboard = null;
      void loadDirectory(ui.currentPath, container, opts);
    }));
    clipActions.appendChild(makeToolBtn('Clear', false, () => {
      ui.clipboard = null;
      renderShell(container, opts);
    }));
    clip.appendChild(clipActions);
    pane.appendChild(clip);
  }

  // Entries Wrap
  const entriesWrap = document.createElement('div');
  entriesWrap.className = 'fm-entries-wrap';
  entriesWrap.setAttribute('data-focus-group', 'fm-entries');
  entriesWrap.setAttribute('data-focus-axis', ui.viewMode === 'list' ? 'vertical' : 'horizontal');

  if (entries.length === 0) {
    entriesWrap.innerHTML = `
      <div class="fm-empty">
        <h3>Folder is empty</h3>
        <p>Press <strong>+ Folder</strong> to create a folder or switch sources on the left.</p>
      </div>
    `;
  } else {
    entriesWrap.classList.add(ui.viewMode === 'grid' ? 'fm-grid' : 'fm-list');
    for (const entry of entries) {
      entriesWrap.appendChild(createEntryElement(entry, entries, container, opts));
    }
  }
  pane.appendChild(entriesWrap);
  layout.appendChild(pane);
  shell.appendChild(layout);

  // Remote Hint Footer
  const hint = document.createElement('div');
  hint.className = 'fm-hint-bar';
  hint.innerHTML = `
    <span><strong>OK</strong> Open / Play</span>
    <span><strong>Menu (M)</strong> File Actions</span>
    <span><strong>Space</strong> Select</span>
    <span><strong>Back</strong> Up / Home</span>
  `;
  shell.appendChild(hint);

  container.innerHTML = '';
  container.appendChild(shell);
}

function createEntryElement(
  entry: FileEntry,
  allEntries: FileEntry[],
  container: HTMLElement,
  opts: SourcesViewOptions
): HTMLButtonElement {
  const isSelected = ui.selectedPaths.has(entry.path);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('data-focusable', 'true');
  btn.setAttribute('data-entry-path', entry.path);
  btn.className = `${ui.viewMode === 'grid' ? 'fm-card' : 'fm-list-row'} ${isSelected ? 'is-selected' : ''}`;

  const iconSvg = categoryIconSVG(entry.category);
  const sizeText = entry.isDir ? 'Folder' : formatFileSize(entry.size);
  const badgeText = entry.isDir ? 'DIR' : (entry.ext.replace('.', '').toUpperCase() || entry.category.toUpperCase());
  const thumbUrl = buildThumbUrl(entry);

  if (ui.viewMode === 'grid') {
    btn.innerHTML = `
      <div class="fm-card-visual fm-cat-${escapeHtml(entry.category)}">
        <span class="fm-card-fallback-icon">${iconSvg}</span>
        ${ui.selectMode ? `<span class="fm-select-check">${isSelected ? '✓' : ''}</span>` : ''}
        <span class="fm-card-badge">${escapeHtml(badgeText)}</span>
      </div>
      <div class="fm-card-name" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</div>
      <div class="fm-card-meta"><span>${escapeHtml(sizeText)}</span><span>${escapeHtml(formatShortDate(entry.modTime))}</span></div>
    `;
    if (thumbUrl) {
      const visual = btn.querySelector<HTMLElement>('.fm-card-visual');
      if (visual) attachThumbImage(visual, thumbUrl, 'fm-thumb-img');
    }
  } else {
    btn.innerHTML = `
      <span class="fm-list-thumb fm-cat-${escapeHtml(entry.category)}">
        <span class="fm-card-fallback-icon">${iconSvg}</span>
      </span>
      <span class="fm-list-name">${ui.selectMode ? (isSelected ? '☑ ' : '☐ ') : ''}${escapeHtml(entry.name)}</span>
      <span class="fm-list-col hide-narrow">${escapeHtml(badgeText)}</span>
      <span class="fm-list-col hide-narrow">${escapeHtml(formatShortDate(entry.modTime))}</span>
      <span class="fm-list-col">${escapeHtml(sizeText)}</span>
    `;
    if (thumbUrl) {
      const thumbBox = btn.querySelector<HTMLElement>('.fm-list-thumb');
      if (thumbBox) attachThumbImage(thumbBox, thumbUrl, 'fm-thumb-img');
    }
  }

  btn.addEventListener('focus', () => {
    if (ui.currentPath) ui.focusMemory.set(ui.currentPath, entry.path);
  });

  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openActionsFor(entry, allEntries, container, opts);
  });

  btn.addEventListener('click', () => {
    if (ui.selectMode) {
      toggleSelection(entry.path);
      renderShell(container, opts);
      return;
    }
    void openEntry(entry, allEntries, container, opts);
  });

  return btn;
}

function toggleSelection(path: string): void {
  if (ui.selectedPaths.has(path)) ui.selectedPaths.delete(path);
  else ui.selectedPaths.add(path);
}

function getFocusedEntry(): FileEntry | null {
  const el = nav.getCurrentElement();
  const path = el?.getAttribute('data-entry-path');
  if (!path || !ui.listing) return null;
  return ui.listing.entries.find((e) => e.path === path) || null;
}

function handleContextKey(): void {
  if (!lastContainer || !lastOptions || !ui.listing) return;
  const entry = getFocusedEntry();
  if (!entry) return;
  openActionsFor(entry, ui.listing.entries, lastContainer, lastOptions);
}

function handleSelectToggleKey(): void {
  if (!lastContainer || !lastOptions || !ui.listing) return;
  const entry = getFocusedEntry();
  if (!entry) return;
  ui.selectMode = true;
  toggleSelection(entry.path);
  renderShell(lastContainer, lastOptions);
}

function openActionsFor(entry: FileEntry, allEntries: FileEntry[], container: HTMLElement, opts: SourcesViewOptions): void {
  const selectedItems = allEntries.filter((e) => ui.selectedPaths.has(e.path));
  openFileActionsSheet(entry, selectedItems, {
    onOpen: (target) => void openEntry(target, allEntries, container, opts),
    onSlideshow: (target) => {
      const imgs = allEntries.filter((e) => e.category === 'image');
      const idx = Math.max(0, imgs.findIndex((e) => e.path === target.path));
      openImageViewer(imgs, idx, opts.settings.fileManager?.slideshowSeconds ?? 6, true);
    },
    onCopy: (items) => {
      ui.clipboard = { mode: 'copy', items };
      ui.selectMode = false;
      ui.selectedPaths.clear();
      renderShell(container, opts);
    },
    onMove: (items) => {
      ui.clipboard = { mode: 'move', items };
      ui.selectMode = false;
      ui.selectedPaths.clear();
      renderShell(container, opts);
    },
    onChanged: () => void loadDirectory(ui.currentPath, container, opts),
    onOpenInKodi: opts.onLaunchKodi,
  });
}

async function openEntry(entry: FileEntry, allEntries: FileEntry[], container: HTMLElement, opts: SourcesViewOptions): Promise<void> {
  if (entry.isDir) {
    ui.category = 'all';
    await loadDirectory(entry.path, container, opts);
    return;
  }

  if (entry.category === 'video') {
    const videos = allEntries.filter((e) => e.category === 'video');
    const idx = Math.max(0, videos.findIndex((e) => e.path === entry.path));
    await launchVideoAt(videos, idx, opts);
    return;
  }

  if (entry.category === 'audio') {
    const tracks = allEntries.filter((e) => e.category === 'audio');
    const idx = Math.max(0, tracks.findIndex((e) => e.path === entry.path));
    await launchAudioAt(tracks, idx);
    return;
  }

  if (entry.category === 'image') {
    const imgs = allEntries.filter((e) => e.category === 'image');
    const idx = Math.max(0, imgs.findIndex((e) => e.path === entry.path));
    openImageViewer(imgs, idx, opts.settings.fileManager?.slideshowSeconds ?? 6, false);
    return;
  }

  if (entry.category === 'text' || entry.category === 'subtitle') {
    await openTextViewer(entry);
    return;
  }

  openActionsFor(entry, allEntries, container, opts);
}

async function launchVideoAt(queue: FileEntry[], index: number, opts: SourcesViewOptions): Promise<void> {
  const item = queue[index];
  if (!item) return;
  const [url, subs] = await Promise.all([
    Backend.getMediaURL(item.path),
    Backend.findSidecarSubtitles(item.path),
  ]);
  const resume = opts.settings.resumePositions?.[item.path] ?? 0;

  openPlayer({
    kind: 'video',
    title: item.name,
    subtitle: `${formatFileSize(item.size)} • ${item.ext.toUpperCase().replace('.', '')}`,
    src: url,
    filePath: item.path,
    subtitlesList: subs,
    initialSec: resume > 10 ? resume : 0,
    onProgress: (sec) => opts.onSaveResume?.(item.path, sec),
    onPrev: queue.length > 1 ? () => void launchVideoAt(queue, (index - 1 + queue.length) % queue.length, opts) : undefined,
    onNext: queue.length > 1 ? () => void launchVideoAt(queue, (index + 1) % queue.length, opts) : undefined,
    onOpenExternal: opts.onLaunchKodi,
  });
}

async function launchAudioAt(queue: FileEntry[], index: number): Promise<void> {
  const item = queue[index];
  if (!item) return;
  const url = await Backend.getMediaURL(item.path);

  openPlayer({
    kind: 'music',
    title: item.name,
    subtitle: `${formatFileSize(item.size)} • Track ${index + 1} of ${queue.length}`,
    meta: item.ext.toUpperCase().replace('.', ''),
    src: url,
    filePath: item.path,
    accent: '#21C8A8',
    secondary: '#0E2428',
    scene: 'aurora',
    onPrev: queue.length > 1 ? () => void launchAudioAt(queue, (index - 1 + queue.length) % queue.length) : undefined,
    onNext: queue.length > 1 ? () => void launchAudioAt(queue, (index + 1) % queue.length) : undefined,
  });
}

function buildThumbUrl(entry: FileEntry): string {
  const srv = ui.mediaServer;
  if (!srv || !srv.baseUrl || !srv.token) return '';
  if (!entry.isDir && entry.category !== 'image' && entry.category !== 'video' && entry.category !== 'audio') {
    return '';
  }
  const params = new URLSearchParams({ token: srv.token, path: entry.path });
  return `${srv.baseUrl}/thumb?${params.toString()}`;
}

function attachThumbImage(container: HTMLElement, src: string, className: string): void {
  const img = document.createElement('img');
  img.className = className;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = '';
  img.addEventListener('load', () => {
    container.classList.add('has-thumb');
  });
  img.addEventListener('error', () => {
    img.remove();
  });
  img.src = src;
  container.prepend(img);
}

function makeToolBtn(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `fm-tool-btn ${active ? 'is-active' : ''}`;
  btn.setAttribute('data-focusable', 'true');
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function categoryIconSVG(cat: string): string {
  switch (cat) {
    case 'folder':
      return `<svg viewBox="0 0 24 24" width="38" height="38" fill="currentColor" opacity="0.9"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>`;
    case 'video':
      return `<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="4" width="20" height="16" rx="2.5"/><polygon points="10,8.5 16,12 10,15.5" fill="currentColor" stroke="none"/></svg>`;
    case 'audio':
      return `<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>`;
    case 'image':
      return `<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5.5-5.5L5 20"/></svg>`;
    case 'subtitle':
    case 'text':
      return `<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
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

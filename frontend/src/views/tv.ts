// HomeTV OS Remote-First Live TV / IPTV Player & Guide (iptv-org + XMLTV EPG)
import { Backend } from '../services/backend';
import { nav } from '../services/navigation';
import { closeDialog, openDialog, showErrorDialog } from '../components/dialog';
import { openPlayer } from '../components/player';
import { createOnScreenKeyboard } from '../components/keyboard';
import { showToast } from '../components/toast';
import type { IPTVChannel, IPTVGroup, IPTVStatus } from '../types';

interface TVUIState {
  status: IPTVStatus | null;
  groups: IPTVGroup[];
  channels: IPTVChannel[];
  activeGroup: string;
  query: string;
  totalCount: number;
  hasMore: boolean;
  selectedChannel: IPTVChannel | null;
  loading: boolean;
}

const tvState: TVUIState = {
  status: null,
  groups: [],
  channels: [],
  activeGroup: 'All',
  query: '',
  totalCount: 0,
  hasMore: false,
  selectedChannel: null,
  loading: false,
};

const PAGE_SIZE = 48;

export interface TVViewOptions {
  onLaunchKodi?: () => void;
}

export async function renderTVView(container: HTMLElement, opts: TVViewOptions): Promise<void> {
  renderLoading(container, 'Loading IPTV channel guide...');

  try {
    let status = await Backend.getIPTVStatus();
    if (!status.loaded) {
      status = await Backend.refreshIPTV(false);
    }
    tvState.status = status;
    tvState.groups = await Backend.getIPTVGroups();
    await loadChannels(false);
    renderShell(container, opts);
    nav.focusFirst(container);
  } catch (err) {
    renderError(container, opts, err instanceof Error ? err.message : String(err));
  }
}

async function loadChannels(append: boolean): Promise<void> {
  const offset = append ? tvState.channels.length : 0;
  const page = await Backend.queryIPTVChannels(tvState.activeGroup, tvState.query, offset, PAGE_SIZE);
  tvState.channels = append ? [...tvState.channels, ...page.channels] : page.channels;
  tvState.totalCount = page.totalCount;
  tvState.hasMore = page.hasMore;
  if (!tvState.selectedChannel || !tvState.channels.some((c) => c.id === tvState.selectedChannel?.id)) {
    tvState.selectedChannel = tvState.channels[0] ?? null;
  }
}

function renderLoading(container: HTMLElement, message: string): void {
  container.innerHTML = `
    <div class="fm-empty view-transition-enter" style="margin-top:40px;">
      <h3>Live TV</h3>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

function renderError(container: HTMLElement, opts: TVViewOptions, message: string): void {
  container.innerHTML = `
    <div class="fm-empty view-transition-enter" style="margin-top:40px;">
      <h3>Could not load IPTV playlist</h3>
      <p style="margin-bottom:18px;">${escapeHtml(message)}</p>
      <button type="button" class="btn-primary" id="tv-retry-btn" data-focusable="true">Retry</button>
    </div>
  `;
  container.querySelector('#tv-retry-btn')?.addEventListener('click', () => {
    void renderTVView(container, opts);
  });
}

function renderShell(container: HTMLElement, opts: TVViewOptions): void {
  const shell = document.createElement('div');
  shell.className = 'tv-shell view-transition-enter';

  // 1. Featured Live Channel Hero
  const hero = buildHero(tvState.selectedChannel, container, opts);
  shell.appendChild(hero);

  // 2. Two-Pane Layout
  const layout = document.createElement('div');
  layout.className = 'tv-layout';

  // Left Categories Rail
  const rail = document.createElement('aside');
  rail.className = 'tv-groups-rail';
  rail.setAttribute('data-focus-group', 'tv-groups');
  rail.setAttribute('data-focus-axis', 'vertical');

  for (const g of tvState.groups.slice(0, 60)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tv-group-btn ${tvState.activeGroup === g.name ? 'is-active' : ''}`;
    btn.setAttribute('data-focusable', 'true');
    btn.innerHTML = `<span>${escapeHtml(g.name)}</span><span class="tv-group-count">${g.count}</span>`;
    btn.addEventListener('click', async () => {
      tvState.activeGroup = g.name;
      await loadChannels(false);
      renderShell(container, opts);
    });
    rail.appendChild(btn);
  }
  layout.appendChild(rail);

  // Right Channels Area
  const content = document.createElement('section');
  content.className = 'tv-content';

  const toolbar = document.createElement('div');
  toolbar.className = 'tv-toolbar';
  toolbar.setAttribute('data-focus-group', 'tv-toolbar');
  toolbar.setAttribute('data-focus-axis', 'horizontal');

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'tv-search-input';
  search.placeholder = `Search ${tvState.status?.totalChannels ?? 0} live channels...`;
  search.value = tvState.query;
  search.setAttribute('data-focusable', 'true');

  const kbdToggle = document.createElement('button');
  kbdToggle.type = 'button';
  kbdToggle.className = 'fm-tool-btn';
  kbdToggle.setAttribute('data-focusable', 'true');
  kbdToggle.textContent = '⌨ Keyboard';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'fm-tool-btn';
  clearBtn.setAttribute('data-focusable', 'true');
  clearBtn.textContent = 'Clear';
  clearBtn.style.display = tvState.query.length > 0 ? 'inline-flex' : 'none';

  const kbdSlot = document.createElement('div');
  kbdSlot.className = 'library-kbd-slot';
  kbdSlot.style.display = 'none';
  let kbdOpen = false;
  const setKbdOpen = (open: boolean) => {
    kbdOpen = open;
    kbdSlot.style.display = open ? 'block' : 'none';
    kbdToggle.classList.toggle('active', open);
  };

  let searchTimer: number | null = null;
  const scheduleTVSearch = (raw: string, immediate: boolean) => {
    tvState.query = raw;
    clearBtn.style.display = raw.length > 0 ? 'inline-flex' : 'none';
    if (searchTimer !== null) window.clearTimeout(searchTimer);
    if (immediate) {
      void loadChannels(false).then(() => renderChannelGrid(gridWrap, container, opts));
    } else {
      searchTimer = window.setTimeout(async () => {
        await loadChannels(false);
        renderChannelGrid(gridWrap, container, opts);
      }, 220);
    }
  };

  kbdSlot.appendChild(createOnScreenKeyboard({
    groupId: 'tv-search-kbd',
    input: search,
    onChange: (val) => scheduleTVSearch(val, false),
    onSubmit: (val) => scheduleTVSearch(val, true),
    submitLabel: 'Search',
  }));

  search.addEventListener('focus', () => setKbdOpen(true));
  search.addEventListener('input', () => scheduleTVSearch(search.value, false));
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scheduleTVSearch(search.value, true);
  });
  kbdToggle.addEventListener('click', () => setKbdOpen(!kbdOpen));
  clearBtn.addEventListener('click', () => {
    search.value = '';
    scheduleTVSearch('', true);
  });

  toolbar.appendChild(search);
  toolbar.appendChild(kbdToggle);
  toolbar.appendChild(clearBtn);

  const actions = document.createElement('div');
  actions.className = 'tv-toolbar-actions';

  const guideBtn = document.createElement('button');
  guideBtn.type = 'button';
  guideBtn.className = 'fm-tool-btn';
  guideBtn.setAttribute('data-focusable', 'true');
  guideBtn.textContent = tvState.status?.epgChannels ? `EPG (${tvState.status.epgChannels})` : 'Sources / EPG';
  guideBtn.addEventListener('click', () => openIPTVSettingsDialog(container, opts));
  actions.appendChild(guideBtn);

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'fm-tool-btn';
  refreshBtn.setAttribute('data-focusable', 'true');
  refreshBtn.textContent = 'Refresh';
  refreshBtn.addEventListener('click', async () => {
    showToast('Refreshing IPTV playlist & guide...');
    try {
      tvState.status = await Backend.refreshIPTV(true);
      tvState.groups = await Backend.getIPTVGroups();
      await loadChannels(false);
      renderShell(container, opts);
      showToast(`Loaded ${tvState.status.totalChannels} channels`, { type: 'success' });
    } catch (err) {
      showErrorDialog('Refresh Failed', err instanceof Error ? err.message : String(err));
    }
  });
  actions.appendChild(refreshBtn);

  toolbar.appendChild(actions);
  content.appendChild(toolbar);
  content.appendChild(kbdSlot);

  const gridWrap = document.createElement('div');
  gridWrap.style.display = 'flex';
  gridWrap.style.flexDirection = 'column';
  gridWrap.style.gap = '14px';
  renderChannelGrid(gridWrap, container, opts);
  content.appendChild(gridWrap);

  layout.appendChild(content);
  shell.appendChild(layout);

  container.innerHTML = '';
  container.appendChild(shell);
}

function buildHero(ch: IPTVChannel | null, container: HTMLElement, opts: TVViewOptions): HTMLElement {
  const hero = document.createElement('div');
  hero.className = 'tv-hero';

  if (!ch) {
    hero.innerHTML = `
      <div class="tv-hero-info">
        <div class="tv-hero-badges"><span class="tv-live-pill"><span class="tv-live-dot"></span>LIVE TV</span></div>
        <h2 class="tv-hero-title">No channels match</h2>
        <p class="tv-hero-epg">Try another category or clear your search filter.</p>
      </div>
    `;
    return hero;
  }

  const pct = progProgress(ch.now?.startMs, ch.now?.stopMs);
  const epgLine = ch.now
    ? `Now: ${ch.now.title} (${formatClock(ch.now.startMs)} – ${formatClock(ch.now.stopMs)})${ch.next ? ` • Next: ${ch.next.title}` : ''}`
    : `${ch.group}${ch.country ? ` • ${ch.country}` : ''}${ch.network ? ` • ${ch.network}` : ''} • Configure XMLTV EPG for live programme timings`;

  const initials = channelInitials(ch.name);
  hero.innerHTML = `
    <div class="tv-hero-left">
      <div class="tv-hero-logo-box">
        ${ch.logo ? `<img src="${escapeHtml(ch.logo)}" alt="" onerror="this.remove();" />` : escapeHtml(initials)}
      </div>
      <div class="tv-hero-info">
        <div class="tv-hero-badges">
          <span class="tv-live-pill"><span class="tv-live-dot"></span>LIVE</span>
          <span class="hero-pill-meta">${escapeHtml(ch.group)}</span>
          ${ch.country ? `<span class="hero-pill-meta">${escapeHtml(ch.country)}</span>` : ''}
        </div>
        <h2 class="tv-hero-title">${escapeHtml(ch.name)}</h2>
        <p class="tv-hero-epg">${escapeHtml(epgLine)}</p>
        ${ch.now ? `<div class="tv-hero-progress"><div class="tv-hero-progress-fill" style="width:${pct}%"></div></div>` : ''}
      </div>
    </div>
    <div class="tv-hero-actions" data-focus-group="tv-hero-actions" data-focus-axis="horizontal">
      <button type="button" class="btn-primary" id="tv-watch-btn" data-focusable="true">▶ Watch Live</button>
      <button type="button" class="btn-secondary glass-pill" id="tv-fav-btn" data-focusable="true">${ch.favorite ? '★ Favorited' : '☆ Favorite'}</button>
    </div>
  `;

  hero.querySelector('#tv-watch-btn')?.addEventListener('click', () => {
    const idx = Math.max(0, tvState.channels.findIndex((c) => c.id === ch.id));
    playChannelAt(idx, opts);
  });

  hero.querySelector('#tv-fav-btn')?.addEventListener('click', async () => {
    const isFav = await Backend.toggleIPTVFavorite(ch.id);
    ch.favorite = isFav;
    tvState.groups = await Backend.getIPTVGroups();
    showToast(isFav ? `Added ${ch.name} to Favorites` : `Removed ${ch.name} from Favorites`);
    renderShell(container, opts);
  });

  return hero;
}

function renderChannelGrid(wrap: HTMLElement, container: HTMLElement, opts: TVViewOptions): void {
  wrap.innerHTML = '';

  if (tvState.channels.length === 0) {
    wrap.innerHTML = `<div class="fm-empty"><h3>No channels found</h3><p>Try a different category or search query.</p></div>`;
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'tv-grid';
  grid.setAttribute('data-focus-group', 'tv-grid');
  grid.setAttribute('data-focus-axis', 'horizontal');

  tvState.channels.forEach((ch, idx) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `tv-card ${tvState.selectedChannel?.id === ch.id ? 'is-selected' : ''}`;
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
            ${ch.favorite ? '<span class="tv-fav-star">★</span>' : ''}
          </div>
        </div>
      </div>
      <div class="tv-card-epg">${escapeHtml(epgText)}</div>
      ${ch.now ? `<div class="tv-card-progress"><div class="tv-card-progress-fill" style="width:${pct}%"></div></div>` : ''}
    `;

    card.addEventListener('focus', () => {
      tvState.selectedChannel = ch;
    });
    card.addEventListener('click', () => {
      tvState.selectedChannel = ch;
      playChannelAt(idx, opts);
    });
    grid.appendChild(card);
  });

  wrap.appendChild(grid);

  if (tvState.hasMore) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn-secondary glass-pill tv-load-more';
    moreBtn.setAttribute('data-focusable', 'true');
    moreBtn.textContent = `Load More (${tvState.channels.length} / ${tvState.totalCount})`;
    moreBtn.addEventListener('click', async () => {
      await loadChannels(true);
      renderChannelGrid(wrap, container, opts);
    });
    wrap.appendChild(moreBtn);
  }
}

function playChannelAt(index: number, opts: TVViewOptions): void {
  const ch = tvState.channels[index];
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
    onPrev: tvState.channels.length > 1 ? () => playChannelAt((index - 1 + tvState.channels.length) % tvState.channels.length, opts) : undefined,
    onNext: tvState.channels.length > 1 ? () => playChannelAt((index + 1) % tvState.channels.length, opts) : undefined,
    onOpenExternal: opts.onLaunchKodi,
  });
}

function openIPTVSettingsDialog(container: HTMLElement, opts: TVViewOptions): void {
  const defaultEPG = 'https://iptv-epg.org/files/epg-in.xml.gz';
  const presets = [
    { label: 'India (iptv-epg)', url: 'https://iptv-epg.org/files/epg-in.xml.gz' },
    { label: 'USA (iptv-epg)', url: 'https://iptv-epg.org/files/epg-us.xml.gz' },
    { label: 'UK (iptv-epg)', url: 'https://iptv-epg.org/files/epg-uk.xml.gz' },
    { label: 'Canada (iptv-epg)', url: 'https://iptv-epg.org/files/epg-ca.xml.gz' },
    { label: 'USA (EPGShare01)', url: 'https://epgshare01.online/epgshare01/epg_ripper_US1.xml.gz' },
  ];

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="fm-dialog-field">
      <label for="iptv-m3u-in">M3U Playlist URL</label>
      <input id="iptv-m3u-in" class="fm-dialog-input" type="url" data-focusable="true" value="${escapeHtml(tvState.status?.playlistUrl || 'https://iptv-org.github.io/iptv/index.m3u')}" />
    </div>
    <div class="fm-dialog-field">
      <label for="iptv-epg-in">XMLTV EPG Guide URL (.xml or .xml.gz)</label>
      <input id="iptv-epg-in" class="fm-dialog-input" type="url" data-focusable="true" placeholder="${defaultEPG}" value="${escapeHtml(tvState.status?.epgUrl || defaultEPG)}" />
    </div>
    <div class="fm-dialog-field">
      <label>Quick Regional EPG Presets</label>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;" data-focus-group="epg-presets" data-focus-axis="horizontal">
        ${presets.map((p, i) => `<button type="button" class="fm-tool-btn" data-epg-preset="${i}" data-focusable="true">${escapeHtml(p.label)}</button>`).join('')}
      </div>
    </div>
  `;
  const m3uIn = wrap.querySelector<HTMLInputElement>('#iptv-m3u-in')!;
  const epgIn = wrap.querySelector<HTMLInputElement>('#iptv-epg-in')!;

  wrap.querySelectorAll<HTMLButtonElement>('[data-epg-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-epg-preset'));
      if (presets[idx]) {
        epgIn.value = presets[idx].url;
        showToast(`Selected ${presets[idx].label}`);
      }
    });
  });

  openDialog({
    title: 'IPTV Playlist & EPG Guide',
    subtitle: `${tvState.status?.totalChannels ?? 0} channels cached • ${tvState.status?.epgChannels ?? 0} with EPG`,
    bodyEl: wrap,
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Save & Refresh',
        primary: true,
        closeOnClick: false,
        onClick: async () => {
          try {
            await Backend.saveIPTVSettings(m3uIn.value.trim(), epgIn.value.trim());
            closeDialog();
            showToast('Refreshing playlist & EPG...');
            tvState.status = await Backend.refreshIPTV(true);
            tvState.groups = await Backend.getIPTVGroups();
            await loadChannels(false);
            renderShell(container, opts);
            showToast(`Loaded ${tvState.status.totalChannels} channels`, { type: 'success' });
          } catch (err) {
            showErrorDialog('Invalid IPTV Settings', err instanceof Error ? err.message : String(err));
          }
        },
      },
    ],
  });
}

function progProgress(startMs?: number, stopMs?: number): number {
  if (!startMs || !stopMs || stopMs <= startMs) return 0;
  const now = Date.now();
  if (now <= startMs) return 0;
  if (now >= stopMs) return 100;
  return Math.round(((now - startMs) / (stopMs - startMs)) * 100);
}

function formatClock(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function channelInitials(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9 ]+/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TV';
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

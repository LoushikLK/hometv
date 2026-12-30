// HomeTV OS Universal Remote-First Search View (On-Screen Keyboard + Global Scope Filters)
import { createDiscoveryPosterCard, openDiscoveryDetails } from '../components/discovery';
import { createOnScreenKeyboard } from '../components/keyboard';
import { Backend } from '../services/backend';
import type { AppEntry, DiscoveryMedia, MediaSource, RouteId } from '../types';

type SearchScope = 'all' | 'movie' | 'tv' | 'system';

const RECENT_SEARCH_KEY = 'hometv_recent_searches';
const MAX_RECENT = 6;

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return loadRecentSearches();
  const next = [clean, ...loadRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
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

export function renderSearchView(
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
  const wrap = document.createElement('div');
  wrap.className = 'search-tv-layout view-transition-enter';

  // Left Column: Search input + Remote On-Screen Keyboard + Recent Searches
  const leftCol = document.createElement('aside');
  leftCol.className = 'search-tv-left';

  const bar = document.createElement('div');
  bar.className = 'search-bar-wrap glass-card';
  bar.setAttribute('data-focus-group', 'search-input');
  bar.setAttribute('data-focus-axis', 'horizontal');
  bar.innerHTML = `
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
    <input id="global-search-input" class="search-input" type="text" placeholder="Type with remote or keyboard..." data-focusable="true" data-focus-subtle="true" />
  `;
  leftCol.appendChild(bar);

  const input = bar.querySelector<HTMLInputElement>('#global-search-input')!;

  let activeScope: SearchScope = 'all';
  let searchSeq = 0;
  let debounceTimer: number | null = null;
  let realSources: MediaSource[] = [];
  let lastMediaHits: DiscoveryMedia[] = [];
  let lastMediaOffline = false;
  let lastQueried = '';

  const recentSlot = document.createElement('div');
  recentSlot.className = 'search-recent-wrap';

  const keyboard = createOnScreenKeyboard({
    groupId: 'global-search-kbd',
    input,
    onChange: (val) => scheduleSearch(val, false),
    onSubmit: (val) => {
      scheduleSearch(val, true);
      if (val.length >= 2) {
        saveRecentSearch(val);
        renderRecentChips();
      }
    },
    submitLabel: 'Go',
  });
  leftCol.appendChild(keyboard);
  leftCol.appendChild(recentSlot);

  // Right Column: Scope tabs + Results
  const rightCol = document.createElement('section');
  rightCol.className = 'search-tv-right';

  const scopeRow = document.createElement('div');
  scopeRow.className = 'search-scope-tabs filter-chip-row';
  scopeRow.setAttribute('data-focus-group', 'search-scope');
  scopeRow.setAttribute('data-focus-axis', 'horizontal');

  const resultsEl = document.createElement('div');
  resultsEl.className = 'home-stack';
  resultsEl.style.gap = '22px';

  rightCol.appendChild(scopeRow);
  rightCol.appendChild(resultsEl);

  wrap.appendChild(leftCol);
  wrap.appendChild(rightCol);
  container.innerHTML = '';
  container.appendChild(wrap);

  const renderScopeTabs = () => {
    const scopes: Array<{ id: SearchScope; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'movie', label: 'Movies' },
      { id: 'tv', label: 'TV Shows' },
      { id: 'system', label: 'Apps & Sources' },
    ];
    scopeRow.innerHTML = '';
    for (const sc of scopes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip ${activeScope === sc.id ? 'active' : ''}`;
      btn.setAttribute('data-focusable', 'true');
      btn.setAttribute('data-focus-subtle', 'true');
      btn.textContent = sc.label;
      btn.addEventListener('click', () => {
        if (activeScope === sc.id) return;
        activeScope = sc.id;
        renderScopeTabs();
        renderResults(input.value, false);
      });
      scopeRow.appendChild(btn);
    }
  };

  const renderRecentChips = () => {
    const recents = loadRecentSearches();
    recentSlot.innerHTML = '';
    if (recents.length === 0) return;

    const label = document.createElement('div');
    label.className = 'row-subtitle';
    label.textContent = 'Recent Searches';
    recentSlot.appendChild(label);

    const row = document.createElement('div');
    row.className = 'search-recent-row';
    row.setAttribute('data-focus-group', 'search-recents');
    row.setAttribute('data-focus-axis', 'horizontal');

    for (const term of recents) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.setAttribute('data-focusable', 'true');
      chip.setAttribute('data-focus-subtle', 'true');
      chip.textContent = term;
      chip.addEventListener('click', () => {
        input.value = term;
        scheduleSearch(term, true);
      });
      row.appendChild(chip);
    }
    recentSlot.appendChild(row);
  };

  const renderResults = (query: string, loading: boolean) => {
    const q = query.trim().toLowerCase();
    const showSystem = activeScope === 'all' || activeScope === 'system';
    const showMovies = activeScope === 'all' || activeScope === 'movie';
    const showTV = activeScope === 'all' || activeScope === 'tv';

    resultsEl.innerHTML = '';

    // System hits: Apps & Media Sources
    if (showSystem) {
      const aHits = apps.filter((a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q));
      const srcHits = realSources.filter((s) => !q || s.name.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q));
      const groups: Array<{ id: string; title: string; items: Array<{ label: string; sub: string; fn: () => void }> }> = [
        { id: 'sr-apps', title: `Applications (${aHits.length})`, items: aHits.map((a) => ({ label: a.name, sub: a.description, fn: () => onLaunchApp(a) })) },
        { id: 'sr-src', title: `Media Sources (${srcHits.length})`, items: srcHits.map((s) => ({ label: s.name, sub: `${s.kind} • ${s.path}`, fn: () => onNavigate('sources') })) },
      ];

      for (const g of groups) {
        if (g.items.length === 0) continue;
        const section = document.createElement('section');
        section.className = 'content-row';
        section.innerHTML = `<div class="row-header"><h3 class="row-title" style="font-size:var(--fs-title)">${escapeHtml(g.title)}</h3></div>`;
        const row = document.createElement('div');
        row.className = 'filter-chip-row';
        row.setAttribute('data-focus-group', g.id);
        row.setAttribute('data-focus-axis', 'horizontal');
        for (const item of g.items.slice(0, activeScope === 'system' ? 24 : 6)) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'search-result-pill glass-card';
          b.setAttribute('data-focusable', 'true');
          b.setAttribute('data-focus-subtle', 'true');
          b.innerHTML = `<span class="search-res-title">${escapeHtml(item.label)}</span><span class="search-res-sub">${escapeHtml(item.sub)}</span>`;
          b.addEventListener('click', item.fn);
          row.appendChild(b);
        }
        section.appendChild(row);
        resultsEl.appendChild(section);
      }
    }

    if (!showMovies && !showTV) {
      if (resultsEl.children.length === 0) {
        resultsEl.innerHTML = `<div class="empty-row-card glass-card"><div class="empty-row-text"><h3>No matching apps or sources</h3><p>Try a different keyword or switch to All, Movies, or TV Shows.</p></div></div>`;
      }
      return;
    }

    if (q.length < 2) {
      const hint = document.createElement('div');
      hint.className = 'empty-row-card glass-card';
      hint.innerHTML = `
        <div class="empty-row-text">
          <h3>${q.length === 0 ? 'Use the remote keyboard to search' : 'Keep typing to search'}</h3>
          <p>Enter at least 2 characters to search across movies, TV shows, apps, and local sources.</p>
        </div>
      `;
      resultsEl.appendChild(hint);
      return;
    }

    if (loading) {
      const loadingEl = document.createElement('div');
      loadingEl.className = 'row-subtitle';
      loadingEl.style.padding = '8px 4px';
      loadingEl.textContent = `Searching for "${query.trim()}"...`;
      resultsEl.appendChild(loadingEl);
      return;
    }

    const filteredMedia = lastMediaHits.filter((item) => {
      if (activeScope === 'movie') return item.mediaType === 'movie';
      if (activeScope === 'tv') return item.mediaType === 'tv';
      return true;
    });

    if (filteredMedia.length > 0) {
      const heading = activeScope === 'movie'
        ? `Movies (${filteredMedia.length})`
        : activeScope === 'tv'
          ? `TV Shows (${filteredMedia.length})`
          : `Movies & TV Shows (${filteredMedia.length})`;
      const section = document.createElement('section');
      section.className = 'content-row';
      section.innerHTML = `<div class="row-header"><h3 class="row-title" style="font-size:var(--fs-title)">${escapeHtml(heading)}</h3><span class="row-subtitle">${lastMediaOffline ? 'Cached offline' : ''}</span></div>`;
      const grid = document.createElement('div');
      grid.className = 'poster-grid';
      grid.setAttribute('data-focus-group', 'search-tmdb-grid');
      grid.setAttribute('data-focus-axis', 'horizontal');
      for (const item of filteredMedia) {
        grid.appendChild(createDiscoveryPosterCard(item, (selected) => {
          saveRecentSearch(input.value);
          renderRecentChips();
          openDiscoveryDetails(selected);
        }));
      }
      section.appendChild(grid);
      resultsEl.appendChild(section);
    } else if (resultsEl.children.length === 0) {
      resultsEl.innerHTML = `<div class="empty-row-card glass-card"><div class="empty-row-text"><h3>No results for "${escapeHtml(query.trim())}"</h3><p>Try another title or check your TMDB proxy connection in Settings.</p></div></div>`;
    }
  };

  const scheduleSearch = (rawQuery: string, immediate: boolean) => {
    const clean = rawQuery.trim();
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);

    if (clean.length < 2) {
      lastMediaHits = [];
      lastQueried = '';
      renderResults(rawQuery, false);
      return;
    }

    if (clean === lastQueried && !immediate) {
      renderResults(rawQuery, false);
      return;
    }

    const seq = ++searchSeq;
    renderResults(rawQuery, true);

    const run = () => {
      void Backend.searchMedia(clean).then((res) => {
        if (seq !== searchSeq || !document.contains(wrap)) return;
        lastQueried = clean;
        lastMediaHits = res.items || [];
        lastMediaOffline = Boolean(res.offline);
        renderResults(rawQuery, false);
      }).catch(() => {
        if (seq !== searchSeq || !document.contains(wrap)) return;
        lastMediaHits = [];
        renderResults(rawQuery, false);
      });
    };

    if (immediate) {
      run();
    } else {
      debounceTimer = window.setTimeout(run, 260);
    }
  };

  renderScopeTabs();
  renderRecentChips();
  renderResults('', false);

  void Backend.getMediaSources().then((srcs) => {
    if (!document.contains(wrap)) return;
    realSources = Array.isArray(srcs) ? srcs : [];
    renderResults(input.value, false);
  }).catch(() => {});

  input.addEventListener('input', () => scheduleSearch(input.value, false));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim().length >= 2) {
      saveRecentSearch(input.value);
      renderRecentChips();
      scheduleSearch(input.value, true);
    }
  });
}

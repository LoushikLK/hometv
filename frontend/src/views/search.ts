// HomeTV OS Universal Search View (Live API + Cache + Real Apps/Sources)
import { createDiscoveryPosterCard, openDiscoveryDetails } from '../components/discovery';
import { Backend } from '../services/backend';
import type { AppEntry, MediaSource, RouteId } from '../types';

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
  wrap.className = 'home-stack view-transition-enter';

  wrap.innerHTML = `
    <div class="search-bar-wrap glass-card" data-focus-group="search-input" data-focus-axis="horizontal">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
      <input id="global-search-input" class="search-input" type="text" placeholder="Search movies, TV shows, apps, or media sources..." data-focusable="true" data-focus-subtle="true" />
      <button type="button" class="filter-chip" id="search-clear-btn" data-focusable="true" data-focus-subtle="true">Clear</button>
    </div>
    <div id="search-results" class="home-stack" style="gap:20px;"></div>
  `;

  container.innerHTML = '';
  container.appendChild(wrap);

  const input = wrap.querySelector<HTMLInputElement>('#global-search-input');
  const resultsEl = wrap.querySelector<HTMLElement>('#search-results');

  let searchSeq = 0;
  let debounceTimer: number | null = null;
  let realSources: MediaSource[] = [];
  const onlineSlot = document.createElement('div');

  const renderResults = (query: string) => {
    if (!resultsEl) return;
    const q = query.trim().toLowerCase();
    const aHits = apps.filter((a) => !q || a.name.toLowerCase().includes(q));
    const srcHits = realSources.filter((s) => !q || s.name.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q));

    resultsEl.innerHTML = '';

    const groups: Array<{ id: string; title: string; items: Array<{ label: string; sub: string; fn: () => void }> }> = [
      { id: 'sr-apps', title: `Applications (${aHits.length})`, items: aHits.map((a) => ({ label: a.name, sub: a.description, fn: () => onLaunchApp(a) })) },
      { id: 'sr-src', title: `Media Sources (${srcHits.length})`, items: srcHits.map((s) => ({ label: s.name, sub: `${s.kind} • ${s.path}`, fn: () => onNavigate('sources') })) },
    ];

    for (const g of groups) {
      if (g.items.length === 0) continue;
      const section = document.createElement('section');
      section.className = 'content-row';
      section.innerHTML = `<div class="row-header"><h3 class="row-title" style="font-size:var(--fs-title)">${g.title}</h3></div>`;
      const row = document.createElement('div');
      row.className = 'filter-chip-row';
      row.setAttribute('data-focus-group', g.id);
      row.setAttribute('data-focus-axis', 'horizontal');
      for (const item of g.items.slice(0, 6)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'search-result-pill glass-card';
        b.setAttribute('data-focusable', 'true');
        b.setAttribute('data-focus-subtle', 'true');
        b.innerHTML = `<span class="search-res-title">${item.label}</span><span class="search-res-sub">${item.sub}</span>`;
        b.addEventListener('click', item.fn);
        row.appendChild(b);
      }
      section.appendChild(row);
      resultsEl.appendChild(section);
    }

    resultsEl.appendChild(onlineSlot);
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    if (q.length < 2) {
      onlineSlot.innerHTML = '';
      if (resultsEl.children.length === 1 && q.length > 0) {
        onlineSlot.innerHTML = `<div class="empty-row-card glass-card"><div class="empty-row-text"><h3>Keep typing to search</h3><p>Enter at least 2 characters to search movies and TV shows.</p></div></div>`;
      }
      return;
    }

    const seq = ++searchSeq;
    onlineSlot.innerHTML = `<div class="row-subtitle" style="padding:4px 2px;">Searching movies &amp; TV shows...</div>`;
    debounceTimer = window.setTimeout(() => {
      void Backend.searchMedia(query.trim()).then((res) => {
        if (seq !== searchSeq || !document.contains(onlineSlot)) return;
        onlineSlot.innerHTML = '';
        if (res.items && res.items.length > 0) {
          const section = document.createElement('section');
          section.className = 'content-row';
          section.innerHTML = `<div class="row-header"><h3 class="row-title" style="font-size:var(--fs-title)">Movies &amp; TV Shows (${res.items.length})</h3><span class="row-subtitle">${res.offline ? 'Cached offline' : ''}</span></div>`;
          const grid = document.createElement('div');
          grid.className = 'poster-grid';
          grid.setAttribute('data-focus-group', 'search-tmdb-grid');
          grid.setAttribute('data-focus-axis', 'horizontal');
          for (const item of res.items) {
            grid.appendChild(createDiscoveryPosterCard(item, openDiscoveryDetails));
          }
          section.appendChild(grid);
          onlineSlot.appendChild(section);
        } else if (aHits.length === 0 && srcHits.length === 0) {
          onlineSlot.innerHTML = `<div class="empty-row-card glass-card"><div class="empty-row-text"><h3>No results for "${query}"</h3><p>Try another title or check your TMDB proxy connection in Settings.</p></div></div>`;
        }
      }).catch(() => {
        if (seq !== searchSeq || !document.contains(onlineSlot)) return;
        onlineSlot.innerHTML = '';
      });
    }, 280);
  };

  renderResults('');
  void Backend.getMediaSources().then((srcs) => {
    if (!document.contains(wrap)) return;
    realSources = Array.isArray(srcs) ? srcs : [];
    renderResults(input?.value || '');
  }).catch(() => {});

  input?.addEventListener('input', () => renderResults(input.value));
  wrap.querySelector<HTMLButtonElement>('#search-clear-btn')?.addEventListener('click', () => {
    if (input) {
      input.value = '';
      renderResults('');
      input.focus();
    }
  });
}

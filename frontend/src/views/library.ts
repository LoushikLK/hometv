// HomeTV OS Movies & TV Shows Library Views (100% Live TMDB API + Local Cache + Remote Search)
import { Backend } from '../services/backend';
import { createDiscoveryPosterCard, openDiscoveryDetails } from '../components/discovery';
import { createOnScreenKeyboard } from '../components/keyboard';
import type { AppEntry, DiscoveryMedia, GenreItem } from '../types';

type MediaFilterKey = 'all' | 'trending' | 'popular' | `genre:${number}`;

let activeMovieFilter: MediaFilterKey = 'all';
let cachedMovieGenres: GenreItem[] = [];
let moviesRequestSeq = 0;

let activeShowFilter: MediaFilterKey = 'all';
let cachedShowGenres: GenreItem[] = [];
let showsRequestSeq = 0;

function renderEmptyLibraryState(grid: HTMLElement, title: string, message: string): void {
  grid.style.display = 'block';
  grid.innerHTML = `
    <div class="empty-row-card glass-card">
      <div class="empty-row-text">
        <h3>${title}</h3>
        <p>${message}</p>
      </div>
    </div>
  `;
}

export function renderMoviesView(
  container: HTMLElement,
  _opts?: { apps: AppEntry[]; onLaunchApp: (app: AppEntry) => void }
): void {
  const wrap = document.createElement('div');
  wrap.className = 'home-stack view-transition-enter';

  // Library Header
  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `
    <h2 class="row-title">Movies Library</h2>
    <span class="row-subtitle" id="movies-library-count">Loading library...</span>
  `;
  wrap.appendChild(header);

  // Inline Search Bar + Collapsible Remote On-Screen Keyboard
  const searchRow = document.createElement('div');
  searchRow.className = 'library-search-row';
  searchRow.innerHTML = `
    <div class="search-bar-wrap glass-card library-search-bar" data-focus-group="movie-search" data-focus-axis="horizontal">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
      <input id="movies-search-input" class="search-input" type="text" placeholder="Search movies..." data-focusable="true" data-focus-subtle="true" />
      <button type="button" class="filter-chip" id="movies-kbd-toggle" data-focusable="true" data-focus-subtle="true">⌨ Keyboard</button>
      <button type="button" class="filter-chip" id="movies-search-clear" data-focusable="true" data-focus-subtle="true" style="display:none;">Clear</button>
    </div>
  `;
  const searchInput = searchRow.querySelector<HTMLInputElement>('#movies-search-input')!;
  const kbdToggle = searchRow.querySelector<HTMLButtonElement>('#movies-kbd-toggle')!;
  const searchClear = searchRow.querySelector<HTMLButtonElement>('#movies-search-clear')!;

  const kbdSlot = document.createElement('div');
  kbdSlot.className = 'library-kbd-slot';
  kbdSlot.style.display = 'none';
  let searchQuery = '';
  let searchDebounce: number | null = null;
  let kbdOpen = false;

  const scheduleMovieSearch = (raw: string, immediate: boolean) => {
    searchQuery = raw.trim();
    searchClear.style.display = raw.length > 0 ? 'inline-flex' : 'none';
    if (searchDebounce !== null) window.clearTimeout(searchDebounce);
    if (immediate) {
      void loadMovies(1, false);
    } else {
      searchDebounce = window.setTimeout(() => void loadMovies(1, false), 260);
    }
  };

  kbdSlot.appendChild(createOnScreenKeyboard({
    groupId: 'movie-search-kbd',
    input: searchInput,
    onChange: (val) => scheduleMovieSearch(val, false),
    onSubmit: (val) => scheduleMovieSearch(val, true),
    submitLabel: 'Search',
  }));
  searchRow.appendChild(kbdSlot);

  const setKbdOpen = (open: boolean) => {
    kbdOpen = open;
    kbdSlot.style.display = open ? 'block' : 'none';
    kbdToggle.classList.toggle('active', open);
  };

  kbdToggle.addEventListener('click', () => setKbdOpen(!kbdOpen));
  searchInput.addEventListener('focus', () => setKbdOpen(true));
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    scheduleMovieSearch('', true);
  });
  searchInput.addEventListener('input', () => scheduleMovieSearch(searchInput.value, false));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scheduleMovieSearch(searchInput.value, true);
  });
  wrap.appendChild(searchRow);

  // Filter Menu (All, Trending, Popular + Dynamic TMDB Genres)
  const toolbar = document.createElement('div');
  toolbar.className = 'library-toolbar';
  const chipRow = document.createElement('div');
  chipRow.className = 'filter-chip-row';
  chipRow.setAttribute('data-focus-group', 'movie-filters');
  chipRow.setAttribute('data-focus-axis', 'horizontal');
  toolbar.appendChild(chipRow);
  wrap.appendChild(toolbar);

  // Vertical Poster Grid (always 2:3 vertical cards)
  const grid = document.createElement('div');
  grid.className = 'poster-grid';
  grid.setAttribute('data-focus-group', 'movies-grid');
  grid.setAttribute('data-focus-axis', 'horizontal');
  wrap.appendChild(grid);

  // Pagination / Load More slot
  const moreSlot = document.createElement('div');
  moreSlot.style.display = 'flex';
  moreSlot.style.justifyContent = 'center';
  moreSlot.style.padding = '8px 0 24px';
  wrap.appendChild(moreSlot);

  container.innerHTML = '';
  container.appendChild(wrap);

  const countEl = wrap.querySelector<HTMLElement>('#movies-library-count');
  let currentPage = 1;
  let totalPages = 1;
  const seenIds = new Set<number>();

  const buildFilterChips = (genres: GenreItem[]) => {
    chipRow.innerHTML = '';
    const chips: Array<{ key: MediaFilterKey; label: string }> = [
      { key: 'all', label: 'All Movies' },
      { key: 'trending', label: 'Trending' },
      { key: 'popular', label: 'Popular' },
      ...genres.map((g) => ({ key: `genre:${g.id}` as MediaFilterKey, label: g.name })),
    ];

    for (const ch of chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip ${activeMovieFilter === ch.key ? 'active' : ''}`;
      btn.setAttribute('data-focusable', 'true');
      btn.setAttribute('data-focus-subtle', 'true');
      btn.textContent = ch.label;
      btn.addEventListener('click', () => {
        if (activeMovieFilter === ch.key) return;
        activeMovieFilter = ch.key;
        buildFilterChips(cachedMovieGenres);
        void loadMovies(1, false);
      });
      chipRow.appendChild(btn);
    }
  };

  const renderLoadMore = (canLoadMore: boolean) => {
    moreSlot.innerHTML = '';
    if (!canLoadMore) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondary glass-pill';
    btn.setAttribute('data-focusable', 'true');
    btn.textContent = 'Load More Movies';
    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Loading...';
      void loadMovies(currentPage + 1, true);
    });
    moreSlot.appendChild(btn);
  };

  const appendTMDBItems = (items: DiscoveryMedia[]) => {
    if (items.length > 0 && grid.style.display === 'block') {
      grid.style.display = '';
      grid.innerHTML = '';
    }
    for (const item of items) {
      if (seenIds.has(item.tmdbId)) continue;
      seenIds.add(item.tmdbId);
      grid.appendChild(createDiscoveryPosterCard(item, openDiscoveryDetails));
    }
  };

  const loadMovies = async (page: number, append: boolean) => {
    const seq = ++moviesRequestSeq;
    if (!append) {
      currentPage = 1;
      totalPages = 1;
      seenIds.clear();
      grid.style.display = '';
      grid.innerHTML = '';
      moreSlot.innerHTML = '';
      if (countEl) countEl.textContent = 'Loading...';
    }

    try {
      let items: DiscoveryMedia[] = [];
      let nextTotalPages = 1;
      let offline = false;

      if (searchQuery.length >= 2) {
        const res = await Backend.searchMedia(searchQuery);
        if (seq !== moviesRequestSeq || !document.contains(grid)) return;
        items = (res.items || []).filter((m) => m.mediaType === 'movie');
        nextTotalPages = 1;
        offline = res.offline;
      } else if (activeMovieFilter === 'all') {
        if (!append) {
          const [trRes, popRes] = await Promise.allSettled([
            Backend.getTrendingMovies(),
            Backend.getPopularMovies(1),
          ]);
          if (seq !== moviesRequestSeq || !document.contains(grid)) return;
          if (trRes.status === 'fulfilled' && trRes.value.items?.length) {
            items.push(...trRes.value.items);
            offline = offline || trRes.value.offline;
          }
          if (popRes.status === 'fulfilled' && popRes.value.items?.length) {
            items.push(...popRes.value.items);
            nextTotalPages = Math.max(1, popRes.value.totalPages || 1);
            offline = offline || popRes.value.offline;
          }
        } else {
          const popRes = await Backend.getPopularMovies(page);
          if (seq !== moviesRequestSeq || !document.contains(grid)) return;
          items = popRes.items || [];
          nextTotalPages = Math.max(1, popRes.totalPages || 1);
          offline = popRes.offline;
        }
      } else if (activeMovieFilter === 'trending') {
        const res = await Backend.getTrendingMovies();
        if (seq !== moviesRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = 1;
        offline = res.offline;
      } else if (activeMovieFilter === 'popular') {
        const res = await Backend.getPopularMovies(page);
        if (seq !== moviesRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = Math.max(1, res.totalPages || 1);
        offline = res.offline;
      } else if (activeMovieFilter.startsWith('genre:')) {
        const genreId = Number(activeMovieFilter.slice('genre:'.length));
        const res = await Backend.getMoviesByGenre(genreId, page);
        if (seq !== moviesRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = Math.max(1, res.totalPages || 1);
        offline = res.offline;
      }

      if (seq !== moviesRequestSeq || !document.contains(grid)) return;

      appendTMDBItems(items);
      currentPage = page;
      totalPages = nextTotalPages;

      if (seenIds.size === 0) {
        if (searchQuery.length >= 2) {
          renderEmptyLibraryState(
            grid,
            `No movies found for "${searchQuery}"`,
            'Try another movie title or press Clear to browse the library.'
          );
          if (countEl) countEl.textContent = offline ? 'Offline • 0 Results' : '0 Results';
        } else {
          renderEmptyLibraryState(
            grid,
            'No movies cached yet',
            'Configure your TMDB proxy in Settings → Content Discovery and refresh to load your movies library.'
          );
          if (countEl) countEl.textContent = offline ? 'Offline • 0 Cached' : '0 Movies';
        }
        renderLoadMore(false);
        return;
      }

      if (countEl) {
        countEl.textContent = searchQuery.length >= 2
          ? `${seenIds.size} Result${seenIds.size === 1 ? '' : 's'} for "${searchQuery}"${offline ? ' • Offline Cache' : ''}`
          : `${seenIds.size} Movies${offline ? ' • Offline Cache' : ''}`;
      }
      renderLoadMore(searchQuery.length < 2 && activeMovieFilter !== 'trending' && currentPage < totalPages);
    } catch {
      if (seq !== moviesRequestSeq || !document.contains(grid)) return;
      if (!append && seenIds.size === 0) {
        renderEmptyLibraryState(
          grid,
          'Unable to load movies',
          'Check your TMDB proxy URL and network connection in Settings → Content Discovery.'
        );
      }
      if (countEl) countEl.textContent = seenIds.size > 0 ? `${seenIds.size} Movies • Cached` : 'Offline';
      renderLoadMore(false);
    }
  };

  buildFilterChips(cachedMovieGenres);
  void loadMovies(1, false);

  if (cachedMovieGenres.length === 0) {
    void Backend.getMovieGenres().then((genres) => {
      if (!document.contains(chipRow) || !Array.isArray(genres) || genres.length === 0) return;
      cachedMovieGenres = genres;
      buildFilterChips(genres);
    }).catch(() => {});
  }
}

export function renderShowsView(container: HTMLElement): void {
  const wrap = document.createElement('div');
  wrap.className = 'home-stack view-transition-enter';

  // Library Header
  const header = document.createElement('div');
  header.className = 'row-header';
  header.innerHTML = `
    <h2 class="row-title">TV Series Library</h2>
    <span class="row-subtitle" id="shows-library-count">Loading library...</span>
  `;
  wrap.appendChild(header);

  // Inline Search Bar + Collapsible Remote On-Screen Keyboard
  const searchRow = document.createElement('div');
  searchRow.className = 'library-search-row';
  searchRow.innerHTML = `
    <div class="search-bar-wrap glass-card library-search-bar" data-focus-group="show-search" data-focus-axis="horizontal">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
      <input id="shows-search-input" class="search-input" type="text" placeholder="Search TV shows..." data-focusable="true" data-focus-subtle="true" />
      <button type="button" class="filter-chip" id="shows-kbd-toggle" data-focusable="true" data-focus-subtle="true">⌨ Keyboard</button>
      <button type="button" class="filter-chip" id="shows-search-clear" data-focusable="true" data-focus-subtle="true" style="display:none;">Clear</button>
    </div>
  `;
  const searchInput = searchRow.querySelector<HTMLInputElement>('#shows-search-input')!;
  const kbdToggle = searchRow.querySelector<HTMLButtonElement>('#shows-kbd-toggle')!;
  const searchClear = searchRow.querySelector<HTMLButtonElement>('#shows-search-clear')!;

  const kbdSlot = document.createElement('div');
  kbdSlot.className = 'library-kbd-slot';
  kbdSlot.style.display = 'none';
  let searchQuery = '';
  let searchDebounce: number | null = null;
  let kbdOpen = false;

  const scheduleShowSearch = (raw: string, immediate: boolean) => {
    searchQuery = raw.trim();
    searchClear.style.display = raw.length > 0 ? 'inline-flex' : 'none';
    if (searchDebounce !== null) window.clearTimeout(searchDebounce);
    if (immediate) {
      void loadShows(1, false);
    } else {
      searchDebounce = window.setTimeout(() => void loadShows(1, false), 260);
    }
  };

  kbdSlot.appendChild(createOnScreenKeyboard({
    groupId: 'show-search-kbd',
    input: searchInput,
    onChange: (val) => scheduleShowSearch(val, false),
    onSubmit: (val) => scheduleShowSearch(val, true),
    submitLabel: 'Search',
  }));
  searchRow.appendChild(kbdSlot);

  const setKbdOpen = (open: boolean) => {
    kbdOpen = open;
    kbdSlot.style.display = open ? 'block' : 'none';
    kbdToggle.classList.toggle('active', open);
  };

  kbdToggle.addEventListener('click', () => setKbdOpen(!kbdOpen));
  searchInput.addEventListener('focus', () => setKbdOpen(true));
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    scheduleShowSearch('', true);
  });
  searchInput.addEventListener('input', () => scheduleShowSearch(searchInput.value, false));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scheduleShowSearch(searchInput.value, true);
  });
  wrap.appendChild(searchRow);

  // Filter Menu
  const toolbar = document.createElement('div');
  toolbar.className = 'library-toolbar';
  const chipRow = document.createElement('div');
  chipRow.className = 'filter-chip-row';
  chipRow.setAttribute('data-focus-group', 'show-filters');
  chipRow.setAttribute('data-focus-axis', 'horizontal');
  toolbar.appendChild(chipRow);
  wrap.appendChild(toolbar);

  // Vertical Poster Grid
  const grid = document.createElement('div');
  grid.className = 'poster-grid';
  grid.setAttribute('data-focus-group', 'shows-grid');
  grid.setAttribute('data-focus-axis', 'horizontal');
  wrap.appendChild(grid);

  // Pagination / Load More slot
  const moreSlot = document.createElement('div');
  moreSlot.style.display = 'flex';
  moreSlot.style.justifyContent = 'center';
  moreSlot.style.padding = '8px 0 24px';
  wrap.appendChild(moreSlot);

  container.innerHTML = '';
  container.appendChild(wrap);

  const countEl = wrap.querySelector<HTMLElement>('#shows-library-count');
  let currentPage = 1;
  let totalPages = 1;
  const seenIds = new Set<number>();

  const buildFilterChips = (genres: GenreItem[]) => {
    chipRow.innerHTML = '';
    const chips: Array<{ key: MediaFilterKey; label: string }> = [
      { key: 'all', label: 'All Shows' },
      { key: 'trending', label: 'Trending' },
      { key: 'popular', label: 'Popular' },
      ...genres.map((g) => ({ key: `genre:${g.id}` as MediaFilterKey, label: g.name })),
    ];

    for (const ch of chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip ${activeShowFilter === ch.key ? 'active' : ''}`;
      btn.setAttribute('data-focusable', 'true');
      btn.setAttribute('data-focus-subtle', 'true');
      btn.textContent = ch.label;
      btn.addEventListener('click', () => {
        if (activeShowFilter === ch.key) return;
        activeShowFilter = ch.key;
        buildFilterChips(cachedShowGenres);
        void loadShows(1, false);
      });
      chipRow.appendChild(btn);
    }
  };

  const renderLoadMore = (canLoadMore: boolean) => {
    moreSlot.innerHTML = '';
    if (!canLoadMore) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondary glass-pill';
    btn.setAttribute('data-focusable', 'true');
    btn.textContent = 'Load More Shows';
    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Loading...';
      void loadShows(currentPage + 1, true);
    });
    moreSlot.appendChild(btn);
  };

  const appendTMDBItems = (items: DiscoveryMedia[]) => {
    if (items.length > 0 && grid.style.display === 'block') {
      grid.style.display = '';
      grid.innerHTML = '';
    }
    for (const item of items) {
      if (seenIds.has(item.tmdbId)) continue;
      seenIds.add(item.tmdbId);
      grid.appendChild(createDiscoveryPosterCard(item, openDiscoveryDetails));
    }
  };

  const loadShows = async (page: number, append: boolean) => {
    const seq = ++showsRequestSeq;
    if (!append) {
      currentPage = 1;
      totalPages = 1;
      seenIds.clear();
      grid.style.display = '';
      grid.innerHTML = '';
      moreSlot.innerHTML = '';
      if (countEl) countEl.textContent = 'Loading...';
    }

    try {
      let items: DiscoveryMedia[] = [];
      let nextTotalPages = 1;
      let offline = false;

      if (searchQuery.length >= 2) {
        const res = await Backend.searchMedia(searchQuery);
        if (seq !== showsRequestSeq || !document.contains(grid)) return;
        items = (res.items || []).filter((m) => m.mediaType === 'tv');
        nextTotalPages = 1;
        offline = res.offline;
      } else if (activeShowFilter === 'all') {
        if (!append) {
          const [trRes, popRes] = await Promise.allSettled([
            Backend.getTrendingTVShows(),
            Backend.getPopularTVShows(1),
          ]);
          if (seq !== showsRequestSeq || !document.contains(grid)) return;
          if (trRes.status === 'fulfilled' && trRes.value.items?.length) {
            items.push(...trRes.value.items);
            offline = offline || trRes.value.offline;
          }
          if (popRes.status === 'fulfilled' && popRes.value.items?.length) {
            items.push(...popRes.value.items);
            nextTotalPages = Math.max(1, popRes.value.totalPages || 1);
            offline = offline || popRes.value.offline;
          }
        } else {
          const popRes = await Backend.getPopularTVShows(page);
          if (seq !== showsRequestSeq || !document.contains(grid)) return;
          items = popRes.items || [];
          nextTotalPages = Math.max(1, popRes.totalPages || 1);
          offline = popRes.offline;
        }
      } else if (activeShowFilter === 'trending') {
        const res = await Backend.getTrendingTVShows();
        if (seq !== showsRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = 1;
        offline = res.offline;
      } else if (activeShowFilter === 'popular') {
        const res = await Backend.getPopularTVShows(page);
        if (seq !== showsRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = Math.max(1, res.totalPages || 1);
        offline = res.offline;
      } else if (activeShowFilter.startsWith('genre:')) {
        const genreId = Number(activeShowFilter.slice('genre:'.length));
        const res = await Backend.getTVShowsByGenre(genreId, page);
        if (seq !== showsRequestSeq || !document.contains(grid)) return;
        items = res.items || [];
        nextTotalPages = Math.max(1, res.totalPages || 1);
        offline = res.offline;
      }

      if (seq !== showsRequestSeq || !document.contains(grid)) return;

      appendTMDBItems(items);
      currentPage = page;
      totalPages = nextTotalPages;

      if (seenIds.size === 0) {
        if (searchQuery.length >= 2) {
          renderEmptyLibraryState(
            grid,
            `No TV shows found for "${searchQuery}"`,
            'Try another series title or press Clear to browse the library.'
          );
          if (countEl) countEl.textContent = offline ? 'Offline • 0 Results' : '0 Results';
        } else {
          renderEmptyLibraryState(
            grid,
            'No TV shows cached yet',
            'Configure your TMDB proxy in Settings → Content Discovery and refresh to load your TV series library.'
          );
          if (countEl) countEl.textContent = offline ? 'Offline • 0 Cached' : '0 Series';
        }
        renderLoadMore(false);
        return;
      }

      if (countEl) {
        countEl.textContent = searchQuery.length >= 2
          ? `${seenIds.size} Result${seenIds.size === 1 ? '' : 's'} for "${searchQuery}"${offline ? ' • Offline Cache' : ''}`
          : `${seenIds.size} Series${offline ? ' • Offline Cache' : ''}`;
      }
      renderLoadMore(searchQuery.length < 2 && activeShowFilter !== 'trending' && currentPage < totalPages);
    } catch {
      if (seq !== showsRequestSeq || !document.contains(grid)) return;
      if (!append && seenIds.size === 0) {
        renderEmptyLibraryState(
          grid,
          'Unable to load TV shows',
          'Check your TMDB proxy URL and network connection in Settings → Content Discovery.'
        );
      }
      if (countEl) countEl.textContent = seenIds.size > 0 ? `${seenIds.size} Series • Cached` : 'Offline';
      renderLoadMore(false);
    }
  };

  buildFilterChips(cachedShowGenres);
  void loadShows(1, false);

  if (cachedShowGenres.length === 0) {
    void Backend.getTVGenres().then((genres) => {
      if (!document.contains(chipRow) || !Array.isArray(genres) || genres.length === 0) return;
      cachedShowGenres = genres;
      buildFilterChips(genres);
    }).catch(() => {});
  }
}

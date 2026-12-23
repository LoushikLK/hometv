// HomeTV OS — Full-Page Cinematic Movie & TV Show Detail View
import { Backend } from '../services/backend';
import { createCinematicBackdrop, setAmbientMood } from '../services/artwork';
import { getLastWatchedForShow, getStreamProgress } from '../services/binge';
import { nav } from '../services/navigation';
import { openEmbedPlayer } from '../components/player';
import type {
  DiscoveryMedia,
  MediaDetail,
  SeasonSummary,
  TVEpisode,
} from '../types';

const LAYER_ID = 'media-detail-page-layer';

let activeItem: DiscoveryMedia | null = null;
let detailOpen = false;
let detailHistory: DiscoveryMedia[] = [];
let detailSeq = 0;

function getOrCreateLayer(): HTMLElement {
  let el = document.getElementById(LAYER_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = LAYER_ID;
    el.className = 'media-detail-layer';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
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

export function isMediaDetailPageOpen(): boolean {
  return detailOpen;
}

export function closeMediaDetailPage(): void {
  const el = document.getElementById(LAYER_ID);
  if (!el || !detailOpen) return;

  // Pop back through linked movies/parts if user drilled down
  if (detailHistory.length > 0) {
    const prev = detailHistory.pop()!;
    renderDetailPage(prev, false);
    return;
  }

  detailOpen = false;
  activeItem = null;
  detailSeq++;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
  nav.popScope();
}

export function openMediaDetailPage(item: DiscoveryMedia): void {
  if (detailOpen && activeItem && activeItem.tmdbId !== item.tmdbId) {
    detailHistory.push(activeItem);
  }
  renderDetailPage(item, !detailOpen);
}

function renderDetailPage(item: DiscoveryMedia, pushFocusScope: boolean): void {
  const el = getOrCreateLayer();
  const isTV = item.mediaType === 'tv';
  const seq = ++detailSeq;
  activeItem = item;
  detailOpen = true;

  const fallback = placeholderArt(item.title, item.mediaType);
  const backdropSrc = item.backdropUrl || item.posterUrl || fallback;
  const lastWatched = isTV ? getLastWatchedForShow(item.tmdbId) : getStreamProgress('movie', item.tmdbId);
  let activeSeason = isTV ? Math.max(1, lastWatched?.season ?? 1) : 1;
  const upNextEpisode = isTV ? Math.max(1, lastWatched?.episode ?? 1) : 1;
  let totalSeasons = Math.max(1, activeSeason);

  setAmbientMood(isTV ? '#21C8A8' : '#6C8CFF', '#131C32');

  const primaryLabel = isTV
    ? (lastWatched ? `Resume S${activeSeason} • E${upNextEpisode}` : 'Watch S1 • E1')
    : (lastWatched && lastWatched.positionSec > 15 ? 'Resume Movie' : 'Watch Now');

  el.innerHTML = `
    <div class="mdp-scroll" id="mdp-scroll">
      <div class="mdp-backdrop-wrap" aria-hidden="true">
        <img class="mdp-backdrop" id="mdp-backdrop-img" src="${escapeHtml(backdropSrc)}" alt="" decoding="async" />
        <div class="mdp-backdrop-scrim"></div>
      </div>

      <div class="mdp-inner">
        <div class="mdp-topbar">
          <button type="button" class="mdp-back-btn glass-pill" id="mdp-back-btn" data-focusable="true" aria-label="Back">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
          </button>
        </div>

        <header class="mdp-hero">
          <div class="mdp-hero-content">
            <img id="mdp-logo-img" class="mdp-logo-img" src="${escapeHtml(item.logoUrl || '')}" alt="${escapeHtml(item.title)}" style="${item.logoUrl ? 'display:block;' : 'display:none;'}" />
            <h1 class="mdp-title" id="mdp-title" style="${item.logoUrl ? 'display:none;' : 'display:block;'}">${escapeHtml(item.title)}</h1>
            <p class="mdp-tagline" id="mdp-tagline" style="display:none;"></p>
            <div class="hero-badge-row" id="mdp-badges">
              <span class="hero-category">${isTV ? 'TV Series' : 'Movie'}</span>
              ${item.rating > 0 ? `<span class="hero-pill-meta hero-pill-rating">★ ${item.rating.toFixed(1)}</span>` : ''}
              ${item.year > 0 ? `<span class="hero-meta">${item.year}</span>` : ''}
            </div>
            <p class="mdp-overview" id="mdp-overview">${escapeHtml(item.overview || '')}</p>
            <div class="hero-genre-row" id="mdp-genres">
              ${(item.genres || []).slice(0, 5).map((g) => `<span class="hero-genre-chip">${escapeHtml(g)}</span>`).join('')}
            </div>
            <div class="mdp-actions" data-focus-group="mdp-actions" data-focus-axis="horizontal">
              <button type="button" class="btn-primary mdp-play-btn" id="mdp-play-btn" data-focusable="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
                <span id="mdp-play-label">${escapeHtml(primaryLabel)}</span>
              </button>
            </div>
            <div class="detail-providers-row" id="mdp-providers"></div>
          </div>
        </header>

        <div id="mdp-episodes-slot"></div>
        <div id="mdp-collection-slot"></div>
        <div id="mdp-cast-slot"></div>
        <div id="mdp-similar-slot"></div>
      </div>
    </div>
  `;

  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');

  const scrollEl = el.querySelector<HTMLElement>('#mdp-scroll');
  if (scrollEl) scrollEl.scrollTop = 0;

  const backdropImg = el.querySelector<HTMLImageElement>('#mdp-backdrop-img');
  if (backdropImg) {
    backdropImg.onerror = () => {
      backdropImg.onerror = null;
      backdropImg.src = fallback;
    };
  }
  const logoImg = el.querySelector<HTMLImageElement>('#mdp-logo-img');
  const titleEl = el.querySelector<HTMLElement>('#mdp-title');
  if (logoImg && titleEl) {
    logoImg.onerror = () => {
      logoImg.style.display = 'none';
      titleEl.style.display = 'block';
    };
  }

  el.querySelector('#mdp-back-btn')?.addEventListener('click', () => closeMediaDetailPage());
  el.querySelector('#mdp-play-btn')?.addEventListener('click', () => {
    openEmbedPlayer({
      mediaType: isTV ? 'tv' : 'movie',
      tmdbId: item.tmdbId,
      title: item.title,
      subtitle: item.year > 0 ? `${item.year}` : undefined,
      backdropUrl: item.backdropUrl || item.posterUrl,
      season: isTV ? activeSeason : undefined,
      episode: isTV ? upNextEpisode : undefined,
      totalSeasons: isTV ? totalSeasons : undefined,
    });
  });

  if (pushFocusScope) {
    nav.pushScope(el, '#mdp-play-btn');
  } else {
    nav.focusSelector('#mdp-play-btn', el);
  }

  // Fetch full TMDB details (cast, watch providers, seasons, collection, similar, recommendations)
  const fetchDetail = isTV
    ? Backend.getTVDetails(item.tmdbId)
    : Backend.getMovieDetails(item.tmdbId);

  void fetchDetail.then((detail) => {
    if (seq !== detailSeq || !detailOpen) return;
    populateRichDetails(el, item, detail, seq, (s, ts) => {
      activeSeason = s;
      totalSeasons = ts;
    });
  }).catch(() => {
    if (seq !== detailSeq || !detailOpen) return;
    if (isTV) {
      renderEpisodesSection(
        el.querySelector('#mdp-episodes-slot')!,
        item,
        [],
        activeSeason,
        upNextEpisode,
        seq,
        (s) => { activeSeason = s; }
      );
    }
  });
}

function populateRichDetails(
  root: HTMLElement,
  item: DiscoveryMedia,
  detail: MediaDetail,
  seq: number,
  onSeasonInfo: (activeSeason: number, totalSeasons: number) => void
): void {
  const isTV = item.mediaType === 'tv';

  // Tagline
  const taglineEl = root.querySelector<HTMLElement>('#mdp-tagline');
  if (taglineEl && detail.tagline) {
    taglineEl.textContent = detail.tagline;
    taglineEl.style.display = 'block';
  }

  // Badges with full metadata
  const badgesEl = root.querySelector<HTMLElement>('#mdp-badges');
  if (badgesEl) {
    const parts: string[] = [
      `<span class="hero-category">${isTV ? 'TV Series' : 'Movie'}</span>`,
    ];
    if (detail.rating > 0) parts.push(`<span class="hero-pill-meta hero-pill-rating">★ ${detail.rating.toFixed(1)}</span>`);
    if (detail.year > 0) parts.push(`<span class="hero-meta">${detail.year}</span>`);
    if (!isTV && detail.runtime && detail.runtime > 0) parts.push(`<span class="hero-meta">${detail.runtime} min</span>`);
    if (isTV && detail.numberOfSeasons && detail.numberOfSeasons > 0) {
      parts.push(`<span class="hero-meta">${detail.numberOfSeasons} Season${detail.numberOfSeasons > 1 ? 's' : ''}</span>`);
    }
    if (isTV && detail.numberOfEpisodes && detail.numberOfEpisodes > 0) {
      parts.push(`<span class="hero-meta">${detail.numberOfEpisodes} Episodes</span>`);
    }
    if (detail.status) parts.push(`<span class="hero-pill-meta">${escapeHtml(detail.status)}</span>`);
    badgesEl.innerHTML = parts.join('');
  }

  // Overview
  const overviewEl = root.querySelector<HTMLElement>('#mdp-overview');
  if (overviewEl && detail.overview) {
    overviewEl.textContent = detail.overview;
  }

  // Genres
  const genresEl = root.querySelector<HTMLElement>('#mdp-genres');
  if (genresEl && detail.genres && detail.genres.length > 0) {
    genresEl.innerHTML = detail.genres.slice(0, 5).map((g) => `<span class="hero-genre-chip">${escapeHtml(g)}</span>`).join('');
  }

  // Watch Providers
  const provEl = root.querySelector<HTMLElement>('#mdp-providers');
  if (provEl && detail.watchProviders && detail.watchProviders.length > 0) {
    const seen = new Set<number>();
    provEl.innerHTML = '';
    for (const wp of detail.watchProviders) {
      if (seen.has(wp.providerId)) continue;
      seen.add(wp.providerId);
      const pill = document.createElement('span');
      pill.className = 'detail-provider-pill';
      pill.innerHTML = `${wp.logoUrl ? `<img src="${escapeHtml(wp.logoUrl)}" alt="" />` : ''}<span>${escapeHtml(wp.providerName)}</span>`;
      provEl.appendChild(pill);
    }
  }

  // TV Episodes Section
  if (isTV) {
    const lastWatched = getLastWatchedForShow(item.tmdbId);
    const seasons = (detail.seasons && detail.seasons.length > 0)
      ? detail.seasons
      : Array.from({ length: Math.max(1, detail.numberOfSeasons || 1) }, (_, i) => ({
          seasonNumber: i + 1,
          name: `Season ${i + 1}`,
          episodeCount: 0,
        }));
    const regularSeasons = seasons.filter((s) => s.seasonNumber > 0);
    const usableSeasons = regularSeasons.length > 0 ? regularSeasons : seasons;
    const defaultSeason = lastWatched?.season && usableSeasons.some((s) => s.seasonNumber === lastWatched.season)
      ? lastWatched.season
      : usableSeasons[0].seasonNumber;
    const totalSeasons = Math.max(1, detail.numberOfSeasons || usableSeasons.length);
    const upNextEp = Math.max(1, lastWatched?.episode ?? 1);
    onSeasonInfo(defaultSeason, totalSeasons);

    const episodesSlot = root.querySelector<HTMLElement>('#mdp-episodes-slot');
    if (episodesSlot) {
      renderEpisodesSection(episodesSlot, item, usableSeasons, defaultSeason, upNextEp, seq, (s) => {
        onSeasonInfo(s, totalSeasons);
      });
    }
  }

  // Movie Collection / Franchise Parts (Part 1, Part 2, Part 3...)
  if (!isTV && detail.collection && detail.collection.id > 0) {
    const collectionSlot = root.querySelector<HTMLElement>('#mdp-collection-slot');
    if (collectionSlot) {
      void Backend.getCollectionDetails(detail.collection.id).then((col) => {
        if (seq !== detailSeq || !detailOpen || !col.parts || col.parts.length <= 1) return;
        const sortedParts = [...col.parts].sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'));
        renderPosterSection(
          collectionSlot,
          col.name || 'Collection',
          `${sortedParts.length} Parts`,
          sortedParts,
          item.tmdbId,
          'mdp-collection-row'
        );
      }).catch(() => {});
    }
  }

  // Cast Row (Circular portraits like the reference design)
  if (detail.cast && detail.cast.length > 0) {
    const castSlot = root.querySelector<HTMLElement>('#mdp-cast-slot');
    if (castSlot) {
      castSlot.innerHTML = `
        <section class="mdp-section">
          <div class="row-header"><h2 class="row-title">Cast</h2></div>
          <div class="mdp-cast-row" data-focus-group="mdp-cast" data-focus-axis="horizontal">
            ${detail.cast.map((c) => {
              const initials = (c.name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
              return `
                <div class="mdp-cast-card">
                  <div class="mdp-cast-avatar">
                    ${c.profileUrl
                      ? `<img src="${escapeHtml(c.profileUrl)}" alt="${escapeHtml(c.name)}" loading="lazy" decoding="async" />`
                      : `<span>${escapeHtml(initials)}</span>`}
                  </div>
                  <div class="mdp-cast-name">${escapeHtml(c.name)}</div>
                  <div class="mdp-cast-role">${escapeHtml(c.character || '')}</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
      castSlot.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
        img.onerror = () => {
          img.style.display = 'none';
        };
      });
    }
  }

  // Similar & Recommended (deduplicated, excluding current title)
  const combined: DiscoveryMedia[] = [];
  const seen = new Set<number>([item.tmdbId]);
  for (const list of [detail.recommendations, detail.similar]) {
    if (!list) continue;
    for (const m of list) {
      if (seen.has(m.tmdbId)) continue;
      seen.add(m.tmdbId);
      combined.push(m);
    }
  }
  if (combined.length > 0) {
    const simSlot = root.querySelector<HTMLElement>('#mdp-similar-slot');
    if (simSlot) {
      renderPosterSection(
        simSlot,
        isTV ? 'More Like This' : 'Similar & Related Movies',
        '',
        combined.slice(0, 18),
        item.tmdbId,
        'mdp-similar-row'
      );
    }
  }
}

function renderPosterSection(
  slot: HTMLElement,
  title: string,
  subtitle: string,
  items: DiscoveryMedia[],
  currentTmdbId: number,
  groupId: string
): void {
  const section = document.createElement('section');
  section.className = 'mdp-section';
  section.innerHTML = `
    <div class="row-header">
      <h2 class="row-title">${escapeHtml(title)}</h2>
      ${subtitle ? `<span class="row-subtitle">${escapeHtml(subtitle)}</span>` : ''}
    </div>
  `;

  const row = document.createElement('div');
  row.className = 'row-track';
  row.setAttribute('data-focus-group', groupId);
  row.setAttribute('data-focus-axis', 'horizontal');

  for (const m of items) {
    const isCurrent = m.tmdbId === currentTmdbId;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `poster-card glass-card ${isCurrent ? 'is-current-part' : ''}`;
    card.setAttribute('data-focusable', 'true');
    const fallback = placeholderArt(m.title, m.mediaType);
    const imgSrc = m.posterUrl || m.backdropUrl || fallback;
    const meta = [m.year > 0 ? String(m.year) : '', m.rating > 0 ? `★ ${m.rating.toFixed(1)}` : ''].filter(Boolean).join(' • ');
    card.innerHTML = `
      <div class="poster-art">
        <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async" />
        <div class="media-poster-scrim"></div>
        ${isCurrent ? `<div class="media-badge-row"><span class="media-badge">Watching</span></div>` : ''}
        <div class="media-overlay-info">
          <div class="media-title">${escapeHtml(m.title)}</div>
          <div class="media-meta">${escapeHtml(meta)}</div>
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
    card.addEventListener('click', () => {
      if (!isCurrent) {
        openMediaDetailPage(m);
      }
    });
    row.appendChild(card);
  }

  section.appendChild(row);
  slot.innerHTML = '';
  slot.appendChild(section);
}

function renderEpisodesSection(
  slot: HTMLElement,
  show: DiscoveryMedia,
  seasons: SeasonSummary[],
  initialSeason: number,
  upNextEpisode: number,
  seq: number,
  onSeasonChange: (seasonNum: number) => void
): void {
  let selectedSeason = initialSeason;
  let sortAsc = true;
  let searchQuery = '';
  let loadedEpisodes: TVEpisode[] = [];
  const totalSeasons = Math.max(1, seasons.length);

  slot.innerHTML = `
    <section class="mdp-section">
      <div class="mdp-episodes-header">
        <h2 class="row-title">Episodes</h2>
        <div class="mdp-episodes-controls" data-focus-group="mdp-ep-controls" data-focus-axis="horizontal">
          ${seasons.length > 0 ? `
            <select id="mdp-season-select" class="mdp-season-select" data-focusable="true" data-focus-subtle="true" aria-label="Select season">
              ${seasons.map((s) => {
                const label = s.name && s.name.trim() ? s.name : `Season ${s.seasonNumber}`;
                return `<option value="${s.seasonNumber}" ${s.seasonNumber === selectedSeason ? 'selected' : ''}>${escapeHtml(label)}</option>`;
              }).join('')}
            </select>
          ` : ''}
          <div class="mdp-ep-search-wrap">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
            <input id="mdp-ep-search" class="mdp-ep-search" type="text" placeholder="Search" data-focusable="true" data-focus-subtle="true" />
          </div>
          <button type="button" class="mdp-sort-btn" id="mdp-ep-sort" data-focusable="true" data-focus-subtle="true" title="Toggle sort order" aria-label="Toggle sort order">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 4v16"/><path d="M3 8l4-4 4 4"/><path d="M17 20V4"/><path d="M13 16l4 4 4-4"/></svg>
          </button>
        </div>
      </div>

      <div class="mdp-episodes-panel" id="mdp-episodes-panel" data-focus-group="mdp-episodes-list" data-focus-axis="vertical">
        <div class="mdp-episodes-loading">Loading episodes...</div>
      </div>
    </section>
  `;

  const panel = slot.querySelector<HTMLElement>('#mdp-episodes-panel')!;
  const fallbackStill = show.backdropUrl || show.posterUrl || placeholderArt(show.title, 'tv');

  const drawEpisodes = () => {
    const q = searchQuery.trim().toLowerCase();
    let list = loadedEpisodes.filter((ep) => {
      if (!q) return true;
      return (
        ep.name.toLowerCase().includes(q) ||
        ep.overview.toLowerCase().includes(q) ||
        String(ep.episodeNumber).includes(q)
      );
    });
    if (!sortAsc) {
      list = [...list].reverse();
    }

    if (list.length === 0) {
      panel.innerHTML = `<div class="mdp-episodes-empty">${q ? `No episodes match "${escapeHtml(searchQuery)}"` : 'No episodes found for this season.'}</div>`;
      return;
    }

    panel.innerHTML = '';
    for (const ep of list) {
      const isUpNext = selectedSeason === initialSeason && ep.episodeNumber === upNextEpisode;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mdp-episode-row ${isUpNext ? 'is-up-next' : ''}`;
      btn.setAttribute('data-focusable', 'true');

      const metaParts: string[] = [];
      if (isUpNext) metaParts.push(`<span class="mdp-upnext-badge">Up next</span>`);
      if (ep.runtime && ep.runtime > 0) metaParts.push(`<span>${ep.runtime} min</span>`);
      if (ep.rating && ep.rating > 0) metaParts.push(`<span>★ ${ep.rating.toFixed(1)}</span>`);

      const epTitle = ep.name ? `${ep.episodeNumber}. ${ep.name}` : `Episode ${ep.episodeNumber}`;
      const stillSrc = ep.stillUrl || fallbackStill;

      btn.innerHTML = `
        <div class="mdp-episode-still">
          <img src="${escapeHtml(stillSrc)}" alt="${escapeHtml(epTitle)}" loading="lazy" decoding="async" />
          <div class="mdp-episode-play-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>
          </div>
        </div>
        <div class="mdp-episode-info">
          <div class="mdp-episode-title">${escapeHtml(epTitle)}</div>
          ${metaParts.length > 0 ? `<div class="mdp-episode-meta">${metaParts.join('')}</div>` : ''}
          ${ep.overview ? `<p class="mdp-episode-overview">${escapeHtml(ep.overview)}</p>` : ''}
        </div>
      `;

      const img = btn.querySelector('img');
      if (img) {
        img.onerror = () => {
          img.onerror = null;
          img.src = fallbackStill;
        };
      }

      btn.addEventListener('click', () => {
        openEmbedPlayer({
          mediaType: 'tv',
          tmdbId: show.tmdbId,
          title: show.title,
          subtitle: ep.name || undefined,
          backdropUrl: ep.stillUrl || show.backdropUrl || show.posterUrl,
          season: selectedSeason,
          episode: ep.episodeNumber,
          totalSeasons,
        });
      });

      panel.appendChild(btn);
    }
  };

  const loadSeason = (seasonNum: number) => {
    selectedSeason = seasonNum;
    onSeasonChange(seasonNum);
    panel.innerHTML = `<div class="mdp-episodes-loading">Loading Season ${seasonNum}...</div>`;

    void Backend.getTVSeasonEpisodes(show.tmdbId, seasonNum).then((res) => {
      if (seq !== detailSeq || !detailOpen || selectedSeason !== seasonNum) return;
      loadedEpisodes = Array.isArray(res.episodes) ? res.episodes : [];
      if (loadedEpisodes.length === 0) {
        const sMeta = seasons.find((s) => s.seasonNumber === seasonNum);
        const count = sMeta?.episodeCount || 0;
        if (count > 0) {
          loadedEpisodes = Array.from({ length: count }, (_, i) => ({
            episodeNumber: i + 1,
            seasonNumber: seasonNum,
            name: `Episode ${i + 1}`,
            overview: '',
          }));
        }
      }
      drawEpisodes();
    }).catch(() => {
      if (seq !== detailSeq || !detailOpen || selectedSeason !== seasonNum) return;
      // Graceful fallback if proxy doesn't have /tv/:id/season/:s enabled yet
      const sMeta = seasons.find((s) => s.seasonNumber === seasonNum);
      const count = sMeta?.episodeCount || 12;
      loadedEpisodes = Array.from({ length: count }, (_, i) => ({
        episodeNumber: i + 1,
        seasonNumber: seasonNum,
        name: `Episode ${i + 1}`,
        overview: '',
      }));
      drawEpisodes();
    });
  };

  slot.querySelector<HTMLSelectElement>('#mdp-season-select')?.addEventListener('change', (e) => {
    const val = Number((e.target as HTMLSelectElement).value);
    if (Number.isFinite(val)) loadSeason(val);
  });
  slot.querySelector<HTMLInputElement>('#mdp-ep-search')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    drawEpisodes();
  });
  slot.querySelector<HTMLButtonElement>('#mdp-ep-sort')?.addEventListener('click', () => {
    sortAsc = !sortAsc;
    drawEpisodes();
  });

  loadSeason(selectedSeason);
}

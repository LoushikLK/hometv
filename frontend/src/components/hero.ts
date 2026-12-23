// HomeTV Cinematic Hero Banner Carousel Component (TypeScript)
import { createCinematicBackdrop, setAmbientMood, type ArtworkScene } from '../services/artwork';
import { isDialogOpen } from './dialog';

export interface FeaturedItem {
  id: string;
  title: string;
  category: string;
  meta: string;
  description: string;
  primaryLabel?: string;
  accent?: string;
  secondary?: string;
  scene?: ArtworkScene;
  targetAppId?: string;
  year?: string;
  duration?: string;
  quality?: string;
  rating?: string;
  genres?: string[];
  sourceLabel?: string;
}

const AUTO_ADVANCE_MS = 9000;
let activeTimer: number | null = null;

export function stopHeroAutoplay(): void {
  if (activeTimer !== null) {
    window.clearInterval(activeTimer);
    activeTimer = null;
  }
}

export function createHeroCarousel({
  slides,
  onWatchNow,
  onMoreInfo,
}: {
  slides: FeaturedItem[];
  onWatchNow: (item: FeaturedItem) => void;
  onMoreInfo: (item: FeaturedItem) => void;
}): HTMLElement {
  stopHeroAutoplay();

  const items = slides.length > 0 ? slides : [];
  let currentIndex = 0;
  let paused = false;

  const section = document.createElement('section');
  section.className = 'hero-section';
  section.setAttribute('aria-label', 'Featured Banner Carousel');
  section.setAttribute('aria-roledescription', 'carousel');

  if (items.length === 0) return section;

  // Artwork backdrop container (two stacked layers for silky cross-fade)
  const backdropWrap = document.createElement('div');
  backdropWrap.className = 'hero-backdrop-wrap';
  backdropWrap.setAttribute('aria-hidden', 'true');

  const artLayerA = document.createElement('img');
  artLayerA.className = 'hero-artwork is-active';
  artLayerA.alt = '';
  artLayerA.decoding = 'async';

  const artLayerB = document.createElement('img');
  artLayerB.className = 'hero-artwork';
  artLayerB.alt = '';
  artLayerB.decoding = 'async';

  backdropWrap.appendChild(artLayerA);
  backdropWrap.appendChild(artLayerB);
  section.appendChild(backdropWrap);

  let activeLayer: HTMLImageElement = artLayerA;
  let idleLayer: HTMLImageElement = artLayerB;

  const scrim = document.createElement('div');
  scrim.className = 'hero-scrim';
  scrim.setAttribute('aria-hidden', 'true');
  section.appendChild(scrim);

  const content = document.createElement('div');
  content.className = 'hero-content';
  content.innerHTML = `
    <div class="hero-badge-row" id="hero-badge-row"></div>
    <h1 class="hero-title" id="hero-title"></h1>
    <p class="hero-description" id="hero-description"></p>
    <div class="hero-genre-row" id="hero-genre-row"></div>
    <div class="hero-actions" data-focus-group="hero-actions" data-focus-axis="horizontal">
      <button type="button" class="btn-primary" data-hero-action="watch" data-focusable="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
        <span id="hero-watch-label">Watch Now</span>
      </button>
      <button type="button" class="btn-secondary glass-pill" data-hero-action="info" data-focusable="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"/>
          <path d="M12 16v-4"/>
          <path d="M12 8h.01"/>
        </svg>
        <span>More Info</span>
      </button>
    </div>
  `;
  section.appendChild(content);

  // Slide indicators (remote-first: users can focus and click/OK or press arrows)
  const indicators = document.createElement('div');
  indicators.className = 'hero-indicators';
  indicators.setAttribute('role', 'tablist');
  indicators.setAttribute('aria-label', 'Featured slides');
  if (items.length > 1) {
    indicators.setAttribute('data-focus-group', 'hero-actions');
    items.forEach((item, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `hero-dot ${idx === 0 ? 'active' : ''}`;
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `Slide ${idx + 1}: ${item.title}`);
      dot.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
      dot.setAttribute('data-slide-idx', String(idx));
      dot.setAttribute('data-focusable', 'true');
      dot.setAttribute('data-focus-subtle', 'true');
      dot.innerHTML = `<span class="hero-dot-fill"></span>`;
      dot.addEventListener('click', () => {
        showSlide(idx, true);
        restartAutoplay();
      });
      indicators.appendChild(dot);
    });
    section.appendChild(indicators);
  }

  const badgeRow = content.querySelector<HTMLElement>('#hero-badge-row');
  const titleEl = content.querySelector<HTMLElement>('#hero-title');
  const descEl = content.querySelector<HTMLElement>('#hero-description');
  const genreRow = content.querySelector<HTMLElement>('#hero-genre-row');
  const watchLabelEl = content.querySelector<HTMLElement>('#hero-watch-label');

  function renderSlideContent(item: FeaturedItem, animate: boolean): void {
    const backdropSrc = createCinematicBackdrop(
      item.title,
      item.accent || '#78AFFF',
      item.secondary || '#17233D',
      item.scene || 'cosmos'
    );

    if (animate) {
      idleLayer.src = backdropSrc;
      idleLayer.classList.remove('is-active');
      void idleLayer.offsetWidth;
      idleLayer.classList.add('is-active');
      activeLayer.classList.remove('is-active');
      const prev = activeLayer;
      activeLayer = idleLayer;
      idleLayer = prev;

      content.classList.remove('is-switching');
      void content.offsetWidth;
      content.classList.add('is-switching');
    } else {
      activeLayer.src = backdropSrc;
      activeLayer.classList.add('is-active');
      idleLayer.classList.remove('is-active');
    }

    setAmbientMood(item.accent || '#78AFFF', item.secondary || '#151C2E');

    section.style.setProperty('--hero-accent', item.accent || '#78AFFF');

    if (badgeRow) {
      const pills: string[] = [];
      pills.push(`<span class="hero-category">${escapeHtml(item.category)}</span>`);
      if (item.quality) pills.push(`<span class="hero-pill-meta">${escapeHtml(item.quality)}</span>`);
      if (item.rating) pills.push(`<span class="hero-pill-meta hero-pill-rating">★ ${escapeHtml(item.rating)}</span>`);
      const trail: string[] = [];
      if (item.year) trail.push(item.year);
      if (item.duration) trail.push(item.duration);
      if (trail.length === 0 && item.meta) trail.push(item.meta);
      if (trail.length > 0) {
        pills.push(`<span class="hero-meta">${escapeHtml(trail.join(' • '))}</span>`);
      }
      badgeRow.innerHTML = pills.join('');
    }

    if (titleEl) titleEl.textContent = item.title;
    if (descEl) descEl.textContent = item.description;
    if (watchLabelEl) watchLabelEl.textContent = item.primaryLabel || 'Watch Now';

    if (genreRow) {
      const genres = item.genres || [];
      genreRow.innerHTML = genres
        .map((g) => `<span class="hero-genre-chip">${escapeHtml(g)}</span>`)
        .join('');
      genreRow.style.display = genres.length > 0 ? 'flex' : 'none';
    }

    indicators.querySelectorAll<HTMLButtonElement>('.hero-dot').forEach((dot, idx) => {
      const isActive = idx === currentIndex;
      dot.classList.toggle('active', isActive);
      dot.setAttribute('aria-selected', isActive ? 'true' : 'false');
      const fill = dot.querySelector<HTMLElement>('.hero-dot-fill');
      if (fill && isActive) {
        fill.style.animation = 'none';
        void fill.offsetWidth;
        fill.style.animation = '';
      }
    });
  }

  function showSlide(index: number, animate = true): void {
    const next = (index + items.length) % items.length;
    if (next === currentIndex && animate) return;
    currentIndex = next;
    renderSlideContent(items[currentIndex], animate);
  }

  function canAutoAdvance(): boolean {
    if (items.length <= 1) return false;
    if (paused) return false;
    if (isDialogOpen()) return false;
    if (document.body.classList.contains('low-effects')) return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    if (document.visibilityState === 'hidden') return false;
    if (!document.contains(section)) {
      stopHeroAutoplay();
      return false;
    }
    return true;
  }

  function restartAutoplay(): void {
    stopHeroAutoplay();
    if (items.length <= 1) return;
    activeTimer = window.setInterval(() => {
      if (canAutoAdvance()) {
        showSlide(currentIndex + 1, true);
      }
    }, AUTO_ADVANCE_MS);
  }

  section.querySelector('[data-hero-action="watch"]')?.addEventListener('click', () => {
    onWatchNow(items[currentIndex]);
  });
  section.querySelector('[data-hero-action="info"]')?.addEventListener('click', () => {
    onMoreInfo(items[currentIndex]);
  });

  // Pause autoplay gracefully on focus/hover inside hero
  const updatePause = () => {
    const hasFocus = section.contains(document.activeElement);
    paused = hasFocus;
    section.classList.toggle('is-paused', paused);
  };
  section.addEventListener('focusin', updatePause);
  section.addEventListener('focusout', () => setTimeout(updatePause, 20));
  section.addEventListener('pointerenter', () => {
    paused = true;
    section.classList.add('is-paused');
  });
  section.addEventListener('pointerleave', () => {
    updatePause();
  });

  // Render first slide immediately
  renderSlideContent(items[0], false);
  restartAutoplay();

  return section;
}

// Backward-compatible single-item helper
export function createHeroSection({
  featured,
  onWatchNow,
  onMoreInfo,
}: {
  featured: FeaturedItem;
  onWatchNow: (item: FeaturedItem) => void;
  onMoreInfo: (item: FeaturedItem) => void;
}): HTMLElement {
  return createHeroCarousel({ slides: [featured], onWatchNow, onMoreInfo });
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

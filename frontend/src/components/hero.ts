// HomeTV Featured Content Hero Component (TypeScript)
import { createPlaceholderBackdrop } from '../services/artwork';

export interface FeaturedItem {
  id: string;
  title: string;
  category: string;
  meta: string;
  description: string;
  primaryLabel?: string;
  accent?: string;
  secondary?: string;
  targetAppId?: string;
}

export function createHeroSection({
  featured,
  onWatchNow,
  onMoreInfo,
}: {
  featured: FeaturedItem;
  onWatchNow: (item: FeaturedItem) => void;
  onMoreInfo: (item: FeaturedItem) => void;
}): HTMLElement {
  const section = document.createElement('section');
  section.className = 'hero-section';
  section.setAttribute('aria-label', 'Featured');

  const backdropSrc = createPlaceholderBackdrop(
    featured.title,
    featured.accent || '#78AFFF',
    featured.secondary || '#17233D'
  );

  section.innerHTML = `
    <img class="hero-artwork" src="${backdropSrc}" alt="" decoding="async" />
    <div class="hero-scrim" aria-hidden="true"></div>
    <div class="hero-content">
      <div class="hero-badge-row">
        <span class="hero-category">${escapeHtml(featured.category)}</span>
        <span class="hero-meta">${escapeHtml(featured.meta)}</span>
      </div>
      <h1 class="hero-title">${escapeHtml(featured.title)}</h1>
      <p class="hero-description">${escapeHtml(featured.description)}</p>
      <div class="hero-actions" data-focus-group="hero-actions" data-focus-axis="horizontal">
        <button type="button" class="btn-primary" data-hero-action="watch" data-focusable="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
          <span>${escapeHtml(featured.primaryLabel || 'Watch Now')}</span>
        </button>
        <button type="button" class="btn-secondary glass-pill" data-hero-action="info" data-focusable="true">
          <span>More Info</span>
        </button>
      </div>
    </div>
  `;

  section.querySelector('[data-hero-action="watch"]')?.addEventListener('click', () => onWatchNow(featured));
  section.querySelector('[data-hero-action="info"]')?.addEventListener('click', () => onMoreInfo(featured));

  return section;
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

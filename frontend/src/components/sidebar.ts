// HomeTV OS Collapsible Vertical Sidebar (10 Primary Destinations)
import { getHomeTVLogoSVG } from '../services/artwork';
import type { RouteId } from '../types';

export interface SidebarItem {
  id: RouteId;
  label: string;
  icon: string;
}

export const SIDEBAR_ITEMS: SidebarItem[] = [
  {
    id: 'home',
    label: 'Home',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/></svg>`,
  },
  {
    id: 'tv',
    label: 'Live TV',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="14" rx="2.5"/><path d="M8 2.5l4 3.5 4-3.5"/><circle cx="7" cy="13" r="1.4" fill="currentColor" stroke="none"/><path d="M11 11h6M11 15h4"/></svg>`,
  },
  {
    id: 'movies',
    label: 'Movies',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4"/></svg>`,
  },
  {
    id: 'shows',
    label: 'TV Shows',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="13" rx="2.5"/><path d="M8 20.5h8"/><polygon points="10,8.5 15,11 10,13.5" fill="currentColor" stroke="none"/></svg>`,
  },
  {
    id: 'music',
    label: 'Music',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>`,
  },
  {
    id: 'photos',
    label: 'Photos',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5.5-5.5L5 20"/></svg>`,
  },
  {
    id: 'sources',
    label: 'Sources',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.66 3.58 3 8 3s8-1.34 8-3v-13"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/></svg>`,
  },
  {
    id: 'apps',
    label: 'Applications',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>`,
  },
  {
    id: 'search',
    label: 'Search',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>`,
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"/></svg>`,
  },
];

export function renderSidebar(
  container: HTMLElement | null,
  {
    activeRoute,
    onNavigate,
  }: {
    activeRoute: RouteId;
    onNavigate: (route: RouteId) => void;
  }
): void {
  if (!container) return;

  container.innerHTML = `
    <nav class="os-sidebar" data-focus-group="sidebar" data-focus-axis="vertical" aria-label="OS Navigation">
      <div class="sidebar-brand">
        <div class="sidebar-brand-icon">${getHomeTVLogoSVG()}</div>
        <span class="sidebar-brand-text">HomeTV</span>
      </div>
      <div class="sidebar-list">
        ${SIDEBAR_ITEMS.map((item) => `
          <button
            type="button"
            class="sidebar-item ${activeRoute === item.id ? 'active' : ''}"
            data-sidebar-route="${item.id}"
            data-focusable="true"
            data-focus-subtle="true"
            aria-current="${activeRoute === item.id ? 'page' : 'false'}"
            title="${item.label}"
          >
            <span class="sidebar-icon" aria-hidden="true">${item.icon}</span>
            <span class="sidebar-label">${item.label}</span>
            <span class="sidebar-active-bar" aria-hidden="true"></span>
          </button>
        `).join('')}
      </div>
    </nav>
  `;

  const syncExpanded = () => {
    const focused = container.contains(document.activeElement);
    container.classList.toggle('expanded', focused);
  };

  container.addEventListener('focusin', syncExpanded);
  container.addEventListener('focusout', () => setTimeout(syncExpanded, 25));
  container.addEventListener('pointerenter', () => container.classList.add('expanded'));
  container.addEventListener('pointerleave', syncExpanded);

  container.querySelectorAll<HTMLButtonElement>('[data-sidebar-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const route = btn.getAttribute('data-sidebar-route') as RouteId | null;
      if (route) {
        container.classList.remove('expanded');
        onNavigate(route);
      }
    });
  });
}

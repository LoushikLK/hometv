// HomeTV OS Minimal Top Status Bar
import type { HomeTVState, RouteId, StatusOverlayKind, UserProfile } from '../types';

export interface NavbarProps {
  activeRoute: RouteId;
  activeProfile: UserProfile;
  status: HomeTVState['status'];
  onNavigate: (route: RouteId) => void;
  onOpenStatusOverlay: (kind: StatusOverlayKind) => void;
  onOpenProfileMenu: () => void;
}

const ROUTE_TITLES: Record<RouteId, string> = {
  home: 'Home',
  tv: 'Live TV',
  movies: 'Movies',
  shows: 'TV Shows',
  music: 'Music',
  photos: 'Photos',
  sources: 'Sources',
  apps: 'Applications',
  search: 'Search',
  settings: 'Settings',
};

export function renderNavbar(
  container: HTMLElement | null,
  { activeRoute, activeProfile, status, onNavigate, onOpenStatusOverlay, onOpenProfileMenu }: NavbarProps
): void {
  if (!container) return;

  const net = status?.system?.network;
  const netConnected = Boolean(net?.connected);

  container.innerHTML = `
    <div class="os-topbar" data-focus-group="top-bar" data-focus-axis="horizontal">
      <div class="topbar-left">
        <span class="topbar-route-title">${ROUTE_TITLES[activeRoute] || 'HomeTV'}</span>
      </div>

      <div class="topbar-right">
        <div class="topbar-weather" title="Weather Placeholder">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2.5v2M12 19.5v2M4.5 12h2M17.5 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>
          </svg>
          <span>24°C</span>
        </div>

        <button type="button" class="topbar-chip" data-status-action="wifi" data-focusable="true" data-focus-subtle="true" title="Network Status">
          <span class="status-dot ${netConnected ? 'on' : ''}"></span>
          <span>${netConnected ? (net?.ssid || net?.type || 'Online') : 'Offline'}</span>
        </button>

        <button type="button" class="topbar-icon-btn" data-topbar-route="settings" data-focusable="true" data-focus-subtle="true" aria-label="Settings" title="Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"/>
          </svg>
        </button>

        <div class="topbar-datetime">
          <span class="topbar-time" id="nav-clock-text">${formatTime()}</span>
          <span class="topbar-date" id="nav-date-text">${formatDate()}</span>
        </div>

        <button type="button" class="topbar-avatar" data-status-action="profile" data-focusable="true" data-focus-subtle="true" aria-label="User Profile & Power" title="${activeProfile.name}" style="--avatar-color:${activeProfile.color}">
          <span>${activeProfile.initials}</span>
        </button>
      </div>
    </div>
  `;

  container.querySelector<HTMLButtonElement>('[data-topbar-route="settings"]')?.addEventListener('click', () => {
    onNavigate('settings');
  });

  container.querySelector<HTMLButtonElement>('[data-status-action="wifi"]')?.addEventListener('click', () => {
    onOpenStatusOverlay('wifi');
  });

  container.querySelector<HTMLButtonElement>('[data-status-action="profile"]')?.addEventListener('click', () => {
    onOpenProfileMenu();
  });
}

export function updateNavbarClock(): void {
  const timeEl = document.getElementById('nav-clock-text');
  const dateEl = document.getElementById('nav-date-text');
  if (timeEl) timeEl.textContent = formatTime();
  if (dateEl) dateEl.textContent = formatDate();
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(): string {
  return new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

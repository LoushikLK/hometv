// HomeTV Floating Glass Top Navigation Bar (TypeScript)
import { getHomeTVLogoSVG } from '../services/artwork';
import type { HomeTVState, RouteId, StatusOverlayKind } from '../types';

const NAV_TABS: Array<{ id: RouteId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'shows', label: 'Shows' },
  { id: 'apps', label: 'Apps' },
  { id: 'library', label: 'Library' },
  { id: 'settings', label: 'Settings' },
];

export interface NavbarProps {
  activeRoute: RouteId;
  status: HomeTVState['status'];
  onNavigate: (route: RouteId) => void;
  onOpenStatusOverlay: (kind: StatusOverlayKind) => void;
  onOpenPowerMenu: () => void;
}

export function renderNavbar(
  container: HTMLElement | null,
  { activeRoute, status, onNavigate, onOpenStatusOverlay, onOpenPowerMenu }: NavbarProps
): void {
  if (!container) return;

  const net = status?.system?.network;
  const bt = status?.bluetooth;
  const audio = status?.audio;

  const netConnected = Boolean(net?.connected);
  const btPowered = Boolean(bt?.powered);
  const btConnectedCount = Array.isArray(bt?.devices) ? bt.devices.filter((d) => d.connected).length : 0;
  const volLabel = audio?.muted ? 'Muted' : `${audio?.volume ?? '--'}%`;

  container.innerHTML = `
    <nav class="top-nav glass-surface" aria-label="Primary Navigation" data-focus-group="top-nav" data-focus-axis="horizontal">
      <div class="nav-left">
        <div class="brand-mark" aria-label="HomeTV">
          <div class="brand-icon">${getHomeTVLogoSVG()}</div>
          <span class="brand-name">HomeTV</span>
        </div>
        <div class="nav-links" role="tablist">
          ${NAV_TABS.map((t) => `
            <button
              type="button"
              role="tab"
              aria-selected="${activeRoute === t.id}"
              class="nav-tab ${activeRoute === t.id ? 'active' : ''}"
              data-route="${t.id}"
              data-focusable="true"
              data-focus-subtle="true"
            >${t.label}</button>
          `).join('')}
        </div>
      </div>

      <div class="nav-right">
        <button type="button" class="status-chip glass-pill" data-status-action="wifi" data-focusable="true" data-focus-subtle="true" title="Network Status">
          <span class="status-dot ${netConnected ? 'on' : ''}"></span>
          <span>${netConnected ? (net?.ssid || net?.type || 'Online') : 'Offline'}</span>
        </button>

        <button type="button" class="status-chip glass-pill" data-status-action="bluetooth" data-focusable="true" data-focus-subtle="true" title="Bluetooth Status">
          <span class="status-dot ${btConnectedCount > 0 ? 'on' : (btPowered ? 'warn' : '')}"></span>
          <span>BT ${btConnectedCount > 0 ? btConnectedCount : (btPowered ? 'On' : 'Off')}</span>
        </button>

        <button type="button" class="status-chip glass-pill" data-status-action="audio" data-focusable="true" data-focus-subtle="true" title="Audio Volume">
          <span>Vol ${volLabel}</span>
        </button>

        <span class="nav-clock" id="nav-clock-text">${formatTime()}</span>

        <button type="button" class="profile-btn" data-status-action="power" data-focusable="true" data-focus-subtle="true" aria-label="Profile & Power Menu" title="Profile & Power">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 2v10" />
            <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
          </svg>
        </button>
      </div>
    </nav>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const route = btn.getAttribute('data-route') as RouteId | null;
      if (route) onNavigate(route);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-status-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.getAttribute('data-status-action');
      if (action === 'power') {
        onOpenPowerMenu();
      } else if (action === 'wifi' || action === 'bluetooth' || action === 'audio') {
        onOpenStatusOverlay(action);
      }
    });
  });
}

export function updateNavbarClock(): void {
  const el = document.getElementById('nav-clock-text');
  if (el) el.textContent = formatTime();
}

function formatTime(): string {
  const now = new Date();
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

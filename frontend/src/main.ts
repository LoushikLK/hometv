// HomeTV OS Application Entry Point (TypeScript)
import { Backend, subscribeAppExited, subscribeFileOpProgress, subscribeNativePlayerState } from './services/backend';
import { setRuntimeBingeBaseUrl } from './services/binge';
import { nav, type NavAction } from './services/navigation';
import { renderSidebar } from './components/sidebar';
import { renderNavbar, updateNavbarClock } from './components/navbar';
import { closeDialog, isDialogOpen, openDialog, showConfirmDialog, showErrorDialog, showLaunchingDialog } from './components/dialog';
import { closePlayer, dispatchPlayerMediaKey, handlePlayerBack, isPlayerOpen } from './components/player';
import { closeImageViewer, isImageViewerOpen } from './components/image_viewer';
import { showToast } from './components/toast';
import { stopHeroAutoplay } from './components/hero';
import { stopDiscoveryHeroTimer } from './components/discovery';
import { renderHomeView } from './views/home';
import { renderTVView } from './views/tv';
import { renderMoviesView, renderShowsView } from './views/library';
import { renderMusicView, renderPhotosView } from './views/media';
import { cleanupSourcesContext, renderSourcesView, sourcesGoBack } from './views/sources';
import { renderCategoryView } from './views/category';
import { renderSearchView } from './views/search';
import { renderSettingsView } from './views/settings';
import { closeMediaDetailPage, isMediaDetailPageOpen } from './views/detail';
import { USER_PROFILES } from './data/catalog';
import type { AppEntry, HomeTVSettings, HomeTVState, RouteId, StatusOverlayKind } from './types';

const DEFAULT_SETTINGS: HomeTVSettings = {
  display: {
    lowEffects: false,
    safeAreaPercent: 4,
  },
  personalization: {
    showPlaceholderRows: true,
  },
  remoteKeyMap: {},
};

const state: HomeTVState = {
  route: 'home',
  apps: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  activeProfile: USER_PROFILES[0],
  status: {
    system: null,
    bluetooth: null,
    audio: null,
    remote: null,
  },
};

const sidebarContainer = (): HTMLElement | null => document.getElementById('sidebar-container');
const navContainer = (): HTMLElement | null => document.getElementById('top-nav-container');
const viewport = (): HTMLElement | null => document.getElementById('main-viewport');

async function init(): Promise<void> {
  try {
    const saved = await Backend.getHomeTVSettings();
    if (saved) {
      state.settings = mergeSettings(DEFAULT_SETTINGS, saved);
    }
  } catch (err) {
    console.warn('Could not load saved settings, using defaults:', err);
  }

  try {
    const discCfg = await Backend.getDiscoverySettings();
    if (discCfg?.bingeBaseUrl) {
      setRuntimeBingeBaseUrl(discCfg.bingeBaseUrl);
    }
  } catch {
    // Fallback to VITE_BINGE_BASE_URL or default when previewing without backend
  }

  applySettings(state.settings);

  nav.init({
    onBack: handleBackAction,
    onHome: () => navigateTo('home'),
    onVolumeKey: handleVolumeKey,
    onMediaKey: handleMediaKey,
  });

  subscribeAppExited((payload) => {
    closeDialog();
    if (payload && payload.error) {
      showErrorDialog('Application Closed with Error', payload.error);
    } else if (payload && payload.name) {
      showToast(`Returned from ${payload.name}`, { type: 'success' });
    }
    nav.restoreFocus();
  });

  subscribeFileOpProgress((p) => {
    if (p.total > 0 && p.done < p.total && p.current) {
      showToast(`${p.op.toUpperCase()} ${p.done + 1}/${p.total}: ${p.current}`);
    }
  });

  subscribeNativePlayerState((ev) => {
    if (ev.state === 'exited') {
      if (ev.error) {
        showToast(`${ev.player.toUpperCase()} closed (${ev.error})`, { type: 'error' });
      } else {
        showToast(`Returned from ${ev.player.toUpperCase()}`);
      }
      nav.restoreFocus();
    }
  });

  await refreshAllData();
  renderCurrentView({ focusTarget: 'main' });

  const vp = viewport();
  if (vp) {
    vp.addEventListener('scroll', () => {
      navContainer()?.classList.toggle('scrolled', vp.scrollTop > 28);
    }, { passive: true });
  }

  setInterval(updateNavbarClock, 15000);
}

function mergeSettings(base: HomeTVSettings, incoming: Partial<HomeTVSettings>): HomeTVSettings {
  return {
    display: { ...base.display, ...(incoming.display || {}) },
    personalization: { ...base.personalization, ...(incoming.personalization || {}) },
    remoteKeyMap: { ...(base.remoteKeyMap || {}), ...(incoming.remoteKeyMap || {}) },
  };
}

function applySettings(settings: HomeTVSettings): void {
  document.body.classList.toggle('low-effects', Boolean(settings?.display?.lowEffects));
  if (settings?.remoteKeyMap) {
    nav.setKeymap(settings.remoteKeyMap);
  }
}

async function refreshAllData(): Promise<void> {
  const [appsRes, sysRes, btRes, audioRes, remoteRes] = await Promise.allSettled([
    Backend.getInstalledApps(),
    Backend.getSystemStatus(),
    Backend.getBluetoothStatus(),
    Backend.getAudioStatus(),
    Backend.getRemoteStatus(),
  ]);

  if (appsRes.status === 'fulfilled' && Array.isArray(appsRes.value)) {
    state.apps = appsRes.value;
  }
  if (sysRes.status === 'fulfilled') state.status.system = sysRes.value;
  if (btRes.status === 'fulfilled') state.status.bluetooth = btRes.value;
  if (audioRes.status === 'fulfilled') state.status.audio = audioRes.value;
  if (remoteRes.status === 'fulfilled') state.status.remote = remoteRes.value;

  renderChrome();
}

function renderChrome(): void {
  renderSidebar(sidebarContainer(), {
    activeRoute: state.route,
    onNavigate: navigateTo,
  });

  renderNavbar(navContainer(), {
    activeRoute: state.route,
    activeProfile: state.activeProfile,
    status: state.status,
    onNavigate: navigateTo,
    onOpenStatusOverlay: openStatusOverlay,
    onOpenProfileMenu: openProfileMenu,
  });
}

function navigateTo(route: RouteId): void {
  if (isPlayerOpen()) closePlayer();
  if (isImageViewerOpen()) closeImageViewer();
  if (isMediaDetailPageOpen()) closeMediaDetailPage();
  if (isDialogOpen()) closeDialog();
  if (state.route === 'sources' && route !== 'sources') {
    cleanupSourcesContext();
  }
  nav.setRawKeyListener(null);
  state.route = route;
  renderChrome();
  renderCurrentView({ focusTarget: 'main' });
}

function renderCurrentView({ focusTarget = 'main' }: { focusTarget?: 'main' | 'none' } = {}): void {
  const vp = viewport();
  if (!vp) return;

  if (state.route !== 'home') {
    stopHeroAutoplay();
    stopDiscoveryHeroTimer();
  }

  switch (state.route) {
    case 'home':
      renderHomeView(vp, { apps: state.apps, onLaunchApp: handleLaunchApp, onNavigate: navigateTo });
      break;
    case 'tv':
      void renderTVView(vp, {
        onLaunchKodi: () => {
          const kodi = state.apps.find((a) => a.id === 'kodi');
          if (kodi) void handleLaunchApp(kodi);
          else showErrorDialog('Kodi Not Available', 'Install Kodi on Linux with: sudo apt install kodi');
        },
      });
      break;
    case 'movies':
      renderMoviesView(vp, { apps: state.apps, onLaunchApp: handleLaunchApp });
      break;
    case 'shows':
      renderShowsView(vp);
      break;
    case 'music':
      void renderMusicView(vp, {
        onOpenSources: () => navigateTo('sources'),
      });
      break;
    case 'photos':
      void renderPhotosView(vp, {
        slideshowSeconds: state.settings.fileManager?.slideshowSeconds ?? 6,
        onOpenSources: () => navigateTo('sources'),
      });
      break;
    case 'sources':
      void renderSourcesView(vp, {
        settings: state.settings,
        onSaveResume: (path, sec) => {
          state.settings.resumePositions = { ...(state.settings.resumePositions || {}), [path]: Math.floor(sec) };
          void Backend.saveHomeTVSettings(state.settings).catch(() => {});
        },
        onLaunchKodi: () => {
          const kodi = state.apps.find((a) => a.id === 'kodi');
          if (kodi) void handleLaunchApp(kodi);
          else showErrorDialog('Kodi Not Available', 'Install Kodi on Linux with: sudo apt install kodi');
        },
      });
      break;
    case 'apps':
      renderCategoryView(vp, { route: 'apps', apps: state.apps, onLaunchApp: handleLaunchApp });
      break;
    case 'search':
      renderSearchView(vp, { apps: state.apps, onLaunchApp: handleLaunchApp, onNavigate: navigateTo });
      break;
    case 'settings':
      renderSettingsView(vp, state, {
        onSettingsChanged: async (next) => {
          state.settings = await Backend.saveHomeTVSettings(next);
          applySettings(state.settings);
          showToast('Settings saved', { type: 'success' });
        },
        onRefreshStatus: async () => {
          await refreshAllData();
          renderCurrentView({ focusTarget: 'main' });
          showToast('Status refreshed');
        },
        onLaunchApp: handleLaunchApp,
      });
      break;
  }

  vp.scrollTop = 0;
  navContainer()?.classList.remove('scrolled');

  if (focusTarget === 'main') {
    if (!nav.focusFirst(vp)) {
      const sb = sidebarContainer();
      if (sb) nav.focusFirst(sb);
    }
  }
}

async function handleLaunchApp(app: AppEntry): Promise<void> {
  if (!app) return;
  if (app.id === 'settings') {
    navigateTo('settings');
    return;
  }
  if (!app.installed) {
    showErrorDialog(
      `${app.name} is Not Installed`,
      `${app.name} could not be found on this system.`,
      app.id === 'kodi'
        ? 'Install Kodi on Debian/Ubuntu with: sudo apt install kodi'
        : 'Install Chromium on Debian/Ubuntu with: sudo apt install chromium'
    );
    return;
  }

  showLaunchingDialog(
    app.name,
    app.kind === 'chromium' ? `Opening ${app.url} in full-screen Chromium...` : 'Starting full-screen media experience...'
  );

  try {
    if (app.id === 'kodi') {
      await Backend.launchKodi();
    } else if (app.kind === 'chromium' && app.url) {
      await Backend.launchChromium(app.url);
    } else {
      await Backend.launchApp(app.id);
    }
  } catch (err) {
    closeDialog();
    showErrorDialog(`Failed to Launch ${app.name}`, err instanceof Error ? err.message : String(err));
  }
}

function handleBackAction(): void {
  if (isDialogOpen()) {
    closeDialog();
    return;
  }
  if (isImageViewerOpen()) {
    closeImageViewer();
    return;
  }
  if (isPlayerOpen()) {
    handlePlayerBack();
    return;
  }
  if (isMediaDetailPageOpen()) {
    closeMediaDetailPage();
    return;
  }
  if (state.route === 'sources' && sourcesGoBack()) {
    return;
  }
  if (state.route !== 'home') {
    navigateTo('home');
  }
}

async function handleVolumeKey(action: NavAction): Promise<void> {
  try {
    if (action === 'volumeMute') {
      state.status.audio = await Backend.toggleMute();
      showToast(state.status.audio.muted ? 'Audio Muted' : `Volume ${state.status.audio.volume}%`);
    } else {
      const cur = state.status.audio?.volume ?? 50;
      const next = action === 'volumeUp' ? Math.min(100, cur + 5) : Math.max(0, cur - 5);
      state.status.audio = await Backend.setVolume(next);
      showToast(`Volume ${state.status.audio.volume}%`);
    }
    renderChrome();
  } catch (err) {
    showToast(`Audio unavailable: ${err instanceof Error ? err.message : String(err)}`, { type: 'error' });
  }
}

function handleMediaKey(action: NavAction): void {
  if (dispatchPlayerMediaKey(action)) {
    return;
  }
  showToast(`Media key received: ${action}`);
}

function openStatusOverlay(kind: StatusOverlayKind): void {
  if (kind === 'wifi') {
    const net = state.status.system?.network;
    const wrap = document.createElement('div');
    wrap.className = 'dialog-list';
    wrap.innerHTML = `
      <div class="dialog-list-item glass-card">
        <div>
          <div class="dialog-list-item-title">${net?.connected ? 'Connected' : 'Disconnected'}</div>
          <div class="dialog-list-item-sub">${net?.ssid || net?.interface || 'No active interface'} ${net?.ip ? `• ${net.ip}` : ''}</div>
        </div>
      </div>
    `;
    openDialog({
      title: 'Network Status',
      subtitle: 'Live Linux NetworkManager / interface status',
      bodyEl: wrap,
      actions: [
        { label: 'Network Settings', primary: true, onClick: () => navigateTo('settings') },
        { label: 'Close', primary: false },
      ],
    });
  }
}

function openProfileMenu(): void {
  const wrap = document.createElement('div');
  wrap.className = 'dialog-list';
  wrap.setAttribute('data-focus-group', 'profile-menu-list');
  wrap.setAttribute('data-focus-axis', 'vertical');

  for (const p of USER_PROFILES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dialog-list-item glass-card';
    btn.setAttribute('data-focusable', 'true');
    btn.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px;">
        <span class="topbar-avatar" style="--avatar-color:${p.color};pointer-events:none;"><span>${p.initials}</span></span>
        <div>
          <div class="dialog-list-item-title">${p.name}</div>
          <div class="dialog-list-item-sub">${p.role}</div>
        </div>
      </div>
      ${state.activeProfile.id === p.id ? '<span class="setting-value-pill on">Active</span>' : ''}
    `;
    btn.addEventListener('click', () => {
      state.activeProfile = p;
      renderChrome();
      closeDialog();
      showToast(`Switched profile to ${p.name}`, { type: 'success' });
    });
    wrap.appendChild(btn);
  }

  openDialog({
    title: 'Profiles & Power',
    subtitle: 'Switch household profile or manage power',
    bodyEl: wrap,
    actions: [
      { label: 'Power Menu', primary: false, closeOnClick: false, onClick: openPowerMenu },
      { label: 'Close', primary: true },
    ],
  });
}

function openPowerMenu(): void {
  const list = document.createElement('div');
  list.className = 'dialog-list';
  list.setAttribute('data-focus-group', 'power-menu-list');
  list.setAttribute('data-focus-axis', 'vertical');

  const items = [
    {
      title: 'Power Off',
      sub: 'Shut down the computer safely',
      action: () => showConfirmDialog({
        title: 'Confirm Power Off',
        message: 'Are you sure you want to shut down the system?',
        confirmLabel: 'Shut Down',
        onConfirm: () => void Backend.shutdownSystem(true).catch((e) => showErrorDialog('Shutdown Failed', String(e))),
      }),
    },
    {
      title: 'Reboot',
      sub: 'Restart the computer',
      action: () => showConfirmDialog({
        title: 'Confirm Reboot',
        message: 'Are you sure you want to restart the system?',
        confirmLabel: 'Reboot',
        onConfirm: () => void Backend.rebootSystem(true).catch((e) => showErrorDialog('Reboot Failed', String(e))),
      }),
    },
    {
      title: 'Exit to Desktop',
      sub: 'Close HomeTV and return to the Linux session',
      action: () => showConfirmDialog({
        title: 'Exit HomeTV?',
        message: 'Close HomeTV and return to the desktop environment?',
        confirmLabel: 'Exit',
        onConfirm: () => void Backend.exitToDesktop(true).catch((e) => showErrorDialog('Exit Failed', String(e))),
      }),
    },
  ];

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dialog-list-item glass-card';
    btn.setAttribute('data-focusable', 'true');
    btn.innerHTML = `<div><div class="dialog-list-item-title">${item.title}</div><div class="dialog-list-item-sub">${item.sub}</div></div>`;
    btn.addEventListener('click', item.action);
    list.appendChild(btn);
  }

  openDialog({
    title: 'Power & Session',
    subtitle: 'Select an action (confirmation required)',
    bodyEl: list,
    actions: [{ label: 'Cancel', primary: false }],
  });
}

window.addEventListener('DOMContentLoaded', () => {
  void init();
});

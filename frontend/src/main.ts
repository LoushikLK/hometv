// HomeTV Frontend Application Entry Point (TypeScript)
import { Backend, subscribeAppExited } from './services/backend';
import { nav, type NavAction } from './services/navigation';
import { renderNavbar, updateNavbarClock } from './components/navbar';
import { closeDialog, isDialogOpen, openDialog, showConfirmDialog, showErrorDialog, showLaunchingDialog } from './components/dialog';
import { showToast } from './components/toast';
import { renderHomeView } from './views/home';
import { renderCategoryView } from './views/category';
import { renderSettingsView } from './views/settings';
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
  status: {
    system: null,
    bluetooth: null,
    audio: null,
    remote: null,
  },
};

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

  await refreshAllData();
  renderCurrentView({ focusTarget: 'main' });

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

  renderTopBar();
}

function renderTopBar(): void {
  renderNavbar(navContainer(), {
    activeRoute: state.route,
    status: state.status,
    onNavigate: navigateTo,
    onOpenStatusOverlay: openStatusOverlay,
    onOpenPowerMenu: openPowerMenu,
  });
}

function navigateTo(route: RouteId): void {
  if (isDialogOpen()) closeDialog();
  nav.setRawKeyListener(null);
  state.route = route;
  renderTopBar();
  renderCurrentView({ focusTarget: 'main' });
}

function renderCurrentView({ focusTarget = 'main' }: { focusTarget?: 'main' | 'none' } = {}): void {
  const vp = viewport();
  if (!vp) return;

  if (state.route === 'home') {
    renderHomeView(vp, {
      apps: state.apps,
      settings: state.settings,
      onLaunchApp: handleLaunchApp,
    });
  } else if (state.route === 'settings') {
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
  } else {
    renderCategoryView(vp, {
      route: state.route,
      apps: state.apps,
      onLaunchApp: handleLaunchApp,
    });
  }

  vp.scrollTop = 0;

  if (focusTarget === 'main') {
    if (!nav.focusFirst(vp)) {
      const nc = navContainer();
      if (nc) nav.focusFirst(nc);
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
    renderTopBar();
  } catch (err) {
    showToast(`Audio unavailable: ${err instanceof Error ? err.message : String(err)}`, { type: 'error' });
  }
}

function handleMediaKey(action: NavAction): void {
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
  } else if (kind === 'bluetooth') {
    const bt = state.status.bluetooth;
    const devices = Array.isArray(bt?.devices) ? bt.devices : [];
    const wrap = document.createElement('div');
    wrap.className = 'dialog-list';
    if (devices.length === 0) {
      wrap.innerHTML = `<p>${bt?.note || 'No Bluetooth devices paired yet. Pair your Samsung Smart Remote in Bluetooth settings or bluetoothctl.'}</p>`;
    } else {
      wrap.innerHTML = devices.map((d) => `
        <div class="dialog-list-item glass-card">
          <div>
            <div class="dialog-list-item-title">${d.name || d.address}</div>
            <div class="dialog-list-item-sub">${d.address}</div>
          </div>
          <span class="setting-value-pill ${d.connected ? 'on' : ''}">${d.connected ? 'Connected' : 'Paired'}</span>
        </div>
      `).join('');
    }
    openDialog({
      title: 'Bluetooth Devices',
      subtitle: bt?.available ? (bt.powered ? 'Adapter Powered On' : 'Adapter Off') : 'BlueZ Unavailable',
      bodyEl: wrap,
      actions: [
        { label: 'Refresh', primary: false, onClick: () => void refreshAllData() },
        { label: 'Close', primary: true },
      ],
    });
  } else if (kind === 'audio') {
    const audio = state.status.audio;
    const wrap = document.createElement('div');
    wrap.className = 'dialog-list';
    wrap.setAttribute('data-focus-group', 'audio-dialog-controls');
    wrap.setAttribute('data-focus-axis', 'vertical');

    const volPercent = audio?.volume ?? 50;
    wrap.innerHTML = `
      <div class="dialog-list-item glass-card">
        <div>
          <div class="dialog-list-item-title">${audio?.sinkName || 'System Output'}</div>
          <div class="dialog-list-item-sub">${audio?.muted ? 'Muted' : `${volPercent}%`}</div>
        </div>
        <div class="volume-bar-track"><div class="volume-bar-fill" style="width:${volPercent}%"></div></div>
      </div>
    `;

    const controls = [
      { label: 'Volume Up (+5%)', fn: () => void handleVolumeKey('volumeUp').then(() => openStatusOverlay('audio')) },
      { label: 'Volume Down (-5%)', fn: () => void handleVolumeKey('volumeDown').then(() => openStatusOverlay('audio')) },
      { label: audio?.muted ? 'Unmute Audio' : 'Mute Audio', fn: () => void handleVolumeKey('volumeMute').then(() => openStatusOverlay('audio')) },
    ];
    for (const c of controls) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dialog-list-item glass-card';
      b.setAttribute('data-focusable', 'true');
      b.innerHTML = `<span class="dialog-list-item-title">${c.label}</span>`;
      b.addEventListener('click', c.fn);
      wrap.appendChild(b);
    }

    openDialog({
      title: 'Audio Controls',
      subtitle: 'PulseAudio / PipeWire',
      bodyEl: wrap,
      actions: [{ label: 'Done', primary: true }],
    });
  }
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

// HomeTV Settings Interface (9 Categories, Split-Pane Liquid Glass, Remote-Only Usable) — TypeScript
import { Backend } from '../services/backend';
import {
  BINGE_DEFAULT_BASE_URL,
  BINGE_SERVERS,
  BINGE_SUBTITLE_LANGS,
  clearAllStreamProgress,
  getBingeSettings,
  resetBingeSettings,
  saveBingeSettings,
} from '../services/binge';
import { nav } from '../services/navigation';
import { showConfirmDialog, showErrorDialog } from '../components/dialog';
import { showToast } from '../components/toast';
import type { AppEntry, HomeTVSettings, HomeTVState } from '../types';

type SettingsCategoryId =
  | 'network'
  | 'bluetooth'
  | 'display'
  | 'sound'
  | 'remote'
  | 'discovery'
  | 'applications'
  | 'personalization'
  | 'system'
  | 'about';

const CATEGORIES: Array<{ id: SettingsCategoryId; label: string; desc: string }> = [
  { id: 'network', label: 'Network', desc: 'Wi-Fi and Ethernet connectivity status' },
  { id: 'bluetooth', label: 'Bluetooth', desc: 'BlueZ adapter and paired remote devices' },
  { id: 'display', label: 'Display', desc: 'Resolution, TV safe area, and visual effects' },
  { id: 'sound', label: 'Sound', desc: 'System audio output and volume control' },
  { id: 'remote', label: 'Remote Control', desc: 'HID input detection, keymap, and live key tester' },
  { id: 'discovery', label: 'Content Discovery', desc: 'Stateless TMDB proxy, region, and local SQLite cache' },
  { id: 'applications', label: 'Applications', desc: 'Allowlisted native and Chromium OTT targets' },
  { id: 'personalization', label: 'Personalization', desc: 'Home screen layout and performance preferences' },
  { id: 'system', label: 'System', desc: 'Hardware info and power management' },
  { id: 'about', label: 'About HomeTV', desc: 'Version, architecture, and design specification' },
];

let activeCategory: SettingsCategoryId = 'network';

export interface SettingsHelpers {
  onSettingsChanged: (next: HomeTVSettings) => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onLaunchApp: (app: AppEntry) => void;
}

export function renderSettingsView(
  container: HTMLElement,
  state: HomeTVState,
  helpers: SettingsHelpers
): void {
  const layout = document.createElement('div');
  layout.className = 'settings-layout view-transition-enter';

  const sidebar = document.createElement('aside');
  sidebar.className = 'settings-sidebar glass-surface';
  sidebar.setAttribute('aria-label', 'Settings Categories');
  sidebar.setAttribute('data-focus-group', 'settings-sidebar');
  sidebar.setAttribute('data-focus-axis', 'vertical');

  for (const cat of CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `settings-cat-btn ${activeCategory === cat.id ? 'active' : ''}`;
    btn.setAttribute('data-focusable', 'true');
    btn.setAttribute('data-focus-subtle', 'true');
    btn.setAttribute('data-cat', cat.id);
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      activeCategory = cat.id;
      nav.setRawKeyListener(null);
      renderSettingsView(container, state, helpers);
      nav.focusSelector(`.settings-cat-btn[data-cat="${cat.id}"]`, container);
    });
    sidebar.appendChild(btn);
  }

  const content = document.createElement('section');
  content.className = 'settings-content glass-surface';
  content.setAttribute('data-focus-group', 'settings-content');
  content.setAttribute('data-focus-axis', 'vertical');

  const catMeta = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];
  content.innerHTML = `
    <div class="settings-panel-header">
      <h2>${catMeta.label}</h2>
      <p>${catMeta.desc}</p>
    </div>
    <div class="settings-group" id="settings-panel-body"></div>
  `;

  const body = content.querySelector<HTMLElement>('#settings-panel-body');
  if (body) {
    populateCategory(body, activeCategory, state, { ...helpers, container });
  }

  layout.appendChild(sidebar);
  layout.appendChild(content);

  container.innerHTML = '';
  container.appendChild(layout);
}

function populateCategory(
  body: HTMLElement,
  cat: SettingsCategoryId,
  state: HomeTVState,
  helpers: SettingsHelpers & { container: HTMLElement }
): void {
  const sys = state.status?.system;
  const bt = state.status?.bluetooth;
  const audio = state.status?.audio;
  const remote = state.status?.remote;
  const settings = state.settings;

  switch (cat) {
    case 'network': {
      const net = sys?.network;
      body.appendChild(makeRow('Connection Status', net?.connected ? `Connected (${net.type || 'network'})` : 'Disconnected', net?.connected ? 'Online' : 'Offline', {
        pillOn: Boolean(net?.connected),
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('Network Name (SSID / Interface)', net?.ssid || net?.interface || 'Not detected', 'Refresh', {
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('IP Address', net?.ip || 'Unavailable', net?.ip ? 'Active' : 'None', {
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('Setup Note', 'Network connections are managed by NetworkManager (nmcli) on Linux.', 'Info', {
        onClick: () => showToast('Use nmcli or system network setup during installation.'),
      }));
      break;
    }

    case 'bluetooth': {
      body.appendChild(makeRow('Bluetooth Adapter', bt?.adapter || 'BlueZ', bt?.available ? (bt.powered ? 'Powered On' : 'Powered Off') : 'Unavailable', {
        pillOn: Boolean(bt?.powered),
        onClick: helpers.onRefreshStatus,
      }));
      const devices = Array.isArray(bt?.devices) ? bt.devices : [];
      if (devices.length === 0) {
        body.appendChild(makeRow('Paired Devices', bt?.note || 'No paired Bluetooth devices reported by bluetoothctl.', 'Refresh', {
          onClick: helpers.onRefreshStatus,
        }));
      } else {
        for (const dev of devices) {
          body.appendChild(makeRow(dev.name || dev.address, dev.address, dev.connected ? 'Connected' : 'Paired', {
            pillOn: dev.connected,
            onClick: helpers.onRefreshStatus,
          }));
        }
      }
      break;
    }

    case 'display': {
      const w = window.innerWidth;
      const h = window.innerHeight;
      body.appendChild(makeRow('Current Viewport', `${w} × ${h}`, w >= 1920 ? '1080p+' : 'Scaled', {
        onClick: () => showToast(`Viewport: ${w} × ${h}`),
      }));
      body.appendChild(makeRow('Low-Effects Mode', 'Disables backdrop blur and heavy shadows for 4 GB RAM / integrated graphics.', settings.display.lowEffects ? 'Enabled' : 'Disabled', {
        pillOn: settings.display.lowEffects,
        onClick: async () => {
          settings.display.lowEffects = !settings.display.lowEffects;
          await helpers.onSettingsChanged(settings);
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]', helpers.container);
        },
      }));
      body.appendChild(makeRow('TV Overscan Safe Margin', 'Keeps navigation and cards inside television safe areas.', `${settings.display.safeAreaPercent || 4}%`, {
        onClick: () => showToast('Safe area margins are active.'),
      }));
      break;
    }

    case 'sound': {
      body.appendChild(makeRow('Audio Backend', audio?.sinkName || audio?.backend || 'System Audio', audio?.available ? 'Ready' : 'Unavailable', {
        pillOn: Boolean(audio?.available),
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('Volume Up (+5%)', `Current level: ${audio?.volume ?? 0}%`, 'Increase', {
        onClick: async () => {
          const next = Math.min(100, (audio?.volume ?? 50) + 5);
          state.status.audio = await Backend.setVolume(next);
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]:nth-child(2)', helpers.container);
        },
      }));
      body.appendChild(makeRow('Volume Down (-5%)', `Current level: ${audio?.volume ?? 0}%`, 'Decrease', {
        onClick: async () => {
          const next = Math.max(0, (audio?.volume ?? 50) - 5);
          state.status.audio = await Backend.setVolume(next);
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]:nth-child(3)', helpers.container);
        },
      }));
      body.appendChild(makeRow('Mute Audio', 'Toggle system output mute', audio?.muted ? 'Muted' : 'Unmuted', {
        pillOn: !audio?.muted,
        onClick: async () => {
          state.status.audio = await Backend.toggleMute();
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]:nth-child(4)', helpers.container);
        },
      }));
      break;
    }

    case 'remote': {
      const testerRow = makeRow('Remote Key Tester', 'Press any remote or keyboard button to inspect the received key event.', 'Waiting...', {
        onClick: () => showToast('Press any button on your Samsung remote to see its key code.'),
      });
      const pill = testerRow.querySelector('.setting-value-pill');
      nav.setRawKeyListener(({ key, code }) => {
        if (pill) pill.textContent = `${key} (${code})`;
      });
      body.appendChild(testerRow);

      const devices = Array.isArray(remote?.devices) ? remote.devices : [];
      if (devices.length === 0) {
        body.appendChild(makeRow('Linux HID Input Devices', remote?.note || 'No /dev/input devices enumerated.', 'Refresh', {
          onClick: helpers.onRefreshStatus,
        }));
      } else {
        for (const d of devices) {
          body.appendChild(makeRow(d.name, d.path, d.isRemoteLikely ? 'Remote/HID' : 'Input', {
            pillOn: d.isRemoteLikely,
            onClick: helpers.onRefreshStatus,
          }));
        }
      }
      break;
    }

    case 'discovery': {
      const formWrap = document.createElement('div');
      formWrap.className = 'settings-group';
      formWrap.innerHTML = `<div style="color:var(--text-muted);font-size:13px;">Loading TMDB discovery settings &amp; local cache status...</div>`;
      body.appendChild(formWrap);

      void Promise.all([Backend.getDiscoverySettings(), Backend.getCacheStatus()]).then(([cfg, cache]) => {
        if (!document.contains(formWrap)) return;
        formWrap.innerHTML = '';

        const proxyRow = document.createElement('div');
        proxyRow.className = 'setting-row glass-card';
        proxyRow.innerHTML = `
          <div style="flex:1;">
            <div class="setting-title">TMDB Proxy Base URL</div>
            <div class="setting-desc">Stateless proxy endpoint (e.g. http://localhost:8080). No metadata is stored on the server.</div>
            <input id="disc-proxy-url" class="search-input" style="margin-top:8px;width:100%;max-width:460px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);" type="text" value="${cfg.proxyBaseUrl || ''}" placeholder="https://your-tmdb-proxy.example.com" data-focusable="true" data-focus-subtle="true" />
          </div>
        `;
        formWrap.appendChild(proxyRow);

        const regionRow = document.createElement('div');
        regionRow.className = 'setting-row glass-card';
        regionRow.innerHTML = `
          <div style="flex:1;">
            <div class="setting-title">Region &amp; Language</div>
            <div class="setting-desc">Watch provider region (default IN) and preferred metadata language.</div>
            <div style="display:flex;gap:10px;margin-top:8px;flex-wrap:wrap;">
              <input id="disc-region" class="search-input" style="width:90px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);" type="text" maxlength="2" value="${cfg.region || 'IN'}" data-focusable="true" data-focus-subtle="true" />
              <input id="disc-lang" class="search-input" style="width:140px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);" type="text" value="${cfg.language || 'en-US'}" data-focusable="true" data-focus-subtle="true" />
            </div>
          </div>
        `;
        formWrap.appendChild(regionRow);

        formWrap.appendChild(makeRow('Save Discovery Settings', 'Persist proxy URL, region, and language locally.', 'Save', {
          pillOn: true,
          onClick: async () => {
            const proxyUrl = formWrap.querySelector<HTMLInputElement>('#disc-proxy-url')?.value.trim() || '';
            const region = formWrap.querySelector<HTMLInputElement>('#disc-region')?.value.trim().toUpperCase() || 'IN';
            const language = formWrap.querySelector<HTMLInputElement>('#disc-lang')?.value.trim() || 'en-US';
            await Backend.saveDiscoverySettings({ ...cfg, proxyBaseUrl: proxyUrl, region, language });
            showToast('Discovery settings saved', { type: 'success' });
          },
        }));

        formWrap.appendChild(makeRow('Refresh Homepage Now', 'Force sync hero banner, trending rails, genres, and OTT providers.', cache.offline ? 'Offline' : 'Sync', {
          pillOn: !cache.offline,
          onClick: async () => {
            try {
              await Backend.refreshHomepage();
              showToast('Homepage synced from TMDB proxy', { type: 'success' });
            } catch (e) {
              showErrorDialog('Sync Failed', e instanceof Error ? e.message : String(e));
            }
          },
        }));

        const imgMB = (cache.imageCacheBytes / (1024 * 1024)).toFixed(1);
        const maxMB = (cache.imageMaxBytes / (1024 * 1024)).toFixed(0);
        formWrap.appendChild(makeRow(
          'Local SQLite Cache',
          `${cache.apiCacheEntries} API • ${cache.mediaEntries} Media • ${cache.genreEntries} Genres • ${cache.providerEntries} Providers • ${cache.imageEntries} Images`,
          `${imgMB} / ${maxMB} MB`,
          { onClick: () => showToast(`DB: ${cache.dbPath}`) }
        ));

        // --- BingeAPI Streaming Player Configuration ---
        const bingeHeader = document.createElement('div');
        bingeHeader.style.marginTop = '18px';
        bingeHeader.innerHTML = `<div class="setting-title" style="font-size:15px;">Streaming Player (BingeAPI)</div><div class="setting-desc">Configure the embedded multi-server player used to stream TMDB movies &amp; TV shows (all 14 servers supported).</div>`;
        formWrap.appendChild(bingeHeader);

        const bingeCfg = getBingeSettings();

        const bingeUrlRow = document.createElement('div');
        bingeUrlRow.className = 'setting-row glass-card';
        bingeUrlRow.innerHTML = `
          <div style="flex:1;">
            <div class="setting-title">BingeAPI Embed Base URL</div>
            <div class="setting-desc">Default: ${BINGE_DEFAULT_BASE_URL}</div>
            <input id="binge-base-url" class="search-input" style="margin-top:8px;width:100%;max-width:460px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);" type="text" value="${bingeCfg.baseUrl}" placeholder="${BINGE_DEFAULT_BASE_URL}" data-focusable="true" data-focus-subtle="true" />
          </div>
        `;
        formWrap.appendChild(bingeUrlRow);

        const bingeServerRow = document.createElement('div');
        bingeServerRow.className = 'setting-row glass-card';
        bingeServerRow.innerHTML = `
          <div style="flex:1;">
            <div class="setting-title">Default Preferred Server &amp; Subtitles</div>
            <div class="setting-desc">Selected server is tried first; all remaining 13 servers remain active for auto-failover.</div>
            <div style="display:flex;gap:12px;margin-top:8px;flex-wrap:wrap;align-items:center;">
              <select id="binge-default-server" class="detail-select" data-focusable="true" data-focus-subtle="true">
                <option value="" ${bingeCfg.defaultServerId === null ? 'selected' : ''}>Auto Failover (All 14 Servers)</option>
                ${BINGE_SERVERS.map((s) => `<option value="${s.id}" ${bingeCfg.defaultServerId === s.id ? 'selected' : ''}>${s.label} (#${s.id} • ${s.quality})</option>`).join('')}
              </select>
              <select id="binge-sub-lang" class="detail-select" data-focusable="true" data-focus-subtle="true">
                ${BINGE_SUBTITLE_LANGS.map((l) => `<option value="${l.code}" ${bingeCfg.subtitleLang === l.code ? 'selected' : ''}>Subtitles: ${l.label}</option>`).join('')}
              </select>
            </div>
          </div>
        `;
        formWrap.appendChild(bingeServerRow);

        formWrap.appendChild(makeRow('Autoplay Streams', 'Automatically start playback when opening a movie or TV episode.', bingeCfg.autoplay ? 'On' : 'Off', {
          pillOn: bingeCfg.autoplay,
          onClick: () => {
            const next = saveBingeSettings({ autoplay: !getBingeSettings().autoplay });
            showToast(`Stream autoplay ${next.autoplay ? 'enabled' : 'disabled'}`);
            renderSettingsView(helpers.container, state, helpers);
          },
        }));

        formWrap.appendChild(makeRow('Resume Progress', 'Remember playback position and last watched TV episode.', bingeCfg.resumeEnabled ? 'On' : 'Off', {
          pillOn: bingeCfg.resumeEnabled,
          onClick: () => {
            const next = saveBingeSettings({ resumeEnabled: !getBingeSettings().resumeEnabled });
            showToast(`Resume progress ${next.resumeEnabled ? 'enabled' : 'disabled'}`);
            renderSettingsView(helpers.container, state, helpers);
          },
        }));

        formWrap.appendChild(makeRow('Save Streaming Settings', 'Persist BingeAPI base URL, default server, and subtitle language.', 'Save', {
          pillOn: true,
          onClick: () => {
            const baseUrl = formWrap.querySelector<HTMLInputElement>('#binge-base-url')?.value.trim() || BINGE_DEFAULT_BASE_URL;
            const rawServer = formWrap.querySelector<HTMLSelectElement>('#binge-default-server')?.value || '';
            const defaultServerId = rawServer ? Number(rawServer) : null;
            const subtitleLang = formWrap.querySelector<HTMLSelectElement>('#binge-sub-lang')?.value ?? 'en';
            saveBingeSettings({ baseUrl, defaultServerId, subtitleLang });
            showToast('Streaming player settings saved', { type: 'success' });
          },
        }));

        formWrap.appendChild(makeRow('Clear Watch Progress', 'Remove saved stream resume timestamps and last watched episodes.', 'Clear', {
          onClick: () => {
            clearAllStreamProgress();
            showToast('Cleared saved streaming progress');
          },
        }));

        formWrap.appendChild(makeRow('Reset Streaming Defaults', 'Restore default BingeAPI URL, Auto Failover, and English subtitles.', 'Reset', {
          onClick: () => {
            resetBingeSettings();
            showToast('Streaming settings reset to defaults');
            renderSettingsView(helpers.container, state, helpers);
          },
        }));
      }).catch(() => {
        formWrap.innerHTML = `<div style="color:var(--text-muted);font-size:13px;">Discovery service unavailable.</div>`;
      });
      break;
    }

    case 'applications': {
      for (const app of state.apps) {
        body.appendChild(makeRow(app.name, app.url || app.description || app.id, app.installed ? 'Launch' : 'Missing', {
          pillOn: app.installed,
          onClick: () => helpers.onLaunchApp(app),
        }));
      }
      break;
    }

    case 'personalization': {
      body.appendChild(makeRow('Show Placeholder Content Rows', 'Display Recommended Movies and Recently Added placeholder rows on Home.', settings.personalization.showPlaceholderRows ? 'Shown' : 'Hidden', {
        pillOn: settings.personalization.showPlaceholderRows,
        onClick: async () => {
          settings.personalization.showPlaceholderRows = !settings.personalization.showPlaceholderRows;
          await helpers.onSettingsChanged(settings);
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]', helpers.container);
        },
      }));
      body.appendChild(makeRow('Low-Effects Mode', 'Reduce animations and disable blur for older laptops.', settings.display.lowEffects ? 'On' : 'Off', {
        pillOn: settings.display.lowEffects,
        onClick: async () => {
          settings.display.lowEffects = !settings.display.lowEffects;
          await helpers.onSettingsChanged(settings);
          renderSettingsView(helpers.container, state, helpers);
          nav.focusSelector('[data-focus-group="settings-content"] [data-focusable="true"]:nth-child(2)', helpers.container);
        },
      }));
      break;
    }

    case 'system': {
      body.appendChild(makeRow('Host & OS', `${sys?.hostname || 'localhost'} • ${sys?.os || 'Linux'}`, sys?.uptime || 'Active', {
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('Memory Usage', `${sys?.memoryUsedMB ?? 0} MB / ${sys?.memoryTotalMB ?? 0} MB`, 'Refresh', {
        onClick: helpers.onRefreshStatus,
      }));
      body.appendChild(makeRow('Exit to Linux Desktop', 'Close HomeTV and return to the recovery desktop session.', 'Exit', {
        onClick: () => showConfirmDialog({
          title: 'Exit to Desktop?',
          message: 'HomeTV will close so you can access the Linux desktop.',
          confirmLabel: 'Exit HomeTV',
          onConfirm: async () => {
            try { await Backend.exitToDesktop(true); } catch (e) { showErrorDialog('Exit Failed', String(e)); }
          },
        }),
      }));
      body.appendChild(makeRow('Reboot System', 'Restart the computer cleanly.', 'Reboot', {
        onClick: () => showConfirmDialog({
          title: 'Reboot System?',
          message: 'All running media apps will close and the system will restart.',
          confirmLabel: 'Reboot',
          onConfirm: async () => {
            try { await Backend.rebootSystem(true); } catch (e) { showErrorDialog('Reboot Failed', String(e)); }
          },
        }),
      }));
      body.appendChild(makeRow('Power Off', 'Shut down the computer safely.', 'Shutdown', {
        onClick: () => showConfirmDialog({
          title: 'Shut Down?',
          message: 'The computer will power off completely.',
          confirmLabel: 'Shut Down',
          onConfirm: async () => {
            try { await Backend.shutdownSystem(true); } catch (e) { showErrorDialog('Shutdown Failed', String(e)); }
          },
        }),
      }));
      break;
    }

    case 'about': {
      body.appendChild(makeRow('HomeTV', 'Liquid Glass Smart TV Launcher for Linux', 'v1.0.0', {
        pillOn: true,
        onClick: () => showToast('HomeTV v1.0.0 • Your entertainment. Your home.'),
      }));
      body.appendChild(makeRow('Target Hardware Profile', 'HP 240 G5 • 4 GB RAM • Mechanical HDD • Integrated Graphics', 'Optimized', {
        onClick: () => showToast('Selective blur & zero-framework TypeScript frontend active.'),
      }));
      body.appendChild(makeRow('Architecture', 'Go + Wails v3 + TypeScript + Linux BlueZ / PulseAudio / Kodi / Chromium', 'Modular', {
        onClick: () => {},
      }));
      break;
    }
  }
}

function makeRow(
  title: string,
  desc: string,
  pillText: string,
  { pillOn = false, onClick }: { pillOn?: boolean; onClick: () => void }
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'setting-row glass-card';
  btn.setAttribute('data-focusable', 'true');
  btn.setAttribute('data-focus-subtle', 'true');
  btn.innerHTML = `
    <div class="setting-row-info">
      <span class="setting-row-title">${escapeHtml(title)}</span>
      <span class="setting-row-desc">${escapeHtml(desc)}</span>
    </div>
    <span class="setting-value-pill ${pillOn ? 'on' : ''}">${escapeHtml(pillText)}</span>
  `;
  btn.addEventListener('click', onClick);
  return btn;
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

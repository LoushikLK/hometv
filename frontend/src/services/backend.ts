// HomeTV Backend Bridge (Wails v3 + TypeScript)
import { Events } from '@wailsio/runtime';
import * as AppBinding from '../../bindings/hometv/app';
import { HometvAppExited } from '../../bindings/events';
import type {
  AppEntry,
  AppExitEvent,
  AudioStatus,
  BluetoothStatus,
  HomeTVSettings,
  RemoteStatus,
  SystemStatus,
} from '../types';

function isWailsEnv(): boolean {
  return typeof window !== 'undefined' && ('_wails' in window || navigator.userAgent.includes('Wails'));
}

export function subscribeAppExited(handler: (payload: AppExitEvent) => void): void {
  if (!isWailsEnv()) return;
  Events.On(HometvAppExited, (ev: { data?: AppExitEvent }) => {
    if (ev && ev.data) {
      handler(ev.data);
    }
  });
}

export const Backend = {
  async getSystemStatus(): Promise<SystemStatus> {
    if (!isWailsEnv()) {
      return {
        hostname: 'hometv-preview',
        os: 'Linux (Preview Mode)',
        uptime: 'Preview',
        memoryTotalMB: 4096,
        memoryUsedMB: 0,
        network: { connected: false, type: 'unknown', ssid: '', interface: '', ip: '' },
        previewMode: true,
      };
    }
    return (await AppBinding.GetSystemStatus()) as SystemStatus;
  },

  async getInstalledApps(): Promise<AppEntry[]> {
    if (!isWailsEnv()) {
      return [
        { id: 'youtube', name: 'YouTube', category: 'streaming', kind: 'chromium', url: 'https://www.youtube.com/', installed: true, description: 'Watch YouTube in full-screen Chromium' },
        { id: 'netflix', name: 'Netflix', category: 'streaming', kind: 'chromium', url: 'https://www.netflix.com/', installed: true, description: 'Stream Netflix in full-screen Chromium' },
        { id: 'primevideo', name: 'Prime Video', category: 'streaming', kind: 'chromium', url: 'https://www.primevideo.com/', installed: true, description: 'Stream Prime Video in full-screen Chromium' },
        { id: 'kodi', name: 'Kodi', category: 'media', kind: 'native', installed: false, description: 'Local media library and movie player' },
        { id: 'browser', name: 'Browser', category: 'utility', kind: 'chromium', url: 'https://duckduckgo.com/', installed: true, description: 'Full-screen Chromium web browser' },
        { id: 'settings', name: 'Settings', category: 'system', kind: 'internal', installed: true, description: 'Configure HomeTV and system preferences' },
      ];
    }
    return (await AppBinding.GetInstalledApps()) as AppEntry[];
  },

  async launchKodi(): Promise<void> {
    await AppBinding.LaunchKodi();
  },

  async launchChromium(url: string): Promise<void> {
    await AppBinding.LaunchChromium(url);
  },

  async launchApp(appID: string): Promise<void> {
    await AppBinding.LaunchApp(appID);
  },

  async getBluetoothStatus(): Promise<BluetoothStatus> {
    if (!isWailsEnv()) {
      return { available: false, powered: false, adapter: 'Preview Mode', devices: [], note: 'Run inside Wails v3 on Linux for BlueZ status.' };
    }
    return (await AppBinding.GetBluetoothStatus()) as BluetoothStatus;
  },

  async getAudioStatus(): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: 60, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.GetAudioStatus()) as AudioStatus;
  },

  async setVolume(level: number): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: level, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.SetVolume(Math.round(level))) as AudioStatus;
  },

  async toggleMute(): Promise<AudioStatus> {
    if (!isWailsEnv()) {
      return { available: false, volume: 60, muted: false, sinkName: 'Preview Audio', backend: 'none' };
    }
    return (await AppBinding.ToggleMute()) as AudioStatus;
  },

  async getRemoteStatus(): Promise<RemoteStatus> {
    if (!isWailsEnv()) {
      return { available: false, devices: [], note: 'Run inside Wails v3 on Linux to inspect /dev/input HID devices.' };
    }
    return (await AppBinding.GetRemoteStatus()) as RemoteStatus;
  },

  async getHomeTVSettings(): Promise<HomeTVSettings | null> {
    if (!isWailsEnv()) {
      try {
        const raw = localStorage.getItem('hometv_preview_settings');
        if (raw) return JSON.parse(raw) as HomeTVSettings;
      } catch {
        // ignore storage errors
      }
      return null;
    }
    return (await AppBinding.GetHomeTVSettings()) as HomeTVSettings;
  },

  async saveHomeTVSettings(settings: HomeTVSettings): Promise<HomeTVSettings> {
    if (!isWailsEnv()) {
      try {
        localStorage.setItem('hometv_preview_settings', JSON.stringify(settings));
      } catch {
        // ignore storage errors
      }
      return settings;
    }
    return (await AppBinding.SaveHomeTVSettings(settings as never)) as HomeTVSettings;
  },

  async shutdownSystem(confirmed: boolean): Promise<void> {
    await AppBinding.ShutdownSystem(Boolean(confirmed));
  },

  async rebootSystem(confirmed: boolean): Promise<void> {
    await AppBinding.RebootSystem(Boolean(confirmed));
  },

  async exitToDesktop(confirmed: boolean): Promise<void> {
    await AppBinding.ExitToDesktop(Boolean(confirmed));
  },
};

// Shared HomeTV TypeScript Types

export type RouteId = 'home' | 'movies' | 'shows' | 'apps' | 'library' | 'settings';

export type StatusOverlayKind = 'wifi' | 'bluetooth' | 'audio';

export interface AppEntry {
  id: string;
  name: string;
  category: string;
  kind: 'native' | 'chromium' | 'internal' | string;
  url?: string;
  profileName?: string;
  description: string;
  installed: boolean;
}

export interface NetworkStatus {
  connected: boolean;
  type: string;
  ssid: string;
  interface: string;
  ip: string;
}

export interface SystemStatus {
  hostname: string;
  os: string;
  uptime: string;
  memoryTotalMB: number;
  memoryUsedMB: number;
  network: NetworkStatus;
  previewMode?: boolean;
}

export interface BluetoothDevice {
  name: string;
  address: string;
  connected: boolean;
}

export interface BluetoothStatus {
  available: boolean;
  powered: boolean;
  adapter: string;
  devices: BluetoothDevice[];
  note?: string;
}

export interface AudioStatus {
  available: boolean;
  volume: number;
  muted: boolean;
  sinkName: string;
  backend: string;
}

export interface InputDeviceInfo {
  name: string;
  path: string;
  isRemoteLikely: boolean;
}

export interface RemoteStatus {
  available: boolean;
  devices: InputDeviceInfo[];
  note?: string;
}

export interface HomeTVSettings {
  display: {
    lowEffects: boolean;
    safeAreaPercent: number;
  };
  personalization: {
    showPlaceholderRows: boolean;
  };
  remoteKeyMap: Record<string, string[]>;
}

export interface AppExitEvent {
  appId: string;
  name: string;
  error?: string;
}

export interface HomeTVState {
  route: RouteId;
  apps: AppEntry[];
  settings: HomeTVSettings;
  status: {
    system: SystemStatus | null;
    bluetooth: BluetoothStatus | null;
    audio: AudioStatus | null;
    remote: RemoteStatus | null;
  };
}

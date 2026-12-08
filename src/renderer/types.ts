import type { PageScheme } from '../shared/frame-conditions.ts';
import type { SyncActions } from '../shared/settings.ts';

export type DeviceScreen = { width: number; height: number; dpr: number };
export type FoldAxis = 'vertical' | 'horizontal';
export type FoldGuide = {
  axis: FoldAxis;
  positions: readonly number[];
  hingeWidth?: number;
};
export type ThemePreference = 'system' | 'light' | 'dark';
export type ScalePreset = 'compact' | 'standard' | 'large';
export type GridCompactionMode = 'vertical' | 'free';
export type DeviceChoice = { id: string; posture: 'closed' | 'open'; orientation?: 'portrait' | 'landscape' };

export type Preset = {
  id: string;
  name: string;
  group: string;
  mobile: boolean;
  closed: DeviceScreen;
  open?: DeviceScreen;
  fold?: FoldGuide;
};

export type AppSettings = {
  theme: ThemePreference;
  showGrid: boolean;
  showFoldGuides: boolean;
  scalePreset: ScalePreset;
  gridCompaction: GridCompactionMode;
  syncActions: SyncActions;
  defaultMode: 'responsive' | 'sessions';
  defaultUrl: string;
  defaultDevices: DeviceChoice[];
  customPresets: Preset[];
};

export type PaneItem = {
  id: string;
  navigation?: 'reference' | 'same' | 'moving' | 'different' | 'outside';
  profile: 'shared' | 'a' | 'b' | 'guest';
  status: string;
  pageScheme: PageScheme;
  userAgent: string;
  defaultUserAgent: string;
  customUserAgent?: string;
  preset?: {
    name: string;
    mobile: boolean;
    foldable: boolean;
    posture: 'closed' | 'open';
    screen: DeviceScreen;
    foldGuide?: FoldGuide;
  };
};

export type ConsoleEntry = {
  readonly id: number;
  readonly paneId: string;
  readonly label: string;
  readonly level: 'error' | 'warning' | 'info' | 'debug';
  readonly message: string;
};

export type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  settings: AppSettings;
  chromium: string;
  actionEnabled: boolean;
  actionAddress?: string;
  presets: Preset[];
  items: PaneItem[];
};

declare global {
  interface Window {
    pane: {
      command(action: string, arg?: unknown, extra?: unknown): Promise<unknown>;
      subscribe(handler: (state: PaneState) => void): void;
      onConsole(handler: (entries: ConsoleEntry[]) => void): () => void;
      onOpenOptions(handler: () => void): void;
    };
  }
}

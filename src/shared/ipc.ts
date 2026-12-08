import type {
  Device,
  DeviceChoice,
  FoldAxis,
  FoldGuide,
  Orientation,
  Posture,
  Screen as DeviceScreen,
} from './devices.ts';
import type { PageScheme } from './frame-conditions.ts';
import type { Mode, Profile } from './model.ts';
import type {
  AppSettings,
  GridCompaction,
  ScalePreset,
  SyncActions,
  SyncKind,
  ThemePreference,
} from './settings.ts';

export type {
  AppSettings,
  Device,
  DeviceChoice,
  DeviceScreen,
  FoldAxis,
  FoldGuide,
  GridCompaction,
  GridCompaction as GridCompactionMode,
  Mode,
  Orientation,
  PageScheme,
  Posture,
  Profile,
  ScalePreset,
  SyncActions,
  SyncKind,
  ThemePreference,
};

export const IPC_CHANNELS = {
  command: 'pane:command',
  state: 'pane:state',
  console: 'pane:console',
  openOptions: 'pane:open-options',
  actionSyncConfig: 'action-sync:config',
  actionSyncIntent: 'action-sync:intent',
  actionSyncEvent: 'action-sync:event',
  actionSyncScroll: 'action-sync:scroll',
  actionSyncApply: 'action-sync:apply',
  actionSyncApplyScroll: 'action-sync:apply-scroll',
  foldGuideSet: 'fold-guide:set',
} as const;

export type Preset = Pick<Device, 'id' | 'name' | 'group' | 'mobile' | 'closed' | 'open' | 'fold'>;

export type PaneNavigationState = 'reference' | 'same' | 'moving' | 'different' | 'outside';

export type PanePresetView = {
  name: string;
  mobile: boolean;
  foldable: boolean;
  posture: Posture;
  screen: DeviceScreen;
  foldGuide?: FoldGuide;
};

export type PaneItem = {
  id: string;
  navigation?: PaneNavigationState;
  profile: Profile;
  status: string;
  pageScheme: PageScheme;
  userAgent: string;
  defaultUserAgent: string;
  customUserAgent?: string;
  preset?: PanePresetView;
};

export type ConsoleEntry = {
  readonly id: number;
  readonly paneId: string;
  readonly label: string;
  readonly level: 'error' | 'warning' | 'info' | 'debug';
  readonly message: string;
};

export type PaneState = {
  mode: Mode;
  url: string;
  settings: AppSettings;
  chromium: string;
  actionEnabled: boolean;
  actionAddress?: string;
  presets: Preset[];
  items: PaneItem[];
};

export type PaneBridge = {
  command(action: string, arg?: unknown, extra?: unknown): Promise<unknown>;
  subscribe(handler: (state: PaneState) => void): void;
  onConsole(handler: (entries: ConsoleEntry[]) => void): () => void;
  onOpenOptions(handler: () => void): void;
};

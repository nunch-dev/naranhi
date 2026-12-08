import type { View, WebContents, WebContentsView } from 'electron';
import type { DeviceChoice } from '../shared/devices.ts';
import type { PageScheme } from '../shared/frame-conditions.ts';
import type { Profile, responsiveMetrics } from '../shared/model.ts';

export type Conditions = {
  pageScheme: PageScheme;
  customUserAgent?: string;
};

export type Emulation = {
  metrics: ReturnType<typeof responsiveMetrics>;
  pageScheme: PageScheme;
};

export type Pane = {
  id: string;
  clip: View;
  view: WebContentsView;
  contents: WebContents;
  profile: Profile;
  error: string;
  ready: boolean;
  device?: DeviceChoice;
  conditions: Conditions;
  appliedMetrics?: string;
  appliedScheme?: PageScheme;
  pendingEmulation?: Emulation;
  emulating?: boolean;
  emulationTask?: Promise<void>;
  capturing?: boolean;
  appliedFoldGuide?: string;
  rendererNavigation?: boolean;
};

export type Selection = {
  id: string;
  profile: Profile;
  device?: DeviceChoice;
  conditions?: Conditions;
};

// Responsive frames show one profile at several sizes. The leader is the frame
// the user last touched; the others replay its actions and follow its address.
export type ActionSync = {
  id: string;
  origin: string;
  leader: string;
  // A leader commit waiting to be copied once the leader settles.
  follow?: { newDocument: boolean; timer: NodeJS.Timeout };
  leaderMutations: Map<string, number>;
  replayedAt: Map<string, number>;
  navigationReplayAt: Map<string, number>;
};

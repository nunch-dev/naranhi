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

// 반응형 프레임은 하나의 프로필을 여러 크기로 보여줍니다. 사용자가 마지막으로
// 조작한 프레임이 리더가 되며, 나머지 프레임은 리더의 동작을 재현하고 주소를 따라갑니다.
export type ActionSync = {
  id: string;
  origin: string;
  leader: string;
  // 리더가 안정된 뒤 팔로워에 복사하기 위해 대기 중인 커밋입니다.
  follow?: { newDocument: boolean; timer: NodeJS.Timeout };
  leaderMutations: Map<string, number>;
  replayedAt: Map<string, number>;
  navigationReplayAt: Map<string, number>;
};

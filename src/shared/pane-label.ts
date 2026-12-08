import type { Mode, Profile } from './model.ts';

type ConsolePane = {
  readonly profile: Profile;
  readonly preset?: {
    readonly name: string;
    readonly foldable: boolean;
    readonly posture?: 'open' | 'closed';
  };
};

const profileLabels: Record<Profile, string> = {
  shared: '공용',
  a: '프로필 A',
  b: '프로필 B',
  guest: '임시 게스트',
};

export function consolePaneLabel(
  mode: Mode,
  index: number,
  { profile, preset }: ConsolePane,
): string {
  if (mode === 'sessions') return `세션 ${index + 1} · ${profileLabels[profile]}`;
  const posture = preset?.foldable ? (preset.posture === 'open' ? ' · 펼침' : ' · 접힘') : '';
  return `${index + 1}. ${preset?.name ?? '프레임'}${posture}`;
}

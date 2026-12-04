// Approximate CSS viewport presets, not the physical pixels or real browser chrome.
// Fold sizes use the display proportions published by the device maker.
export type Orientation = 'portrait' | 'landscape';
export type Posture = 'closed' | 'open';
export type FoldAxis = 'vertical' | 'horizontal';
export type FoldGuide = Readonly<{
  axis: FoldAxis;
  positions: readonly number[];
  hingeWidth?: number;
}>;
export type Screen = Readonly<{ width: number; height: number; dpr: number }>;
export type Device = Readonly<{
  id: string;
  name: string;
  group: string;
  mobile: boolean;
  closed: Screen;
  open?: Screen;
  fold?: FoldGuide;
}>;
export type DeviceChoice = Readonly<{ id: string; posture: Posture; orientation?: Orientation }>;
const screen = (width: number, height: number, dpr: number): Screen => ({ width, height, dpr });
const plain = (id: string, name: string, group: string, width: number, height: number, dpr: number, mobile = true): Device =>
  ({ id, name, group, mobile, closed: screen(width, height, dpr) });
const fold = (
  id: string,
  name: string,
  w: number,
  h: number,
  iw: number,
  ih: number,
  dpr = 2.5,
  foldGuide: FoldGuide = { axis: 'vertical', positions: [0.5] }
): Device =>
  ({ id, name, group: '폴더블', mobile: true, closed: screen(w, h, dpr), open: screen(iw, ih, dpr), fold: foldGuide });

export const devicePresets: readonly Device[] = [
  plain('small', '휴대폰 · 360', '기본', 360, 800, 1),
  plain('medium', '태블릿 · 768', '기본', 768, 1024, 1),
  plain('large', '데스크톱 · 1440', '기본', 1440, 900, 1, false),
  plain('laptop', '노트북 · 1280', '기본', 1280, 800, 1, false),
  plain('wide', '와이드 · 1920', '기본', 1920, 1080, 1, false),
  plain('iphone-se', 'iPhone SE (2/3세대)', 'iPhone / iPad', 375, 667, 2),
  plain('iphone-15', 'iPhone 15 / 16', 'iPhone / iPad', 393, 852, 3),
  plain('iphone-16-pro-max', 'iPhone 16 Pro Max', 'iPhone / iPad', 440, 956, 3),
  plain('ipad-mini', 'iPad mini', 'iPhone / iPad', 744, 1133, 2),
  plain('ipad-11', 'iPad Pro 11″ (M4)', 'iPhone / iPad', 834, 1210, 2),
  plain('galaxy-s23', 'Galaxy S23', 'Galaxy / Android', 360, 780, 3),
  plain('galaxy-s24', 'Galaxy S24', 'Galaxy / Android', 360, 780, 3),
  plain('galaxy-s24-plus', 'Galaxy S24+', 'Galaxy / Android', 412, 892, 3.5),
  plain('galaxy-s24-ultra', 'Galaxy S24 Ultra', 'Galaxy / Android', 412, 891, 3.5),
  plain('galaxy-s25', 'Galaxy S25', 'Galaxy / Android', 360, 780, 3),
  plain('galaxy-s25-plus', 'Galaxy S25+', 'Galaxy / Android', 412, 892, 3.5),
  plain('galaxy-s25-ultra', 'Galaxy S25 Ultra', 'Galaxy / Android', 412, 915, 3.5),
  plain('galaxy-s25-edge', 'Galaxy S25 Edge', 'Galaxy / Android', 390, 844, 3),
  plain('galaxy-a55', 'Galaxy A55 5G', 'Galaxy / Android', 384, 854, 2.8),
  plain('galaxy-a35', 'Galaxy A35 5G', 'Galaxy / Android', 360, 800, 3),
  plain('galaxy-tab-s9', 'Galaxy Tab S9 (11″)', 'Galaxy / Android', 800, 1280, 2),
  plain('galaxy-tab-s10-plus', 'Galaxy Tab S10+ (12.4″)', 'Galaxy / Android', 876, 1400, 2),
  plain('galaxy-tab-s10-ultra', 'Galaxy Tab S10 Ultra (14.6″)', 'Galaxy / Android', 924, 1480, 2),
  plain('pixel-9', 'Google Pixel 9', 'Galaxy / Android', 412, 915, 2.625),
  plain('pixel-9-pro-xl', 'Google Pixel 9 Pro XL', 'Galaxy / Android', 448, 998, 3),
  plain('android-compact', 'Android · 컴팩트', 'Galaxy / Android', 360, 800, 3),
  plain('android-large', 'Android · 대화면', 'Galaxy / Android', 412, 915, 2.625),
  fold('galaxy-fold', 'Galaxy Fold (1세대)', 320, 747, 653, 915),
  fold('z-fold2', 'Galaxy Z Fold2', 326, 904, 707, 883),
  fold('z-fold3', 'Galaxy Z Fold3', 333, 907, 707, 883),
  fold('z-fold4', 'Galaxy Z Fold4', 360, 922, 724, 870),
  fold('z-fold5', 'Galaxy Z Fold5', 360, 922, 724, 870),
  fold('z-fold6', 'Galaxy Z Fold6', 386, 947, 742, 864),
  fold('z-fold-special', 'Galaxy Z Fold Special Edition', 432, 1008, 787, 874),
  fold('z-fold7', 'Galaxy Z Fold7', 432, 1008, 787, 874),
  fold('z-fold8', 'Galaxy Z Fold8', 499, 789, 979, 739),
  fold('z-fold8-ultra', 'Galaxy Z Fold8 Ultra', 432, 1008, 902, 1002),
  fold('z-trifold', 'Galaxy Z TriFold', 432, 1008, 864, 634, 2.5, { axis: 'vertical', positions: [1 / 3, 2 / 3] }),
  fold('z-flip6', 'Galaxy Z Flip6', 360, 374, 412, 960, 2.625, { axis: 'horizontal', positions: [0.5] }),
  fold('z-flip7', 'Galaxy Z Flip7', 380, 410, 412, 960, 2.625, { axis: 'horizontal', positions: [0.5] }),
  fold('iphone-duo', 'iPhone Duo', 466, 678, 890, 626, 3),
  fold('surface-duo', 'Surface Duo', 540, 720, 1114, 720, 2.5, { axis: 'vertical', positions: [0.5], hingeWidth: 34 }),
];
export const initialDevices: readonly DeviceChoice[] = ['small', 'medium', 'large'].map(id => ({ id, posture: 'closed' }));
export const maxResponsivePanes = 8;

const presetAliases: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['갤럭시', ['galaxy']],
  ['울트라', ['ultra']],
  ['엣지', ['edge']],
  ['플러스', ['plus', '+']],
  ['플립', ['flip']],
  ['폴드', ['fold']],
  ['탭', ['tab']],
  ['태블릿', ['tab', 'ipad', '태블릿']],
  ['아이폰', ['iphone']],
  ['아이패드', ['ipad']],
  ['픽셀', ['pixel']],
  ['안드로이드', ['android', 'galaxy', 'pixel']],
];

export function filterDevicePresets(presets: readonly Device[], query: string, group = 'all'): Device[] {
  const scoped = group === 'all' ? presets : presets.filter(p => p.group === group);
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [...scoped];
  return scoped.filter(preset => {
    const parts = [
      preset.name,
      preset.group,
      preset.id,
      `${preset.closed.width}x${preset.closed.height}`,
      `${preset.closed.width}×${preset.closed.height}`,
    ];
    if (preset.open) {
      parts.push(`${preset.open.width}x${preset.open.height}`, `${preset.open.width}×${preset.open.height}`);
    }
    const searchable = parts.join(' ').toLowerCase();
    return tokens.every(token => {
      if (searchable.includes(token)) return true;
      for (const [alias, expansions] of presetAliases) {
        if (alias.includes(token) || token === alias) {
          if (expansions.some(exp => searchable.includes(exp))) return true;
        }
      }
      return false;
    });
  });
}

export function allDevicePresets(extra: readonly Device[] = []): readonly Device[] {
  return extra.length ? [...devicePresets, ...extra] : devicePresets;
}
export function findDevice(id: unknown, extra: readonly Device[] = []): Device | undefined {
  if (typeof id !== 'string') return undefined;
  return devicePresets.find(preset => preset.id === id) ?? extra.find(preset => preset.id === id);
}
export function deviceScreen(preset: Device, posture: Posture, orientation?: Orientation): Screen {
  const screen = (posture === 'open' && preset.open) || preset.closed;
  if (!preset.mobile || !orientation || screen.width === screen.height ||
      (orientation === 'landscape') === (screen.width > screen.height)) return screen;
  return { ...screen, width: screen.height, height: screen.width };
}
export function deviceChoices(id: unknown, pair: boolean, slots: number, extra: readonly Device[] = []): DeviceChoice[] {
  const device = findDevice(id, extra);
  const count = pair ? 2 : 1;
  if (!device || (pair && !device.open) || slots < count) return [];
  return pair ? [{ id: device.id, posture: 'closed' }, { id: device.id, posture: 'open' }] : [{ id: device.id, posture: 'closed' }];
}

export function deviceFoldGuide(preset: Device, posture: Posture, orientation?: Orientation): FoldGuide | undefined {
  if (posture !== 'open' || !preset.open) return undefined;
  const base: FoldGuide = preset.fold ?? {
    axis: preset.open.height / preset.closed.height > preset.open.width / preset.closed.width ? 'horizontal' : 'vertical',
    positions: [0.5],
  };
  const effective = deviceScreen(preset, 'open', orientation);
  const rotated = effective.width !== preset.open.width || effective.height !== preset.open.height;
  const axis: FoldAxis = rotated ? (base.axis === 'vertical' ? 'horizontal' : 'vertical') : base.axis;
  return {
    axis,
    positions: base.positions,
    ...(base.hingeWidth ? { hingeWidth: base.hingeWidth } : {}),
  };
}

// 물리적 픽셀이나 실제 브라우저 크롬이 아닌 근사 CSS 뷰포트 프리셋입니다.
// 폴더블 크기는 기기 제조사가 공개한 화면 비율을 따릅니다.
export type Orientation = 'portrait' | 'landscape';
export type Posture = 'closed' | 'open';
export type FoldAxis = 'vertical' | 'horizontal';
export type FoldGuide = Readonly<{
  axis: FoldAxis;
  positions: readonly number[];
  hingeWidth?: number;
}>;
export type Screen = Readonly<{ width: number; height: number; dpr: number }>;
// 프리셋이 사용하는 브라우저 정체성입니다. 지정되지 않은 프리셋은 mobile 플래그를 따릅니다.
export type Platform = 'ios' | 'ipados' | 'android' | 'macos';
export type Device = Readonly<{
  id: string;
  name: string;
  group: string;
  mobile: boolean;
  platform?: Platform;
  closed: Screen;
  open?: Screen;
  fold?: FoldGuide;
}>;
export type DeviceChoice = Readonly<{ id: string; posture: Posture; orientation?: Orientation }>;
const screen = (width: number, height: number, dpr: number): Screen => ({ width, height, dpr });
const plain = (
  id: string,
  name: string,
  group: string,
  width: number,
  height: number,
  dpr: number,
  mobile = true,
): Device => ({ id, name, group, mobile, closed: screen(width, height, dpr) });
const fold = (
  id: string,
  name: string,
  w: number,
  h: number,
  iw: number,
  ih: number,
  dpr = 2.5,
  foldGuide: FoldGuide = { axis: 'vertical', positions: [0.5] },
): Device => ({
  id,
  name,
  group: '폴더블',
  mobile: true,
  closed: screen(w, h, dpr),
  open: screen(iw, ih, dpr),
  fold: foldGuide,
});
const on = (platform: Platform, device: Device): Device => ({ ...device, platform });

export const devicePresets: readonly Device[] = [
  on('ios', plain('iphone-se', 'iPhone SE (2/3세대)', 'iPhone / iPad', 375, 667, 2)),
  on('ios', plain('iphone-15', 'iPhone 15 / 16', 'iPhone / iPad', 393, 852, 3)),
  on('ios', plain('iphone-16-pro-max', 'iPhone 16 Pro Max', 'iPhone / iPad', 440, 956, 3)),
  on('ios', plain('iphone-17', 'iPhone 17', 'iPhone / iPad', 402, 874, 3)),
  on('ipados', plain('ipad-mini', 'iPad mini', 'iPhone / iPad', 744, 1133, 2)),
  on('ipados', plain('ipad-11', 'iPad Pro 11″ (M4)', 'iPhone / iPad', 834, 1210, 2)),
  // 패널 해상도나 브라우저 뷰포트 측정값이 아닌 배율이 적용된 근사 CSS 작업 영역입니다.
  on('macos', plain('macbook-air-m1', 'MacBook Air 13″ (M1)', 'Mac', 1440, 900, 2, false)),
  on('macos', plain('imac-24-m4', 'iMac 24″ (M4)', 'Mac', 2240, 1260, 2, false)),
  // 100% 배율 모니터 기준의 CSS 뷰포트입니다.
  plain('desktop-fhd', '데스크톱 FHD (1920×1080)', '데스크톱', 1920, 1080, 1, false),
  plain('desktop-4k', '데스크톱 4K UHD (3840×2160)', '데스크톱', 3840, 2160, 1, false),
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
  fold('z-trifold', 'Galaxy Z TriFold', 432, 1008, 864, 634, 2.5, {
    axis: 'vertical',
    positions: [1 / 3, 2 / 3],
  }),
  fold('z-flip6', 'Galaxy Z Flip6', 360, 374, 412, 960, 2.625, {
    axis: 'horizontal',
    positions: [0.5],
  }),
  fold('z-flip7', 'Galaxy Z Flip7', 380, 410, 412, 960, 2.625, {
    axis: 'horizontal',
    positions: [0.5],
  }),
  on('ios', fold('iphone-duo', 'iPhone Duo', 466, 678, 890, 626, 3)),
  fold('surface-duo', 'Surface Duo', 540, 720, 1114, 720, 2.5, {
    axis: 'vertical',
    positions: [0.5],
    hingeWidth: 34,
  }),
];
export const initialDevices: readonly DeviceChoice[] = [
  'galaxy-s25',
  'iphone-17',
  'ipad-11',
  'macbook-air-m1',
  'desktop-fhd',
].map(id => ({ id, posture: 'closed' }));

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
  ['맥북', ['macbook']],
  ['데스크톱', ['imac', 'desktop']],
  ['데스크탑', ['imac', 'desktop']],
  ['픽셀', ['pixel']],
  ['안드로이드', ['android', 'galaxy', 'pixel']],
];

export function filterDevicePresets(
  presets: readonly Device[],
  query: string,
  group = 'all',
): Device[] {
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
      parts.push(
        `${preset.open.width}x${preset.open.height}`,
        `${preset.open.width}×${preset.open.height}`,
      );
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
  const dimensions = (posture === 'open' && preset.open) || preset.closed;
  if (
    !preset.mobile ||
    !orientation ||
    dimensions.width === dimensions.height ||
    (orientation === 'landscape') === dimensions.width > dimensions.height
  )
    return dimensions;
  return { ...dimensions, width: dimensions.height, height: dimensions.width };
}
export type BrowserIdentity = Readonly<{
  userAgent: string;
  // Chromium 저엔트로피 클라이언트 힌트입니다. null은 브라우저(Safari)가 이를 전송하지 않음을 뜻합니다.
  hints: Readonly<{ mobile: boolean; platform: string }> | null;
}>;
// 플랫폼별 기본 브라우저: Apple 모바일은 Safari(iPadOS는 기본적으로 데스크톱 사이트 요청),
// 그 외 플랫폼은 Chrome을 사용합니다. 문자열은 고정/축소된 UA 형식을 따릅니다.
export function deviceIdentity(preset: Device, chromeVersion: string): BrowserIdentity {
  // Android 태블릿은 "Mobile"을 제외하며, 폴더블은 펼친 상태에서도 휴대폰 UA를 유지합니다.
  const phone = Math.min(preset.closed.width, preset.closed.height) < 600;
  return platformIdentity(
    preset.platform ?? (preset.mobile ? 'android' : 'macos'),
    phone,
    chromeVersion,
  );
}
export function platformIdentity(
  platform: Platform,
  phone: boolean,
  chromeVersion: string,
): BrowserIdentity {
  const chrome = `Chrome/${chromeVersion.split('.')[0]}.0.0.0`;
  if (platform === 'ios')
    return {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
      hints: null,
    };
  if (platform === 'ipados')
    return {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
      hints: null,
    };
  if (platform === 'macos')
    return {
      userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`,
      hints: { mobile: false, platform: 'macOS' },
    };
  return {
    userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} ${phone ? 'Mobile ' : ''}Safari/537.36`,
    hints: { mobile: phone, platform: 'Android' },
  };
}
// 사용자 지정 UA 편집기의 빠른 선택 목록으로, 기본 브라우저 정체성당 하나씩 제공합니다.
export function commonUserAgents(
  chromeVersion: string,
): { id: string; label: string; userAgent: string }[] {
  return (
    [
      ['iphone', 'iPhone Safari', 'ios', true],
      ['ipad', 'iPad Safari', 'ipados', false],
      ['android-phone', 'Android 휴대폰 Chrome', 'android', true],
      ['android-tablet', 'Android 태블릿 Chrome', 'android', false],
      ['mac', 'Mac Chrome', 'macos', false],
    ] as const
  ).map(([id, label, platform, phone]) => ({
    id,
    label,
    userAgent: platformIdentity(platform, phone, chromeVersion).userAgent,
  }));
}
export function deviceChoices(
  id: unknown,
  pair: boolean,
  extra: readonly Device[] = [],
): DeviceChoice[] {
  const device = findDevice(id, extra);
  if (!device || (pair && !device.open)) return [];
  return pair
    ? [
        { id: device.id, posture: 'closed' },
        { id: device.id, posture: 'open' },
      ]
    : [{ id: device.id, posture: 'closed' }];
}

export function deviceFoldGuide(
  preset: Device,
  posture: Posture,
  orientation?: Orientation,
): FoldGuide | undefined {
  if (posture !== 'open' || !preset.open) return undefined;
  const base: FoldGuide = preset.fold ?? {
    axis:
      preset.open.height / preset.closed.height > preset.open.width / preset.closed.width
        ? 'horizontal'
        : 'vertical',
    positions: [0.5],
  };
  const effective = deviceScreen(preset, 'open', orientation);
  const rotated = effective.width !== preset.open.width || effective.height !== preset.open.height;
  const axis: FoldAxis = rotated
    ? base.axis === 'vertical'
      ? 'horizontal'
      : 'vertical'
    : base.axis;
  return {
    axis,
    positions: base.positions,
    ...(base.hingeWidth ? { hingeWidth: base.hingeWidth } : {}),
  };
}

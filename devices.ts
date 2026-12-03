// Approximate CSS viewport presets, not the physical pixels or real browser chrome.
// Fold sizes use the display proportions published by the device maker.
export type Orientation = 'portrait' | 'landscape';
export type Posture = 'closed' | 'open';
export type Screen = Readonly<{ width: number; height: number; dpr: number }>;
export type Device = Readonly<{ id: string; name: string; group: string; mobile: boolean; closed: Screen; open?: Screen }>;
export type DeviceChoice = Readonly<{ id: string; posture: Posture; orientation?: Orientation }>;
const screen = (width: number, height: number, dpr: number): Screen => ({ width, height, dpr });
const plain = (id: string, name: string, group: string, width: number, height: number, dpr: number, mobile = true): Device =>
  ({ id, name, group, mobile, closed: screen(width, height, dpr) });
const fold = (id: string, name: string, w: number, h: number, iw: number, ih: number, dpr = 2.5): Device =>
  ({ id, name, group: '폴더블', mobile: true, closed: screen(w, h, dpr), open: screen(iw, ih, dpr) });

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
  plain('android-compact', 'Android · 컴팩트', 'Android', 360, 800, 3),
  plain('android-large', 'Android · 대화면', 'Android', 412, 915, 2.625),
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
  fold('z-trifold', 'Galaxy Z TriFold', 432, 1008, 864, 634),
  fold('iphone-duo', 'iPhone Duo', 466, 678, 890, 626, 3),
  fold('surface-duo', 'Surface Duo', 540, 720, 1114, 720),
];
export const initialDevices: readonly DeviceChoice[] = ['small', 'medium', 'large'].map(id => ({ id, posture: 'closed' }));
export const maxResponsivePanes = 8;

export function findDevice(id: unknown): Device | undefined {
  return typeof id === 'string' ? devicePresets.find(preset => preset.id === id) : undefined;
}
export function deviceScreen(preset: Device, posture: Posture, orientation?: Orientation): Screen {
  const screen = (posture === 'open' && preset.open) || preset.closed;
  if (!preset.mobile || !orientation || screen.width === screen.height ||
      (orientation === 'landscape') === (screen.width > screen.height)) return screen;
  return { ...screen, width: screen.height, height: screen.width };
}
export function deviceChoices(id: unknown, pair: boolean, slots: number): DeviceChoice[] {
  const device = findDevice(id);
  const count = pair ? 2 : 1;
  if (!device || (pair && !device.open) || slots < count) return [];
  return pair ? [{ id: device.id, posture: 'closed' }, { id: device.id, posture: 'open' }] : [{ id: device.id, posture: 'closed' }];
}

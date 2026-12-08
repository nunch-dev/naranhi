import { allDevicePresets, findDevice, initialDevices } from './devices.ts';
import type { Device, DeviceChoice, Orientation, Posture } from './devices.ts';
import { webURL } from './model.ts';
import type { Mode } from './model.ts';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ScalePreset = 'compact' | 'standard' | 'large';
export type GridCompaction = 'vertical' | 'free';

export const syncKinds = ['scroll', 'click', 'input', 'navigation'] as const;
export type SyncKind = (typeof syncKinds)[number];
export type SyncActions = Readonly<Record<SyncKind, boolean>>;

export function isSyncKind(value: unknown): value is SyncKind {
  return syncKinds.some(kind => kind === value);
}

const defaultSyncActions: SyncActions = {
  scroll: true,
  click: true,
  input: true,
  navigation: true,
};

export type AppSettings = {
  theme: ThemePreference;
  showGrid: boolean;
  showFoldGuides: boolean;
  scalePreset: ScalePreset;
  gridCompaction: GridCompaction;
  syncActions: SyncActions;
  defaultMode: Mode;
  defaultUrl: string;
  defaultDevices: DeviceChoice[];
  customPresets: Device[];
};

export const maxCustomPresets = 32;

export function defaultSettings(): AppSettings {
  return {
    theme: 'system',
    showGrid: true,
    showFoldGuides: true,
    scalePreset: 'standard',
    gridCompaction: 'vertical',
    syncActions: { ...defaultSyncActions },
    defaultMode: 'responsive',
    defaultUrl: '',
    defaultDevices: initialDevices.map(d => ({ id: d.id, posture: d.posture })),
    customPresets: [],
  };
}

function validDimension(value: unknown, min: number, max: number): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(num) && num >= min && num <= max ? num : undefined;
}

function validDpr(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return 2;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num >= 1 && num <= 4 ? Math.round(num * 100) / 100 : undefined;
}

function slugifyPresetId(name: string, used: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'device';
  let candidate = 'custom-' + base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = 'custom-' + base + '-' + n++;
  }
  return candidate;
}

export function parseCustomPreset(raw: unknown, existing: readonly Device[]): Device {
  if (!raw || typeof raw !== 'object') throw new Error('기기 프리셋 형식이 올바르지 않아요.');
  if (existing.length >= maxCustomPresets) {
    throw new Error('사용자 정의 프리셋은 최대 ' + maxCustomPresets + '개까지 추가할 수 있어요.');
  }
  const input = raw as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 48) throw new Error('기기 이름을 1~48자로 입력해 주세요.');
  const width = validDimension(input.width, 200, 3840);
  const height = validDimension(input.height, 200, 2400);
  if (!width || !height) throw new Error('화면 크기는 가로 200~3840, 세로 200~2400 정수여야 해요.');
  const dpr = validDpr(input.dpr);
  if (!dpr) throw new Error('배율(DPR)은 1~4 사이 숫자로 입력해 주세요.');
  const mobile = input.mobile !== false;

  const hasOpenW =
    input.openWidth !== undefined && input.openWidth !== null && input.openWidth !== '';
  const hasOpenH =
    input.openHeight !== undefined && input.openHeight !== null && input.openHeight !== '';
  let open: Device['open'];
  if (hasOpenW || hasOpenH) {
    const openWidth = validDimension(input.openWidth, 200, 3840);
    const openHeight = validDimension(input.openHeight, 200, 2400);
    if (!openWidth || !openHeight) {
      throw new Error('폴더블 펼침 크기는 가로 200~3840, 세로 200~2400 정수여야 해요.');
    }
    open = { width: openWidth, height: openHeight, dpr };
  }

  const used = new Set(allDevicePresets(existing).map(p => p.id));
  const id = slugifyPresetId(name, used);
  return {
    id,
    name,
    group: '사용자 정의',
    mobile,
    closed: { width, height, dpr },
    ...(open ? { open } : {}),
  };
}

function sanitizeCustomPresets(raw: unknown): Device[] {
  if (!Array.isArray(raw)) return [];
  const used = new Set(allDevicePresets().map(p => p.id));
  const result: Device[] = [];
  for (const entry of raw) {
    if (result.length >= maxCustomPresets || !entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const closed =
      item.closed && typeof item.closed === 'object'
        ? (item.closed as Record<string, unknown>)
        : undefined;
    const width = validDimension(closed?.width, 200, 3840);
    const height = validDimension(closed?.height, 200, 2400);
    const dpr = validDpr(closed?.dpr);
    if (!name || name.length > 48 || !width || !height || !dpr) continue;
    const rawId = typeof item.id === 'string' ? item.id.trim() : '';
    const id =
      rawId && rawId.startsWith('custom-') && !used.has(rawId)
        ? rawId
        : slugifyPresetId(name, used);
    used.add(id);
    const openRaw =
      item.open && typeof item.open === 'object'
        ? (item.open as Record<string, unknown>)
        : undefined;
    const ow = validDimension(openRaw?.width, 200, 3840);
    const oh = validDimension(openRaw?.height, 200, 2400);
    result.push({
      id,
      name,
      group: '사용자 정의',
      mobile: item.mobile !== false,
      closed: { width, height, dpr },
      ...(ow && oh ? { open: { width: ow, height: oh, dpr } } : {}),
    });
  }
  return result;
}

// 구버전 일반 ID는 저장된 기기 선택 값을 정리할 때만 허용합니다.
const legacyDeviceIds: ReadonlyMap<string, string> = new Map([
  ['small', 'galaxy-a35'], // 정확한 뷰포트 일치.
  ['medium', 'ipad-mini'], // 768 × 1024에 가장 가까운 태블릿.
  ['large', 'macbook-air-m1'],
  ['laptop', 'macbook-air-m1'],
  ['wide', 'macbook-air-m1'],
  ['android-compact', 'galaxy-a35'],
  ['android-large', 'pixel-9'],
]);

export function sanitizeDeviceChoices(
  raw: unknown,
  customPresets: readonly Device[],
): DeviceChoice[] {
  if (!Array.isArray(raw)) return initialDevices.map(d => ({ ...d }));
  const choices: DeviceChoice[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== 'string') continue;
    const preset = findDevice(item.id, customPresets) ?? findDevice(legacyDeviceIds.get(item.id));
    if (!preset) continue;
    const posture: Posture = item.posture === 'open' && preset.open ? 'open' : 'closed';
    const orientation: Orientation | undefined =
      preset.mobile && (item.orientation === 'portrait' || item.orientation === 'landscape')
        ? item.orientation
        : undefined;
    choices.push(
      orientation ? { id: preset.id, posture, orientation } : { id: preset.id, posture },
    );
  }
  return choices.length ? choices : initialDevices.map(d => ({ id: d.id, posture: d.posture }));
}

export function sanitizeSettings(raw: unknown): AppSettings {
  const defaults = defaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const input = raw as Record<string, unknown>;
  const sync = input.syncActions;
  const legacyDisabled = input.actionSyncEnabled === false;
  const syncValue = (key: SyncKind) => {
    const value =
      sync && typeof sync === 'object' && !Array.isArray(sync) && Object.hasOwn(sync, key)
        ? (sync as Record<string, unknown>)[key]
        : undefined;
    return typeof value === 'boolean' ? value : !legacyDisabled && defaults.syncActions[key];
  };
  const customPresets = sanitizeCustomPresets(input.customPresets);
  let defaultUrl = '';
  if (typeof input.defaultUrl === 'string' && input.defaultUrl.trim()) {
    try {
      defaultUrl = webURL(input.defaultUrl);
    } catch {
      defaultUrl = '';
    }
  }
  return {
    theme:
      input.theme === 'light' || input.theme === 'dark' || input.theme === 'system'
        ? input.theme
        : defaults.theme,
    showGrid: typeof input.showGrid === 'boolean' ? input.showGrid : defaults.showGrid,
    showFoldGuides:
      typeof input.showFoldGuides === 'boolean' ? input.showFoldGuides : defaults.showFoldGuides,
    scalePreset:
      input.scalePreset === 'compact' ||
      input.scalePreset === 'standard' ||
      input.scalePreset === 'large'
        ? input.scalePreset
        : defaults.scalePreset,
    gridCompaction:
      input.gridCompaction === 'vertical' || input.gridCompaction === 'free'
        ? input.gridCompaction
        : defaults.gridCompaction,
    syncActions: {
      scroll: syncValue('scroll'),
      click: syncValue('click'),
      input: syncValue('input'),
      navigation: syncValue('navigation'),
    },
    defaultMode:
      input.defaultMode === 'sessions' || input.defaultMode === 'responsive'
        ? input.defaultMode
        : defaults.defaultMode,
    defaultUrl,
    defaultDevices: sanitizeDeviceChoices(input.defaultDevices, customPresets),
    customPresets,
  };
}

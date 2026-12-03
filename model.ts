export type Mode = 'responsive' | 'sessions';
export const profiles = ['shared', 'a', 'b', 'guest'] as const;
export type Profile = (typeof profiles)[number];

export function webURL(input: unknown): string {
  if (typeof input !== 'string') throw new Error('웹 주소를 입력해 주세요.');
  const value = input.trim();
  if (!value || value.length > 4096 || /[\s\\]/u.test(value)) {
    throw new Error('공백 없는 웹 주소를 입력해 주세요.');
  }
  const explicit = /^https?:\/\//i.test(value);
  const hasOtherScheme = /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[\w.-]+:\d+(?=[/?#]|$)/.test(value);
  if (!explicit && (hasOtherScheme || value.startsWith('/'))) {
    throw new Error('HTTP와 HTTPS 웹 주소만 열 수 있어요.');
  }
  const loopback = /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])(?=[:/?#]|$)/i.test(value);
  const url = new URL(explicit ? value : (loopback ? 'http://' : 'https://') + value);
  if (!url.hostname || url.username || url.password) {
    throw new Error('계정 정보가 들어간 주소는 사용할 수 없어요.');
  }
  return url.href;
}

export function safeNavigation(input: string): boolean {
  return /^https?:\/\//i.test(input) && (() => {
    try { webURL(input); return true; } catch { return false; }
  })();
}

export function partition(profile: Profile): string {
  return profile === 'guest' ? 'pane-workbench-guest' : 'persist:pane-workbench-' + profile;
}

const responsiveWidths = [360, 768, 1440] as const;
export function layout(width: number, height: number, mode: Mode) {
  const count = mode === 'responsive' ? 3 : 2;
  const gap = 12, edge = 16, top = 158;
  const available = Math.max(0, width - edge * 2 - gap * (count - 1));
  const widths = mode === 'sessions'
    ? [Math.floor(available / 2), Math.ceil(available / 2)]
    : [Math.floor(available * .22), Math.floor(available * .32), available - Math.floor(available * .22) - Math.floor(available * .32)];
  let x = edge;
  return widths.map((w, index) => {
    const target = mode === 'responsive' ? responsiveWidths[index] : w;
    const bounds = { x, y: top, width: w, height: Math.max(0, height - top - edge) };
    x += w + gap;
    return { bounds, target, scale: Math.min(1, w / target) };
  });
}

export function responsiveMetrics(ready: boolean, bounds: {width: number; height: number}, target: number, scale: number) {
  if (!ready || bounds.width < 1 || bounds.height < 1 || !Number.isFinite(scale) || scale <= 0) return null;
  const height = Math.round(bounds.height / scale);
  const size = { width: target, height };
  return {
    key: [target, height, scale].join(':'),
    params: { screenPosition: 'desktop' as const, screenSize: size, viewSize: size, deviceScaleFactor: 1, scale }
  };
}

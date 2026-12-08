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
  const hasOtherScheme =
    /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[\w.-]+:\d+(?=[/?#]|$)/.test(value);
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
  return (
    /^https?:\/\//i.test(input) &&
    (() => {
      try {
        webURL(input);
        return true;
      } catch {
        return false;
      }
    })()
  );
}

export function partition(profile: Profile): string {
  return profile === 'guest' ? 'pane-workbench-guest' : 'persist:pane-workbench-' + profile;
}

export const paneGrid = {
  top: 96,
  edge: 16,
  gap: 14,
  toolsHeight: 60,
  consoleDockHeight: 200,
  consoleBarHeight: 32,
} as const;

export function layout(width: number, height: number, count: number) {
  if (count < 1 || !Number.isInteger(count)) return [];
  const { top, edge, gap, toolsHeight } = paneGrid;
  const cols = count <= 4 ? count : Math.ceil(count / 2);
  const rows = Math.ceil(count / cols);
  const w = Math.max(0, width - edge * 2 - gap * (cols - 1));
  const h = Math.max(0, height - top - edge - gap * (rows - 1));
  return Array.from({ length: count }, (_, i) => {
    const col = i % cols,
      row = Math.floor(i / cols);
    const x = Math.floor((col * w) / cols) + edge + col * gap;
    const y = Math.floor((row * h) / rows) + top + row * gap + toolsHeight;
    return {
      x,
      y,
      width: Math.floor(((col + 1) * w) / cols) - Math.floor((col * w) / cols),
      height: Math.max(
        0,
        Math.floor(((row + 1) * h) / rows) - Math.floor((row * h) / rows) - toolsHeight,
      ),
    };
  });
}

export function responsiveMetrics(
  ready: boolean,
  bounds: { width: number; height: number },
  target: { width: number; height: number; dpr: number },
  mobile: boolean,
) {
  if (!ready || bounds.width < 1 || bounds.height < 1) return null;
  const size = { width: target.width, height: target.height };
  const scale = Math.min(1, bounds.width / size.width, bounds.height / size.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  // DevTools 프로토콜의 Emulation.setDeviceMetricsOverride 파라미터입니다.
  return {
    key: [size.width, size.height, target.dpr, mobile, scale].join(':'),
    params: {
      width: size.width,
      height: size.height,
      screenWidth: size.width,
      screenHeight: size.height,
      deviceScaleFactor: target.dpr,
      mobile,
      scale,
      // 네이티브 뷰를 프레임 경계에 맞춰 유지합니다. 그렇지 않으면 페이지가 전체 기기 크기로 캔버스 위에 배경을 그립니다.
      dontSetVisibleSize: true,
    },
  };
}

import { webURL } from '../shared/model.ts';
import { capabilityProbe } from './probe.ts';

export type Viewport = { width: number; height: number };
export type BrowserName = 'Chrome' | 'Safari';
export type Snapshot = {
  version: string;
  size: Viewport;
  png: string;
  features: Record<string, boolean>;
};
export type CompareResult = ({ browser: BrowserName; ok: true } & Snapshot) |
  { browser: BrowserName; ok: false; reason: string };
export type CaptureRunner = (url: string, size: Viewport, signal: AbortSignal) => Promise<Snapshot>;

export const viewportChoices = [
  { id: 'mobile', name: '모바일 · 390 × 844', width: 390, height: 844 },
  { id: 'tablet', name: '태블릿 · 768 × 1024', width: 768, height: 1024 },
  { id: 'desktop', name: '데스크톱 · 1280 × 720', width: 1280, height: 720 },
  { id: 'wide', name: '데스크톱 · 1440 × 900', width: 1440, height: 900 },
] as const;

export function comparisonInput(address: unknown, preset: unknown) {
  const size = viewportChoices.find(p => p.id === preset);
  if (!size) throw new Error('비교할 화면 크기를 골라 주세요.');
  return { url: webURL(address), size: { width: size.width, height: size.height } };
}

export const pageProbe = `({ width: innerWidth, height: innerHeight, href: location.href, ready: document.readyState, features: ${capabilityProbe} })`;

export function readPageProbe(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('페이지 상태를 읽지 못했어요.');
  const data = value as { width?: unknown; height?: unknown; href?: unknown; ready?: unknown; features?: unknown };
  const { width, height } = data;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1 || width > 32768 ||
      typeof height !== 'number' || !Number.isInteger(height) || height < 1 || height > 32768 ||
      typeof data.href !== 'string' || !/^https?:\/\//i.test(data.href)) throw new Error('웹페이지 크기를 확인하지 못했어요.');
  const features: Record<string, boolean> = {};
  if (data.features && typeof data.features === 'object') {
    for (const [key, supported] of Object.entries(data.features).slice(0, 30)) {
      if (typeof supported === 'boolean' && key.length < 96 && key !== '__proto__') features[key] = supported;
    }
  }
  return { size: { width, height }, features, ready: data.ready === 'complete' || data.ready === 'interactive' };
}
export function screenshotPNG(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('iVBORw0KGgo') || value.length > 16_000_000 || !/^[A-Za-z0-9+/=]+$/.test(value)) {
    throw new Error('PNG 캡처를 가져오지 못했어요.');
  }
  return value;
}
export function correctedWindow(outer: Viewport, actual: Viewport, target: Viewport): Viewport {
  const bound = (n: number) => Math.max(160, Math.min(2400, Math.round(n)));
  return {
    width: bound(outer.width + target.width - actual.width),
    height: bound(outer.height + target.height - actual.height),
  };
}
export async function runComparison(url: string, size: Viewport, runners: Record<BrowserName, CaptureRunner>, signal: AbortSignal): Promise<CompareResult[]> {
  return await Promise.all((['Chrome', 'Safari'] as const).map(async browser => {
    try {
      const result = await runners[browser](url, size, AbortSignal.any([signal, AbortSignal.timeout(45_000)]));
      return { browser, ok: true, ...result } as const;
    } catch (error) {
      const reason = error instanceof Error ? error.message : '브라우저를 실행하지 못했어요.';
      return { browser, ok: false, reason: reason.slice(0, 220) } as const;
    }
  }));
}

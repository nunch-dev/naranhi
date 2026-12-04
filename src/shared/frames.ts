export type FrameSize = { width: number; height: number };
export type FrameRect = FrameSize & { x: number; y: number };

export const MIN_FRAME_WIDTH = 360;

// Each device opens at a fixed zoom the user can then drag larger or smaller.
export function defaultFrameScale(screen: FrameSize) {
  return screen.width < 520 ? 0.8 : screen.width < 1000 ? 0.6 : 0.5;
}

// Clamp only the displayed scale. The preset dimensions used by the site
// remain unchanged when a card is resized, scrolled, or moved to another row.
export function fitFrame(screen: FrameSize, available: FrameSize, requested: number) {
  const ceiling = Math.max(0, Math.min(2, available.width / screen.width, available.height / screen.height));
  const floor = Math.min(ceiling, Math.max(0.12, MIN_FRAME_WIDTH / screen.width));
  const scale = Math.min(ceiling, Math.max(floor, Number.isFinite(requested) ? requested : defaultFrameScale(screen)));
  return { width: Math.floor(screen.width * scale + 1e-9), height: Math.floor(screen.height * scale + 1e-9), scale };
}

export function dragFrameScale(start: number, screen: FrameSize, dx: number, dy: number) {
  const horizontal = dx / screen.width, vertical = dy / screen.height;
  return start + (Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical);
}

export function fitWindowScale(screen: FrameSize, available: FrameSize): number {
  return fitFrame(screen, available, 2).scale;
}

export function stepFrameScale(current: number, direction: 1 | -1): number {
  const safe = Number.isFinite(current) && current > 0 ? current : 0.5;
  const stepped =
    direction > 0
      ? Math.floor(safe * 10 + 1e-6 + 1) / 10
      : Math.ceil(safe * 10 - 1e-6 - 1) / 10;
  return Math.min(2, Math.max(0.12, Math.round(stepped * 100) / 100));
}

export function fitAllFramesScales(
  screens: readonly FrameSize[],
  available: FrameSize,
  gap: number
): number[] {
  if (!screens.length) return [];
  if (screens.length === 1) return [fitWindowScale(screens[0], available)];
  const totalWidthAt = (requested: number) =>
    screens.reduce((sum, s) => sum + Math.max(MIN_FRAME_WIDTH, fitFrame(s, available, requested).width), 0) +
    gap * (screens.length - 1);
  if (totalWidthAt(2) <= available.width) {
    return screens.map(s => fitFrame(s, available, 2).scale);
  }
  if (totalWidthAt(0.12) >= available.width) {
    return screens.map(s => fitFrame(s, available, 0.12).scale);
  }
  let lo = 0.12;
  let hi = 2;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (totalWidthAt(mid) <= available.width) lo = mid;
    else hi = mid;
  }
  return screens.map(s => fitFrame(s, available, lo).scale);
}

export function frameRect(value: unknown): FrameRect | undefined {
  if (!value || typeof value !== 'object') return;
  const { x, y, width, height } = value as FrameRect;
  if (![x, y, width, height].every(v => Number.isFinite(v) && Math.abs(v) <= 32768) || width < 0 || height < 0) return;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export type VisibleFrameBounds = FrameRect & { offsetX: number; offsetY: number };

export function visibleFrameBounds(rect: FrameRect, viewport: FrameSize): VisibleFrameBounds | undefined {
  // Clip partially off-screen frames inside a native container view so they stay visible
  // without overlapping the app toolbar or losing page alignment.
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(viewport.width, rect.x + rect.width);
  const bottom = Math.min(viewport.height, rect.y + rect.height);
  const width = right - left;
  const height = bottom - top;
  if (width < 1 || height < 1) return;
  return { x: left, y: top, width, height, offsetX: rect.x - left, offsetY: rect.y - top };
}

export function movedFrameOrder<T>(items: readonly T[], from: number, to: number): T[] | undefined {
  if (![from, to].every(i => Number.isInteger(i) && i >= 0 && i < items.length) || from === to) return;
  const result = [...items];
  const item = result.splice(from, 1)[0];
  result.splice(to, 0, item);
  return result;
}

export function frameDropIndex(count: number, from: number, over: number, side: 'before' | 'after'): number | undefined {
  if (![from, over].every(i => Number.isInteger(i) && i >= 0 && i < count) || from === over) return;
  const boundary = over + (side === 'after' ? 1 : 0);
  const insertion = boundary - (from < boundary ? 1 : 0);
  return insertion !== from ? insertion : undefined;
}

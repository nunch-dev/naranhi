export type FrameSize = { width: number; height: number };
export type FrameRect = FrameSize & { x: number; y: number };

// Each device opens at a fixed zoom the user can then drag larger or smaller.
export function defaultFrameScale(screen: FrameSize) {
  return screen.width < 520 ? 0.8 : screen.width < 1000 ? 0.6 : 0.5;
}

// Clamp only the displayed scale. The preset dimensions used by the site
// remain unchanged when a card is resized, scrolled, or moved to another row.
export function fitFrame(screen: FrameSize, available: FrameSize, requested: number) {
  const ceiling = Math.max(0, Math.min(2, available.width / screen.width, available.height / screen.height));
  const floor = Math.min(0.12, ceiling);
  const scale = Math.min(ceiling, Math.max(floor, Number.isFinite(requested) ? requested : defaultFrameScale(screen)));
  return { width: Math.floor(screen.width * scale + 1e-9), height: Math.floor(screen.height * scale + 1e-9), scale };
}

export function dragFrameScale(start: number, screen: FrameSize, dx: number, dy: number) {
  const horizontal = dx / screen.width, vertical = dy / screen.height;
  return start + (Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical);
}

export function frameRect(value: unknown): FrameRect | undefined {
  if (!value || typeof value !== 'object') return;
  const { x, y, width, height } = value as FrameRect;
  if (![x, y, width, height].every(v => Number.isFinite(v) && Math.abs(v) <= 32768) || width < 0 || height < 0) return;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export function visibleFrameBounds(rect: FrameRect, viewport: FrameSize): FrameRect | undefined {
  // Native views sit above the HTML shell. Do not let a clipped top/left
  // edge render over the toolbar or misalign the underlying page hit area.
  if (rect.x < 0 || rect.y < 0) return;
  const width = Math.min(rect.width, viewport.width - rect.x);
  const height = Math.min(rect.height, viewport.height - rect.y);
  if (width < 1 || height < 1) return;
  return { ...rect, width, height };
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

import { frameRect, visibleFrameBounds } from '../../shared/frames.ts';
import type { FrameRect } from '../../shared/frames.ts';
import { paneGrid } from '../../shared/model.ts';

export type FrameScene = { viewport: FrameRect; frames: Map<string, FrameRect>; dragging: boolean };

// A malformed scene returns undefined so the caller keeps its previous scene;
// individual stale or malformed entries are skipped instead.
export function parseFrameScene(payload: unknown, activeIds: readonly string[]): FrameScene | undefined {
  if (!payload || typeof payload !== 'object') return;
  const value = payload as { viewport?: unknown; frames?: unknown; dragging?: unknown };
  const viewport = frameRect(value.viewport);
  if (!viewport || !Array.isArray(value.frames) || value.frames.length > activeIds.length) return;
  const ids = new Set(activeIds);
  const frames = new Map<string, FrameRect>();
  for (const entry of value.frames) {
    if (!entry || !ids.has(entry.id)) continue;
    const rect = frameRect(entry.rect);
    if (rect) frames.set(entry.id, rect);
  }
  return { viewport, frames, dragging: value.dragging === true };
}

// Keep native contents out of the app toolbar, the console dock and past the window edge.
export function frameSceneArea(viewport: FrameRect, windowWidth: number, workHeight: number): FrameRect {
  const x = Math.max(0, viewport.x), y = Math.max(paneGrid.top, viewport.y);
  return {
    x, y,
    width: Math.max(0, Math.min(viewport.width, windowWidth - x)),
    height: Math.max(0, Math.min(viewport.height, workHeight - y)),
  };
}

export function nativeFrameBounds(rect: FrameRect, area: FrameRect): { clip: FrameRect; view: FrameRect } | undefined {
  const visible = visibleFrameBounds(rect, area);
  if (!visible) return;
  return {
    clip: { x: area.x + visible.x, y: area.y + visible.y, width: visible.width, height: visible.height },
    view: { x: visible.offsetX, y: visible.offsetY, width: rect.width, height: rect.height },
  };
}

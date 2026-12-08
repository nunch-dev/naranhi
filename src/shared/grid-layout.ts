export type StripItem = { id: string; width: number; height: number };
export type StripPlacement = { id: string; x: number; y: number; width: number; height: number };

export const STRIP_GAP = 18;

export function layoutHorizontalStrip(
  items: readonly StripItem[],
  gap = STRIP_GAP,
): {
  placements: StripPlacement[];
  totalWidth: number;
  maxHeight: number;
} {
  let x = 0;
  let maxHeight = 0;
  const placements: StripPlacement[] = [];
  for (const item of items) {
    const width = Math.max(0, item.width);
    const height = Math.max(0, item.height);
    placements.push({ id: item.id, x, y: 0, width, height });
    x += width + gap;
    if (height > maxHeight) maxHeight = height;
  }
  const totalWidth = placements.length ? x - gap : 0;
  return { placements, totalWidth, maxHeight };
}

export function reorderHorizontalIndex(
  placements: readonly StripPlacement[],
  draggedId: string,
  draggedCenterX: number,
): number {
  const rest = placements.filter(p => p.id !== draggedId);
  let targetIndex = 0;
  for (const item of rest) {
    const center = item.x + item.width / 2;
    if (draggedCenterX > center) targetIndex++;
  }
  return targetIndex;
}

export function previewHorizontalStrip(
  items: readonly StripItem[],
  draggedId: string,
  targetIndex: number,
  gap = STRIP_GAP,
): {
  placements: StripPlacement[];
  totalWidth: number;
  maxHeight: number;
} {
  const dragged = items.find(i => i.id === draggedId);
  if (!dragged) return layoutHorizontalStrip(items, gap);
  const rest = items.filter(i => i.id !== draggedId);
  const clamped = Math.max(0, Math.min(rest.length, Math.round(targetIndex)));
  const reordered = [...rest.slice(0, clamped), dragged, ...rest.slice(clamped)];
  return layoutHorizontalStrip(reordered, gap);
}

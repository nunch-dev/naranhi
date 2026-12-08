import { defaultFrameScale, fitAllFramesScales, fitFrame, fitWindowScale, MIN_FRAME_WIDTH } from '../../../shared/frames.ts';
import type { FrameSize } from '../../../shared/frames.ts';
import { layoutHorizontalStrip, previewHorizontalStrip, STRIP_GAP } from '../../../shared/grid-layout.ts';
import type { StripItem, StripPlacement } from '../../../shared/grid-layout.ts';
import type { ScalePreset } from '../../../shared/ipc.ts';
import { paneGrid } from '../../../shared/model.ts';

const FRAME_FOOTER_HEIGHT = 36;
export const RESPONSIVE_CARD_CHROME_HEIGHT = paneGrid.toolsHeight + FRAME_FOOTER_HEIGHT;
const scaleMultipliers: Record<ScalePreset, number> = {
  compact: 0.82,
  standard: 1,
  large: 1.18,
};

export type FitMode = 'manual' | 'fit-all' | 'fit-height';
export type DragPreview = { id: string; originX: number; targetIndex: number };
export type LayoutItem = { id: string; preset?: { screen: FrameSize } };

export function frameScaleMultiplier(preset: ScalePreset) {
  return scaleMultipliers[preset] ?? 1;
}

export function frameCapacity(canvas: FrameSize, jumpHeight: number): FrameSize {
  return {
    width: Math.max(0, canvas.width - 40),
    height: Math.max(0, canvas.height - jumpHeight - (RESPONSIVE_CARD_CHROME_HEIGHT + 32)),
  };
}

// Sizes every preview, orders the strip (an unconfirmed move wins over the
// incoming order), and keeps a dragged card at its origin while the rest preview the drop.
export function layoutFrames({
  items,
  capacity,
  scales,
  scaleMultiplier,
  fitMode,
  optimisticOrderIds,
  dragPreview,
}: {
  items: readonly LayoutItem[];
  capacity: FrameSize;
  scales: ReadonlyMap<string, number>;
  scaleMultiplier: number;
  fitMode: FitMode;
  optimisticOrderIds: readonly string[] | null;
  dragPreview: DragPreview | null;
}) {
  const autoFitScales =
    fitMode === 'fit-all'
      ? fitAllFramesScales(
          items.map(i => i.preset?.screen ?? { width: MIN_FRAME_WIDTH, height: 240 }),
          capacity,
          STRIP_GAP
        )
      : null;
  const frames = items.map((item, idx) => {
    const screen = item.preset?.screen;
    if (!screen) return { width: MIN_FRAME_WIDTH, height: 240, scale: 1 };
    const targetScale =
      fitMode === 'fit-all'
        ? (autoFitScales?.[idx] ?? defaultFrameScale(screen) * scaleMultiplier)
        : fitMode === 'fit-height'
          ? fitWindowScale(screen, capacity)
          : scales.get(item.id) ?? defaultFrameScale(screen) * scaleMultiplier;
    return fitFrame(screen, capacity, targetScale);
  });
  const baseStripItems: StripItem[] = items.map((item, i) => ({
    id: item.id,
    width: Math.max(MIN_FRAME_WIDTH, frames[i].width),
    height: frames[i].height + RESPONSIVE_CARD_CHROME_HEIGHT,
  }));
  let stripItems = baseStripItems;
  if (optimisticOrderIds && optimisticOrderIds.length === baseStripItems.length) {
    const byId = new Map(baseStripItems.map(item => [item.id, item]));
    const reordered = optimisticOrderIds
      .map(id => byId.get(id))
      .filter((item): item is StripItem => Boolean(item));
    if (reordered.length === baseStripItems.length) {
      stripItems = reordered;
    }
  }
  const strip = layoutHorizontalStrip(stripItems, STRIP_GAP);
  const placementById = new Map<string, StripPlacement>();
  if (dragPreview && stripItems.some(i => i.id === dragPreview.id)) {
    const preview = previewHorizontalStrip(stripItems, dragPreview.id, dragPreview.targetIndex, STRIP_GAP);
    for (const p of preview.placements) {
      placementById.set(p.id, p.id === dragPreview.id ? { ...p, x: dragPreview.originX } : p);
    }
  } else {
    for (const p of strip.placements) {
      placementById.set(p.id, p);
    }
  }
  return { frames, stripItems, strip, placementById };
}

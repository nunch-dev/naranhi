import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  frameCapacity,
  frameScaleMultiplier,
  layoutFrames,
  RESPONSIVE_CARD_CHROME_HEIGHT,
} from '../renderer/features/canvas/frame-layout.ts';
import type { DragPreview, FitMode, LayoutItem } from '../renderer/features/canvas/frame-layout.ts';
import { MIN_FRAME_WIDTH } from '../shared/frames.ts';
import { STRIP_GAP } from '../shared/grid-layout.ts';

const desktop = { width: 1440, height: 900 };
const capacity = { width: 2000, height: 1200 };
const items: LayoutItem[] = [
  { id: 'a', preset: { screen: desktop } },
  { id: 'b', preset: { screen: desktop } },
  { id: 'c' },
];
const layout = (options: {
  fitMode?: FitMode;
  scales?: Map<string, number>;
  optimisticOrderIds?: string[] | null;
  dragPreview?: DragPreview | null;
}) =>
  layoutFrames({
    items,
    capacity,
    scales: options.scales ?? new Map([['b', 0.3]]),
    scaleMultiplier: frameScaleMultiplier('large'),
    fitMode: options.fitMode ?? 'manual',
    optimisticOrderIds: options.optimisticOrderIds ?? null,
    dragPreview: options.dragPreview ?? null,
  });
const xs = (placements: Iterable<{ id: string; x: number }>) =>
  Object.fromEntries([...placements].map(p => [p.id, p.x]));

test('capacity leaves room for card chrome and frame shortcuts and never goes negative', () => {
  assert.deepEqual(frameCapacity({ width: 1200, height: 680 }, 40), {
    width: 1160,
    height: 680 - 40 - RESPONSIVE_CARD_CHROME_HEIGHT - 32,
  });
  assert.deepEqual(frameCapacity({ width: 10, height: 10 }, 40), { width: 0, height: 0 });
});

test('manual sizing keeps a stored scale and otherwise scales the preset default by the size preset', () => {
  const { frames, stripItems } = layout({});
  assert.deepEqual(frames, [
    { width: 849, height: 531, scale: 0.59 },
    { width: 432, height: 270, scale: 0.3 },
    { width: MIN_FRAME_WIDTH, height: 240, scale: 1 },
  ]);
  assert.deepEqual(
    stripItems.map(item => [item.width, item.height]),
    [
      [849, 531 + RESPONSIVE_CARD_CHROME_HEIGHT],
      [432, 270 + RESPONSIVE_CARD_CHROME_HEIGHT],
      [MIN_FRAME_WIDTH, 240 + RESPONSIVE_CARD_CHROME_HEIGHT],
    ],
  );
});

test('fit modes ignore stored scales: fit-height fills the height, fit-all fits the strip in the width', () => {
  const tall = layout({ fitMode: 'fit-height' }).frames;
  assert.ok(
    tall.slice(0, 2).every(f => f.height <= capacity.height && f.height >= capacity.height - 1),
    'Fit-height must fill the available height',
  );
  const all = layout({ fitMode: 'fit-all' });
  assert.equal(all.frames[0].scale, all.frames[1].scale);
  assert.ok(all.strip.totalWidth <= capacity.width);
  assert.ok(all.strip.totalWidth > capacity.width - 40, 'Fit-all must use the available width');
});

test('an unconfirmed move orders the strip until the ids no longer match the frames', () => {
  const moved = layout({ optimisticOrderIds: ['c', 'a', 'b'] });
  assert.deepEqual(
    moved.stripItems.map(item => item.id),
    ['c', 'a', 'b'],
  );
  assert.deepEqual(xs(moved.placementById.values()), {
    c: 0,
    a: MIN_FRAME_WIDTH + STRIP_GAP,
    b: MIN_FRAME_WIDTH + 849 + STRIP_GAP * 2,
  });
  for (const stale of [
    ['c', 'a'],
    ['c', 'a', 'gone'],
  ]) {
    assert.deepEqual(
      layout({ optimisticOrderIds: stale }).stripItems.map(item => item.id),
      ['a', 'b', 'c'],
    );
  }
});

test('a dragged card stays at its origin while the others preview the drop', () => {
  const dragged = layout({ dragPreview: { id: 'a', originX: 37, targetIndex: 2 } });
  assert.deepEqual(xs(dragged.placementById.values()), { b: 0, c: 432 + STRIP_GAP, a: 37 });
  assert.deepEqual(
    dragged.strip.placements.map(p => p.id),
    ['a', 'b', 'c'],
    'The committed strip keeps its order during a drag',
  );
  const missing = layout({ dragPreview: { id: 'gone', originX: 37, targetIndex: 0 } });
  assert.deepEqual(xs(missing.placementById.values()), xs(missing.strip.placements));
});

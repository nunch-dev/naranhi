import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  layoutHorizontalStrip,
  previewHorizontalStrip,
  reorderHorizontalIndex,
  STRIP_GAP,
} from '../shared/grid-layout.ts';

test('layoutHorizontalStrip places all cards in a single horizontal row (y === 0)', () => {
  const items = [
    { id: 'a', width: 360, height: 580 },
    { id: 'b', width: 460, height: 640 },
    { id: 'c', width: 720, height: 500 },
  ];
  const strip = layoutHorizontalStrip(items);
  assert.equal(strip.placements.length, 3);
  assert.ok(strip.placements.every(p => p.y === 0));
  assert.equal(strip.placements[0].x, 0);
  assert.equal(strip.placements[1].x, 360 + STRIP_GAP);
  assert.equal(strip.placements[2].x, 360 + STRIP_GAP + 460 + STRIP_GAP);
  assert.equal(strip.totalWidth, 360 + 460 + 720 + STRIP_GAP * 2);
  assert.equal(strip.maxHeight, 640);
});

test('reorderHorizontalIndex and previewHorizontalStrip shift cards left and right smoothly', () => {
  const items = [
    { id: 'a', width: 360, height: 500 },
    { id: 'b', width: 400, height: 500 },
    { id: 'c', width: 400, height: 500 },
  ];
  const base = layoutHorizontalStrip(items).placements;
  assert.equal(reorderHorizontalIndex(base, 'a', 1100), 2);
  assert.equal(reorderHorizontalIndex(base, 'c', 100), 0);

  const preview = previewHorizontalStrip(items, 'a', 2);
  assert.deepEqual(
    preview.placements.map(p => p.id),
    ['b', 'c', 'a'],
  );
  assert.ok(preview.placements.every(p => p.y === 0));
});

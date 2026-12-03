import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dragFrameScale, fitFrame, frameRect, frameDropIndex, movedFrameOrder, visibleFrameBounds } from '../shared/frames.ts';

test('resizing keeps each portrait or landscape preset within one pixel of its ratio', () => {
  for (const screen of [{ width: 360, height: 800 }, { width: 890, height: 626 }, { width: 1440, height: 900 }]) {
    for (const zoom of [0.1, 0.4, 0.7, 1, 3, NaN]) {
      const chosen = fitFrame(screen, { width: 1000, height: 580 }, zoom);
      assert.ok(chosen.width <= 1000 && chosen.height <= 580);
      assert.ok(Math.abs(chosen.width - screen.width * chosen.scale) < 1);
      assert.ok(Math.abs(chosen.height - screen.height * chosen.scale) < 1);
    }
  }
});
test('drag delta controls scale without modifying the original device size', () => {
  const d = { width: 360, height: 800 };
  assert.equal(dragFrameScale(0.5, d, 36, 0), 0.6);
  assert.equal(dragFrameScale(0.5, d, 0, -80), 0.4);
  assert.deepEqual(d, { width: 360, height: 800 });
  assert.ok(fitFrame(d, { width: 200, height: 320 }, 2).scale < 0.5);
});
test('scrolled-off native views cannot cover the toolbar or scrollbar', () => {
  const area = { width: 600, height: 500 };
  assert.equal(visibleFrameBounds({ x: 16, y: -1, width: 180, height: 220 }, area), undefined);
  assert.equal(visibleFrameBounds({ x: 16, y: 500, width: 180, height: 220 }, area), undefined);
  assert.deepEqual(visibleFrameBounds({ x: 16, y: 310, width: 180, height: 220 }, area),
    { x: 16, y: 310, width: 180, height: 190 });
  assert.equal(frameRect({ x: 0, y: Infinity, width: 1, height: 1 }), undefined);
});

test('reordering preserves frame objects without mutating original order', () => {
  const left = { id: 'phone', scale: 0.5 }, middle = { id: 'tablet', scale: 0.4 }, right = { id: 'desktop', scale: 0.2 };
  const initial = [left, middle, right];
  assert.deepEqual(movedFrameOrder(initial, 0, 2), [middle, right, left]);
  assert.deepEqual(movedFrameOrder(initial, 2, 0), [right, left, middle]);
  assert.deepEqual(initial, [left, middle, right]);
  assert.equal(movedFrameOrder(initial, -1, 0), undefined);
  assert.equal(movedFrameOrder(initial, 0, 0), undefined);
});

test('move and drop reject malformed numeric indices in either position', () => {
  const frames = ['phone', 'tablet', 'desktop'];
  for (const index of [0.5, NaN, Infinity]) {
    assert.equal(movedFrameOrder(frames, index, 1), undefined);
    assert.equal(movedFrameOrder(frames, 1, index), undefined);
    assert.equal(frameDropIndex(frames.length, index, 1, 'before'), undefined);
    assert.equal(frameDropIndex(frames.length, 1, index, 'after'), undefined);
  }
});

test('drop marker and destination use the same before/after insertion index', () => {
  assert.equal(frameDropIndex(5, 0, 2, 'before'), 1);
  assert.equal(frameDropIndex(5, 0, 2, 'after'), 2);
  assert.equal(frameDropIndex(5, 4, 1, 'before'), 1);
  assert.equal(frameDropIndex(5, 4, 1, 'after'), 2);
});

test('dropping on the near side of either neighbor is a no-op', () => {
  assert.equal(frameDropIndex(5, 0, 1, 'before'), undefined);
  assert.equal(frameDropIndex(5, 1, 0, 'after'), undefined);
});

test('dropping on the source frame is a no-op', () => {
  assert.equal(frameDropIndex(5, 4, 4, 'after'), undefined);
});

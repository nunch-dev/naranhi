import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dragFrameScale, fitFrame, frameRect, visibleFrameBounds } from './frames.ts';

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

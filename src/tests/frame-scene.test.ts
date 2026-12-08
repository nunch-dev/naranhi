import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameSceneArea, nativeFrameBounds, parseFrameScene } from '../main/panes/frame-scene.ts';
import { paneGrid } from '../shared/model.ts';

const ids = ['phone', 'tablet', 'desktop'];
const viewport = { x: 0, y: 120, width: 1200, height: 600 };
const rect = (x: number, y: number) => ({ x, y, width: 180, height: 220 });

for (const [reason, payload] of [
  ['the payload is missing', undefined],
  ['the payload is not an object', 'scene'],
  ['the viewport is missing', { frames: [] }],
  ['the viewport is not finite', { viewport: { ...viewport, width: Infinity }, frames: [] }],
  ['the viewport has a negative size', { viewport: { ...viewport, height: -1 }, frames: [] }],
  ['the frames are not a list', { viewport, frames: { phone: rect(0, 0) } }],
  [
    'there are more frames than live panes',
    { viewport, frames: ['a', 'b', 'c', 'd'].map(id => ({ id, rect: rect(0, 0) })) },
  ],
] as const) {
  test(`the scene is rejected so the previous one stays when ${reason}`, () => {
    assert.equal(parseFrameScene(payload, ids), undefined);
  });
}

test('an empty frame list is a valid scene that hides every pane', () => {
  assert.deepEqual(parseFrameScene({ viewport, frames: [] }, ids), {
    viewport,
    frames: new Map(),
    dragging: false,
  });
});

test('malformed or stale entries are skipped while valid entries are kept and rounded', () => {
  const scene = parseFrameScene(
    {
      viewport: { x: 0.4, y: 119.6, width: 1200, height: 600 },
      frames: [
        null,
        { id: 'removed', rect: rect(0, 0) },
        { id: 'tablet', rect: { ...rect(0, 0), width: NaN } },
        { id: 'phone', rect: { x: 10.4, y: 20.6, width: 180, height: 220 } },
      ],
      dragging: 'true',
    },
    [...ids, 'laptop'],
  );

  assert.deepEqual(scene, {
    viewport,
    frames: new Map([['phone', { x: 10, y: 21, width: 180, height: 220 }]]),
    dragging: false,
  });
});

test('only a literal true marks the scene as dragging', () => {
  assert.equal(parseFrameScene({ viewport, frames: [], dragging: true }, ids)?.dragging, true);
  assert.equal(parseFrameScene({ viewport, frames: [], dragging: 1 }, ids)?.dragging, false);
});

test('a duplicated pane keeps its last valid rectangle', () => {
  const scene = parseFrameScene(
    {
      viewport,
      frames: [
        { id: 'phone', rect: rect(0, 0) },
        { id: 'phone', rect: rect(200, 0) },
        { id: 'phone', rect: { x: 'bad' } },
      ],
    },
    ids,
  );

  assert.deepEqual(scene?.frames, new Map([['phone', rect(200, 0)]]));
});

test('the native area stays below the toolbar, inside the window and above the console', () => {
  assert.deepEqual(frameSceneArea({ x: -20, y: 40, width: 1200, height: 900 }, 1000, 668), {
    x: 0,
    y: paneGrid.top,
    width: 1000,
    height: 668 - paneGrid.top,
  });
  assert.deepEqual(frameSceneArea({ x: 16, y: 120, width: 600, height: 500 }, 1000, 768), {
    x: 16,
    y: 120,
    width: 600,
    height: 500,
  });
  assert.deepEqual(frameSceneArea({ x: 16, y: 120, width: 600, height: 500 }, 400, 300), {
    x: 16,
    y: 120,
    width: 384,
    height: 180,
  });
  assert.deepEqual(frameSceneArea({ x: 1200, y: 900, width: 600, height: 500 }, 1000, 768), {
    x: 1200,
    y: 900,
    width: 0,
    height: 0,
  });
});

test('native clip bounds follow the visible part while the page keeps its full size and offset', () => {
  const area = { x: 16, y: 120, width: 600, height: 500 };

  assert.deepEqual(nativeFrameBounds(rect(40, 30), area), {
    clip: { x: 56, y: 150, width: 180, height: 220 },
    view: { x: 0, y: 0, width: 180, height: 220 },
  });
  assert.deepEqual(nativeFrameBounds(rect(-60, -1), area), {
    clip: { x: 16, y: 120, width: 120, height: 219 },
    view: { x: -60, y: -1, width: 180, height: 220 },
  });
  assert.deepEqual(nativeFrameBounds(rect(16, 310), area), {
    clip: { x: 32, y: 430, width: 180, height: 190 },
    view: { x: 0, y: 0, width: 180, height: 220 },
  });
});

test('frames scrolled fully out of the area or into an empty area have no native bounds', () => {
  const area = { x: 16, y: 120, width: 600, height: 500 };
  assert.equal(nativeFrameBounds(rect(-180, 20), area), undefined);
  assert.equal(nativeFrameBounds(rect(16, 500), area), undefined);
  assert.equal(nativeFrameBounds(rect(0, 0), { ...area, height: 0 }), undefined);
});

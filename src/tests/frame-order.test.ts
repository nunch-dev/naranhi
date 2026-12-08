import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveResponsiveOrder } from '../main/panes/frame-order.ts';

const ids = ['phone', 'tablet', 'desktop'] as const;
const active = Object.freeze(ids.map(id => Object.freeze({ id, view: {} })));
const selected = Object.freeze(ids.map(id => Object.freeze({ id, profile: 'shared' })));

for (const [direction, source, target, indices] of [
  ['forward', 'phone', 'desktop', [1, 2, 0]],
  ['backward', 'desktop', 'phone', [2, 0, 1]],
] as const) {
  test(`moving ${direction} reorders both lists without replacing objects or changing inputs`, () => {
    const result = moveResponsiveOrder(active, selected, source, target);

    assert.ok(result);
    const expectedIds = indices.map(index => ids[index]);
    assert.deepEqual(
      result.active.map(pane => pane.id),
      expectedIds,
    );
    assert.deepEqual(
      result.selected.map(selection => selection.id),
      expectedIds,
    );
    for (const [position, index] of indices.entries()) {
      assert.equal(result.active[position], active[index]);
      assert.equal(result.selected[position], selected[index]);
    }
    assert.deepEqual(
      active.map(pane => pane.id),
      ids,
    );
    assert.deepEqual(
      selected.map(selection => selection.id),
      ids,
    );
  });
}

for (const [reason, source, target] of [
  ['the IDs are the same', 'phone', 'phone'],
  ['the source is missing', undefined, 'phone'],
  ['the source is stale', 'removed', 'phone'],
  ['the target is stale', 'phone', 'removed'],
  ['the source is not a string', ['phone'], 'desktop'],
  ['the target is not a string', 'phone', ['desktop']],
] as const) {
  test(`the pair is not moved when ${reason}`, () => {
    assert.equal(moveResponsiveOrder(active, selected, source, target), undefined);
  });
}

test('the pair is not moved when only the live panes have the destination slot', () => {
  assert.equal(moveResponsiveOrder(active, selected.slice(0, 2), 'phone', 'desktop'), undefined);
});

test('the pair can move within slots present in a shorter selection', () => {
  const result = moveResponsiveOrder(active, selected.slice(0, 2), 'phone', 'tablet');

  assert.ok(result);
  assert.deepEqual(
    result.active.map(pane => pane.id),
    ['tablet', 'phone', 'desktop'],
  );
  assert.deepEqual(
    result.selected.map(selection => selection.id),
    ['tablet', 'phone'],
  );
});

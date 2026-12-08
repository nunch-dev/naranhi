import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFrameConsole } from '../main/panes/frame-console.ts';
import type { ConsoleEntry } from '../shared/ipc.ts';

const row = { paneId: 'pane', label: '1. Device · 접힘', level: 'info', message: 'first' } as const;

test('publishes one whole snapshot per batch, preserving the label at emission', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const snapshots: ConsoleEntry[][] = [];
  const history = createFrameConsole(entries => snapshots.push(entries));
  const source = {};
  history.record(source, row);
  history.record(source, { ...row, label: '2. Device · 펼침', message: 'second' });
  assert.equal(snapshots.length, 0);
  t.mock.timers.runAll();
  history.record(source, { ...row, label: '2. Device · 펼침', message: 'third' });
  t.mock.timers.runAll();

  assert.deepEqual(
    snapshots.map(entries => entries.map(({ label, message }) => [label, message])),
    [
      [
        ['1. Device · 접힘', 'first'],
        ['2. Device · 펼침', 'second'],
      ],
      [
        ['1. Device · 접힘', 'first'],
        ['2. Device · 펼침', 'second'],
        ['2. Device · 펼침', 'third'],
      ],
    ],
  );
});

test('purging one contents instance cannot retarget its entries to a replacement', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const snapshots: ConsoleEntry[][] = [];
  const history = createFrameConsole(entries => snapshots.push(entries));
  const original = {},
    replacement = {};
  history.record(original, row);
  history.record(replacement, row);
  const [stale, current] = history.snapshot();
  t.mock.timers.runAll();

  history.purge(original);
  t.mock.timers.runAll();

  assert.deepEqual(snapshots.at(-1), [current]);
  assert.equal(history.sourceFor(stale.id), undefined);
  assert.equal(history.sourceFor(current.id), replacement);
});

test('retains only the latest 300 entries and truncates oversized messages', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const history = createFrameConsole(() => {});
  const source = {};
  const oversized = 'x'.repeat(2048);
  history.record(source, row);
  const [stale] = history.snapshot();

  for (let i = 1; i <= 300; i++) history.record(source, { ...row, message: i + oversized });

  const entries = history.snapshot();
  assert.equal(entries.length, 300);
  assert.equal(entries[0].message, '1' + 'x'.repeat(2046) + '…');
  assert.equal(entries[299].message, '300' + 'x'.repeat(2044) + '…');
  assert.equal(history.sourceFor(stale.id), undefined);
});

test('clearing publishes an empty snapshot and does not reuse entry IDs', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const snapshots: ConsoleEntry[][] = [];
  const history = createFrameConsole(entries => snapshots.push(entries));
  const source = {};
  history.record(source, row);
  const [stale] = history.snapshot();
  t.mock.timers.runAll();

  history.clear();
  t.mock.timers.runAll();

  assert.deepEqual(snapshots, [[stale], []]);
  history.record(source, row);
  assert.equal(history.sourceFor(stale.id), undefined);
});

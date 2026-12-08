import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSettings, saveSettings } from '../main/storage/settings.ts';
import {
  defaultSettings,
  isSyncKind,
  parseCustomPreset,
  sanitizeSettings,
} from '../shared/settings.ts';

test('sanitizeSettings recovers safely from malformed payloads and invalid URLs', () => {
  const defaults = defaultSettings();
  assert.deepEqual(sanitizeSettings(null), defaults);

  const sanitized = sanitizeSettings({
    theme: 'invalid',
    showGrid: false,
    scalePreset: 'large',
    gridCompaction: 'free',
    actionSyncEnabled: false,
    defaultMode: 'sessions',
    defaultUrl: 'javascript:alert(1)',
    defaultDevices: [{ id: 'nonexistent', posture: 'closed' }],
    customPresets: [{ name: 'Bad', closed: { width: 50, height: 50, dpr: 2 } }],
  });
  assert.equal(sanitized.theme, 'system');
  assert.equal(sanitized.showGrid, false);
  assert.equal(sanitized.showFoldGuides, true);
  assert.equal(sanitized.scalePreset, 'large');
  assert.equal(sanitized.gridCompaction, 'free');
  assert.deepEqual(sanitized.syncActions, {
    scroll: false,
    click: false,
    input: false,
    navigation: false,
  });
  assert.equal(sanitized.defaultMode, 'sessions');
  assert.equal(sanitized.defaultUrl, '');
  assert.deepEqual(sanitized.defaultDevices, defaults.defaultDevices);
  assert.deepEqual(sanitized.customPresets, []);
});

test('sync settings migrate legacy values and keep valid per-action overrides', () => {
  const enabled = { scroll: true, click: true, input: true, navigation: true };
  const disabled = { scroll: false, click: false, input: false, navigation: false };
  for (const [raw, expected] of [
    [{}, enabled],
    [{ actionSyncEnabled: true }, enabled],
    [{ actionSyncEnabled: false, syncActions: [] }, disabled],
    [
      { actionSyncEnabled: false, syncActions: { click: true, input: 'true', bogus: true } },
      { ...disabled, click: true },
    ],
    [
      { syncActions: { scroll: false, input: false, navigation: 0 } },
      { ...enabled, scroll: false, input: false },
    ],
  ]) {
    const settings = sanitizeSettings(raw);
    assert.deepEqual(settings.syncActions, expected);
    assert.equal(Object.hasOwn(settings, 'actionSyncEnabled'), false);
  }
  assert.equal(isSyncKind('navigation'), true);
  assert.equal(isSyncKind('__proto__'), false);
  assert.equal(isSyncKind('enter'), false);
});

test('parseCustomPreset validates bounds, foldable dimensions, and generates unique IDs', () => {
  const first = parseCustomPreset(
    { name: 'Pocket Test', width: 390, height: 844, dpr: 3, mobile: true },
    [],
  );
  assert.equal(first.id, 'custom-pocket-test');
  assert.equal(first.group, '사용자 정의');
  assert.deepEqual(first.closed, { width: 390, height: 844, dpr: 3 });

  const second = parseCustomPreset(
    { name: 'Pocket Test', width: 420, height: 900, openWidth: 840, openHeight: 900 },
    [first],
  );
  assert.equal(second.id, 'custom-pocket-test-2');
  assert.deepEqual(second.open, { width: 840, height: 900, dpr: 2 });

  assert.throws(() => parseCustomPreset({ name: '', width: 390, height: 844 }, []));
  assert.throws(() => parseCustomPreset({ name: 'Too Small', width: 100, height: 844 }, []));
  assert.throws(() =>
    parseCustomPreset({ name: 'Half Fold', width: 390, height: 844, openWidth: 800 }, []),
  );
});

test('saved default devices migrate in order without truncating or rewriting custom choices', () => {
  const custom = parseCustomPreset(
    { name: 'Medium', width: 400, height: 800, openWidth: 820, openHeight: 810 },
    [],
  );
  const customChoice = { id: custom.id, posture: 'open', orientation: 'landscape' };
  const sanitized = sanitizeSettings({
    customPresets: [custom],
    defaultDevices: [
      { id: 'small', posture: 'open', orientation: 'landscape' },
      { id: 'medium', posture: 'closed', orientation: 'portrait' },
      customChoice,
      { id: 'wide', posture: 'closed', orientation: 'portrait' },
      { id: 'large', posture: 'closed' },
      { id: 'laptop', posture: 'closed' },
      { id: 'android-large', posture: 'closed', orientation: 'diagonal' },
      { id: 'android-compact', posture: 'closed' },
      null,
      { id: '__proto__', posture: 'closed' },
      { id: 'iphone-duo', posture: 'closed' },
      { id: 'iphone-duo', posture: 'open', orientation: 'portrait' },
    ],
  });

  assert.deepEqual(sanitized.customPresets, [custom]);
  assert.deepEqual(sanitized.defaultDevices, [
    { id: 'galaxy-a35', posture: 'closed', orientation: 'landscape' },
    { id: 'ipad-mini', posture: 'closed', orientation: 'portrait' },
    customChoice,
    { id: 'macbook-air-m1', posture: 'closed' },
    { id: 'macbook-air-m1', posture: 'closed' },
    { id: 'macbook-air-m1', posture: 'closed' },
    { id: 'pixel-9', posture: 'closed' },
    { id: 'galaxy-a35', posture: 'closed' },
    { id: 'iphone-duo', posture: 'closed' },
    { id: 'iphone-duo', posture: 'open', orientation: 'portrait' },
  ]);
});

test('loadSettings and saveSettings persist settings on disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pane-workbench-settings-'));
  try {
    const initial = await loadSettings(dir);
    assert.deepEqual(initial, defaultSettings());

    const custom = parseCustomPreset(
      { name: 'Studio Tab', width: 820, height: 1180, dpr: 2, mobile: true },
      [],
    );
    const updated = {
      ...initial,
      theme: 'dark' as const,
      showFoldGuides: false,
      gridCompaction: 'free' as const,
      syncActions: { scroll: false, click: true, input: false, navigation: true },
      defaultUrl: 'http://localhost:3000/',
      customPresets: [custom],
      defaultDevices: [{ id: custom.id, posture: 'closed' as const }],
    };
    await saveSettings(dir, updated);
    const reloaded = await loadSettings(dir);
    assert.deepEqual(reloaded, updated);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

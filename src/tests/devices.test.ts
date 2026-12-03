import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceChoices, devicePresets, deviceScreen, findDevice, initialDevices, maxResponsivePanes } from '../shared/devices.ts';

test('catalog contains the Fold lineup, Apple iPhone Duo and unique IDs', () => {
  for (const id of ['galaxy-fold', 'z-fold2', 'z-fold3', 'z-fold4', 'z-fold5', 'z-fold6', 'z-fold7', 'z-fold8', 'z-fold8-ultra', 'iphone-duo']) {
    const device = findDevice(id);
    assert.ok(device?.open, id);
    assert.ok(deviceScreen(device, 'open').width > deviceScreen(device, 'closed').width);
  }
  assert.equal(new Set(devicePresets.map(p => p.id)).size, devicePresets.length);
  assert.deepEqual(initialDevices.map(p => p.id), ['small', 'medium', 'large']);
  assert.equal(maxResponsivePanes, 8);
});
test('fold pairs are atomic and addition never exceeds the remaining slots', () => {
  assert.deepEqual(deviceChoices('iphone-duo', true, 2), [
    { id: 'iphone-duo', posture: 'closed' }, { id: 'iphone-duo', posture: 'open' }
  ]);
  assert.deepEqual(deviceChoices('iphone-duo', true, 1), []);
  assert.deepEqual(deviceChoices('small', true, 2), []);
  assert.deepEqual(deviceChoices('small', false, 0), []);
  assert.deepEqual(deviceChoices('missing', false, 2), []);
  assert.deepEqual(deviceChoices('small', false, 1), [{ id: 'small', posture: 'closed' }]);
});

test('mobile and folded screens rotate CSS dimensions, not DPR or desktop presets', () => {
  const phone = findDevice('iphone-duo')!;
  assert.deepEqual(deviceScreen(phone, 'closed', 'landscape'), { width: 678, height: 466, dpr: 3 });
  assert.deepEqual(deviceScreen(phone, 'open', 'portrait'), { width: 626, height: 890, dpr: 3 });
  const desktop = findDevice('large')!;
  assert.deepEqual(deviceScreen(desktop, 'closed', 'portrait'), desktop.closed);
});

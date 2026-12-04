import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceChoices, deviceFoldGuide, devicePresets, deviceScreen, filterDevicePresets, findDevice, initialDevices, maxResponsivePanes } from '../shared/devices.ts';

test('catalog contains the Fold lineup, Galaxy/Android series, Apple iPhone Duo and unique IDs', () => {
  for (const id of ['galaxy-fold', 'z-fold2', 'z-fold3', 'z-fold4', 'z-fold5', 'z-fold6', 'z-fold7', 'z-fold8', 'z-fold8-ultra', 'z-flip6', 'z-flip7', 'iphone-duo']) {
    const device = findDevice(id);
    assert.ok(device?.open, id);
    assert.ok(deviceScreen(device, 'open').width > deviceScreen(device, 'closed').width);
  }
  for (const id of ['galaxy-s23', 'galaxy-s24', 'galaxy-s24-plus', 'galaxy-s24-ultra', 'galaxy-s25', 'galaxy-s25-plus', 'galaxy-s25-ultra', 'galaxy-s25-edge', 'galaxy-a55', 'galaxy-a35', 'galaxy-tab-s9', 'galaxy-tab-s10-plus', 'galaxy-tab-s10-ultra', 'pixel-9', 'pixel-9-pro-xl', 'android-compact', 'android-large']) {
    assert.ok(findDevice(id), id);
  }
  assert.equal(new Set(devicePresets.map(p => p.id)).size, devicePresets.length);
  assert.deepEqual(initialDevices.map(p => p.id), ['small', 'medium', 'large']);
  assert.equal(maxResponsivePanes, 8);
});

test('filterDevicePresets supports Korean aliases, English terms, dimensions, and category filtering', () => {
  const ultras = filterDevicePresets(devicePresets, '갤럭시 울트라');
  assert.ok(ultras.some(d => d.id === 'galaxy-s25-ultra'));
  assert.ok(ultras.some(d => d.id === 'galaxy-tab-s10-ultra'));
  assert.ok(!ultras.some(d => d.id === 'iphone-15'));

  const s25 = filterDevicePresets(devicePresets, 's25');
  assert.deepEqual(s25.map(d => d.id), ['galaxy-s25', 'galaxy-s25-plus', 'galaxy-s25-ultra', 'galaxy-s25-edge']);

  const tablets = filterDevicePresets(devicePresets, '태블릿');
  assert.ok(tablets.some(d => d.id === 'galaxy-tab-s9'));
  assert.ok(tablets.some(d => d.id === 'ipad-11'));

  const byWidth = filterDevicePresets(devicePresets, '412', 'Galaxy / Android');
  assert.ok(byWidth.length > 0 && byWidth.every(d => d.group === 'Galaxy / Android'));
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

test('deviceFoldGuide computes crease positions, hinges, and rotation axes for open foldables', () => {
  const zFold8 = findDevice('z-fold8')!;
  assert.equal(deviceFoldGuide(zFold8, 'closed'), undefined);
  assert.deepEqual(deviceFoldGuide(zFold8, 'open'), { axis: 'vertical', positions: [0.5] });
  assert.deepEqual(deviceFoldGuide(zFold8, 'open', 'portrait'), { axis: 'horizontal', positions: [0.5] });

  const flip = findDevice('z-flip6')!;
  assert.equal(deviceFoldGuide(flip, 'closed'), undefined);
  assert.deepEqual(deviceFoldGuide(flip, 'open'), { axis: 'horizontal', positions: [0.5] });
  assert.deepEqual(deviceFoldGuide(flip, 'open', 'landscape'), { axis: 'vertical', positions: [0.5] });

  const trifold = findDevice('z-trifold')!;
  assert.deepEqual(deviceFoldGuide(trifold, 'open'), { axis: 'vertical', positions: [1 / 3, 2 / 3] });

  const duo = findDevice('surface-duo')!;
  assert.deepEqual(deviceFoldGuide(duo, 'open'), { axis: 'vertical', positions: [0.5], hingeWidth: 34 });

  const nonFoldable = findDevice('small')!;
  assert.equal(deviceFoldGuide(nonFoldable, 'open'), undefined);

  const customVerticalFold = {
    id: 'custom-book',
    name: 'Custom Book',
    group: '사용자 정의',
    mobile: true,
    closed: { width: 400, height: 900, dpr: 2 },
    open: { width: 800, height: 900, dpr: 2 },
  };
  assert.deepEqual(deviceFoldGuide(customVerticalFold, 'open'), { axis: 'vertical', positions: [0.5] });

  const customHorizontalFlip = {
    id: 'custom-flip',
    name: 'Custom Flip',
    group: '사용자 정의',
    mobile: true,
    closed: { width: 380, height: 420, dpr: 2 },
    open: { width: 400, height: 920, dpr: 2 },
  };
  assert.deepEqual(deviceFoldGuide(customHorizontalFlip, 'open'), { axis: 'horizontal', positions: [0.5] });
});

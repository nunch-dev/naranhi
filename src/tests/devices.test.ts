import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  commonUserAgents,
  deviceChoices,
  deviceFoldGuide,
  deviceIdentity,
  devicePresets,
  deviceScreen,
  filterDevicePresets,
  findDevice,
  initialDevices,
} from '../shared/devices.ts';

test('catalog contains the Fold lineup, Galaxy/Android series, Apple iPhone Duo and unique IDs', () => {
  for (const id of [
    'galaxy-fold',
    'z-fold2',
    'z-fold3',
    'z-fold4',
    'z-fold5',
    'z-fold6',
    'z-fold7',
    'z-fold8',
    'z-fold8-ultra',
    'z-flip6',
    'z-flip7',
    'iphone-duo',
  ]) {
    const device = findDevice(id);
    assert.ok(device?.open, id);
    assert.ok(deviceScreen(device, 'open').width > deviceScreen(device, 'closed').width);
  }
  for (const id of [
    'galaxy-s23',
    'galaxy-s24',
    'galaxy-s24-plus',
    'galaxy-s24-ultra',
    'galaxy-s25',
    'galaxy-s25-plus',
    'galaxy-s25-ultra',
    'galaxy-s25-edge',
    'galaxy-a55',
    'galaxy-a35',
    'galaxy-tab-s9',
    'galaxy-tab-s10-plus',
    'galaxy-tab-s10-ultra',
    'pixel-9',
    'pixel-9-pro-xl',
  ]) {
    assert.ok(findDevice(id), id);
  }
  assert.equal(new Set(devicePresets.map(p => p.id)).size, devicePresets.length);
});

test('fresh layouts start with Galaxy, iPhone, iPad, MacBook and FHD desktop; 4K is opt-in', () => {
  const workspaces = initialDevices.map(choice => {
    const device = findDevice(choice.id);
    assert.ok(device, choice.id);
    const screen = deviceScreen(device, choice.posture);
    return {
      id: device.id,
      mobile: device.mobile,
      width: screen.width,
      height: screen.height,
      dpr: screen.dpr,
    };
  });
  assert.deepEqual(workspaces, [
    { id: 'galaxy-s25', mobile: true, width: 360, height: 780, dpr: 3 },
    { id: 'iphone-17', mobile: true, width: 402, height: 874, dpr: 3 },
    { id: 'ipad-11', mobile: true, width: 834, height: 1210, dpr: 2 },
    { id: 'macbook-air-m1', mobile: false, width: 1440, height: 900, dpr: 2 },
    { id: 'desktop-fhd', mobile: false, width: 1920, height: 1080, dpr: 1 },
  ]);
  assert.deepEqual(deviceChoices('imac-24-m4', false), [{ id: 'imac-24-m4', posture: 'closed' }]);
  const uhd = findDevice('desktop-4k');
  assert.ok(uhd);
  assert.deepEqual(deviceScreen(uhd, 'closed', 'portrait'), { width: 3840, height: 2160, dpr: 1 });
});

const identity = (id: string) => deviceIdentity(findDevice(id)!, '140.0.7339.80');

test('each preset presents its platform browser identity', () => {
  assert.match(identity('iphone-17').userAgent, /\(iPhone; CPU iPhone OS .* Mobile\/\S+ Safari\//);
  assert.equal(identity('iphone-duo').hints, null);
  // iPadOS Safari는 기본적으로 데스크톱 사이트를 요청합니다.
  assert.match(identity('ipad-11').userAgent, /\(Macintosh; .* Version\/\S+ Safari\//);
  assert.match(
    identity('galaxy-s25').userAgent,
    /\(Linux; Android 10; K\) .* Chrome\/140\.0\.0\.0 Mobile Safari\//,
  );
  assert.deepEqual(identity('galaxy-s25').hints, { mobile: true, platform: 'Android' });
  assert.deepEqual(identity('z-fold7').hints, { mobile: true, platform: 'Android' });
  assert.doesNotMatch(identity('galaxy-tab-s9').userAgent, /Mobile/);
  assert.deepEqual(identity('galaxy-tab-s9').hints, { mobile: false, platform: 'Android' });
  assert.match(
    identity('macbook-air-m1').userAgent,
    /\(Macintosh; .* Chrome\/140\.0\.0\.0 Safari\//,
  );
  assert.doesNotMatch(identity('macbook-air-m1').userAgent, /Electron/);
  const custom = {
    id: 'custom-x',
    name: 'X',
    group: '사용자 정의',
    closed: { width: 390, height: 844, dpr: 3 },
  };
  assert.equal(deviceIdentity({ ...custom, mobile: true }, '140.0').hints?.platform, 'Android');
  assert.equal(deviceIdentity({ ...custom, mobile: false }, '140.0').hints?.platform, 'macOS');
});

test('UA quick picks reuse the platform identities with unique IDs', () => {
  const picks = commonUserAgents('140.0.7339.80');
  assert.equal(new Set(picks.map(p => p.id)).size, picks.length);
  assert.equal(
    picks.find(p => p.id === 'iphone')?.userAgent,
    deviceIdentity(findDevice('iphone-17')!, '140.0').userAgent,
  );
  assert.equal(
    picks.find(p => p.id === 'android-phone')?.userAgent,
    deviceIdentity(findDevice('galaxy-s25')!, '140.0').userAgent,
  );
  assert.equal(
    picks.find(p => p.id === 'android-tablet')?.userAgent,
    deviceIdentity(findDevice('galaxy-tab-s9')!, '140.0').userAgent,
  );
});

test('legacy generic IDs are not available for direct lookup or addition', () => {
  for (const id of [
    'small',
    'medium',
    'large',
    'laptop',
    'wide',
    'android-compact',
    'android-large',
  ]) {
    assert.equal(findDevice(id), undefined, id);
    assert.deepEqual(deviceChoices(id, false), [], id);
  }
});

test('filterDevicePresets supports Korean aliases, English terms, dimensions, and category filtering', () => {
  const ultras = filterDevicePresets(devicePresets, '갤럭시 울트라');
  assert.ok(ultras.some(d => d.id === 'galaxy-s25-ultra'));
  assert.ok(ultras.some(d => d.id === 'galaxy-tab-s10-ultra'));
  assert.ok(!ultras.some(d => d.id === 'iphone-15'));

  const s25 = filterDevicePresets(devicePresets, 's25');
  assert.deepEqual(
    s25.map(d => d.id),
    ['galaxy-s25', 'galaxy-s25-plus', 'galaxy-s25-ultra', 'galaxy-s25-edge'],
  );

  const tablets = filterDevicePresets(devicePresets, '태블릿');
  assert.ok(tablets.some(d => d.id === 'galaxy-tab-s9'));
  assert.ok(tablets.some(d => d.id === 'ipad-11'));

  const byWidth = filterDevicePresets(devicePresets, '412', 'Galaxy / Android');
  assert.ok(byWidth.length > 0 && byWidth.every(d => d.group === 'Galaxy / Android'));
});

test('fold pair requests return both postures or no choices', () => {
  assert.deepEqual(deviceChoices('iphone-duo', true), [
    { id: 'iphone-duo', posture: 'closed' },
    { id: 'iphone-duo', posture: 'open' },
  ]);
  assert.deepEqual(deviceChoices('galaxy-a35', true), []);
  assert.deepEqual(deviceChoices('missing', true), []);
  assert.deepEqual(deviceChoices('galaxy-a35', false), [{ id: 'galaxy-a35', posture: 'closed' }]);
});

test('fold pair requests work for custom presets passed as the third argument', () => {
  const customFold = {
    id: 'custom-pocket-fold',
    name: 'Pocket Fold',
    group: '사용자 정의',
    mobile: true,
    closed: { width: 360, height: 800, dpr: 2 },
    open: { width: 720, height: 800, dpr: 2 },
  };
  assert.deepEqual(deviceChoices(customFold.id, true, [customFold]), [
    { id: customFold.id, posture: 'closed' },
    { id: customFold.id, posture: 'open' },
  ]);
});

test('mobile and folded screens rotate CSS dimensions, not DPR or desktop presets', () => {
  const phone = findDevice('iphone-duo')!;
  assert.deepEqual(deviceScreen(phone, 'closed', 'landscape'), { width: 678, height: 466, dpr: 3 });
  assert.deepEqual(deviceScreen(phone, 'open', 'portrait'), { width: 626, height: 890, dpr: 3 });
  const desktop = findDevice('macbook-air-m1');
  assert.ok(desktop);
  assert.deepEqual(deviceScreen(desktop, 'closed', 'portrait'), desktop.closed);
});

test('deviceFoldGuide computes crease positions, hinges, and rotation axes for open foldables', () => {
  const zFold8 = findDevice('z-fold8')!;
  assert.equal(deviceFoldGuide(zFold8, 'closed'), undefined);
  assert.deepEqual(deviceFoldGuide(zFold8, 'open'), { axis: 'vertical', positions: [0.5] });
  assert.deepEqual(deviceFoldGuide(zFold8, 'open', 'portrait'), {
    axis: 'horizontal',
    positions: [0.5],
  });

  const flip = findDevice('z-flip6')!;
  assert.equal(deviceFoldGuide(flip, 'closed'), undefined);
  assert.deepEqual(deviceFoldGuide(flip, 'open'), { axis: 'horizontal', positions: [0.5] });
  assert.deepEqual(deviceFoldGuide(flip, 'open', 'landscape'), {
    axis: 'vertical',
    positions: [0.5],
  });

  const trifold = findDevice('z-trifold')!;
  assert.deepEqual(deviceFoldGuide(trifold, 'open'), {
    axis: 'vertical',
    positions: [1 / 3, 2 / 3],
  });

  const duo = findDevice('surface-duo')!;
  assert.deepEqual(deviceFoldGuide(duo, 'open'), {
    axis: 'vertical',
    positions: [0.5],
    hingeWidth: 34,
  });

  const nonFoldable = findDevice('galaxy-a35');
  assert.ok(nonFoldable);
  assert.equal(deviceFoldGuide(nonFoldable, 'open'), undefined);

  const customVerticalFold = {
    id: 'custom-book',
    name: 'Custom Book',
    group: '사용자 정의',
    mobile: true,
    closed: { width: 400, height: 900, dpr: 2 },
    open: { width: 800, height: 900, dpr: 2 },
  };
  assert.deepEqual(deviceFoldGuide(customVerticalFold, 'open'), {
    axis: 'vertical',
    positions: [0.5],
  });

  const customHorizontalFlip = {
    id: 'custom-flip',
    name: 'Custom Flip',
    group: '사용자 정의',
    mobile: true,
    closed: { width: 380, height: 420, dpr: 2 },
    open: { width: 400, height: 920, dpr: 2 },
  };
  assert.deepEqual(deviceFoldGuide(customHorizontalFlip, 'open'), {
    axis: 'horizontal',
    positions: [0.5],
  });
});

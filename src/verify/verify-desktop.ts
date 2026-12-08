import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import type { BaseWindow, View, WebContents, WebContentsView } from 'electron';
import { commonUserAgents, deviceIdentity, deviceScreen, findDevice } from '../shared/devices.ts';
import type { DeviceChoice } from '../shared/devices.ts';
import type { FrameRect } from '../shared/frames.ts';
import { paneGrid } from '../shared/model.ts';
import type { Mode } from '../shared/model.ts';
import type { AppSettings } from '../shared/settings.ts';
import type { startDemo } from './demo.ts';
import { verifyCaptureAll } from './verify-capture-all.ts';
import { verifyConsole } from './verify-console.ts';
import { verifyFrameConditions } from './verify-frame-conditions.ts';
import { verifySyncToggles } from './verify-sync-toggles.ts';

export type DesktopPane = {
  id: string;
  clip: View;
  view: WebContentsView;
  contents: WebContents;
  ready: boolean;
  device?: DeviceChoice;
  appliedMetrics?: string;
  emulating?: boolean;
};

// 각 접근자는 호출 시점에 메인 프로세스의 상태를 직접 읽으며, 테스트 스위트는 런타임 상태 사본을 보관하지 않습니다.
export type DesktopHarness<P extends DesktopPane> = {
  window: BaseWindow;
  shell: WebContents;
  demo: Awaited<ReturnType<typeof startDemo>>;
  panes: () => readonly P[];
  mode: () => Mode;
  settings: () => AppSettings;
  scene: () => { viewport: FrameRect; frames: Map<string, FrameRect> } | undefined;
  sync: () => { leader: string; replayedAt: Map<string, number> } | undefined;
  overlayOpen: () => boolean;
  consoleDockOpen: () => boolean;
  address: () => string;
  setAddress: (url: string) => void;
  load: (pane: P, url: string) => Promise<void>;
  layout: () => void;
  openOptions: () => void;
};

async function waitUntil(check: () => boolean | Promise<boolean>, label: string) {
  for (let i = 0; i < 160; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(label);
}

export async function verifyDesktop<P extends DesktopPane>(harness: DesktopHarness<P>) {
  const {
    window: win,
    shell,
    demo,
    panes,
    mode,
    settings,
    scene,
    sync,
    overlayOpen,
    consoleDockOpen,
    address,
    setAddress,
    load,
    layout,
    openOptions,
  } = harness;
  if (shell.isLoading())
    await new Promise<void>(resolve => shell.once('did-finish-load', () => resolve()));
  // React가 첫 번째 도구 모음을 커밋하기 전에 셸 문서 로드가 먼저 끝날 수 있습니다.
  await shell.executeJavaScript(`new Promise(resolve => {
    const ready = () => document.querySelector('#console-toggle') && document.querySelector('[data-mode="responsive"]');
    if (ready()) return resolve(true);
    const observer = new MutationObserver(() => {
      if (ready()) { observer.disconnect(); resolve(true); }
    });
    observer.observe(document.body, {childList:true, subtree:true});
  })`);
  assert.equal(
    await shell.executeJavaScript(
      `document.querySelector('#console-toggle').getAttribute('aria-expanded')`,
    ),
    'false',
  );
  assert.equal(consoleDockOpen(), false);
  const choose = async (tab: Mode) => {
    await shell.executeJavaScript('document.querySelector("[data-mode=' + tab + ']").click()');
    for (let i = 0; i < 100 && mode() !== tab; i++)
      await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(mode(), tab, 'Toolbar mode switch must reach the main process');
  };
  const click = (selector: string) =>
    shell.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const startupDevices = [
    { id: 'galaxy-s25', width: 360, height: 780, dpr: 3 },
    { id: 'iphone-17', width: 402, height: 874, dpr: 3 },
    { id: 'ipad-11', width: 834, height: 1210, dpr: 2 },
    { id: 'macbook-air-m1', width: 1440, height: 900, dpr: 2 },
    { id: 'desktop-fhd', width: 1920, height: 1080, dpr: 1 },
  ];
  await choose('responsive');
  assert.deepEqual(
    panes().map(p => p.device?.id),
    startupDevices.map(d => d.id),
    'Startup must open the five default devices in order',
  );
  assert.ok(
    panes().every(p => !p.appliedMetrics),
    'Blank panes must not try to emulate an uninitialized renderer',
  );
  await choose('sessions');
  setAddress(demo.url);
  const loaded = (p: P) =>
    new Promise<void>(resolve => p.view.webContents.once('did-finish-load', () => resolve()));
  const sign = async (p: P, index: number) => {
    const ready = loaded(p);
    await p.view.webContents.executeJavaScript('document.forms[' + index + '].requestSubmit()');
    await ready;
  };
  const role = (p: P) =>
    p.view.webContents.executeJavaScript('document.querySelector("#role").innerText');
  await Promise.all(panes().map(p => load(p, address())));
  await sign(panes()[0], 0);
  await sign(panes()[1], 1);
  assert.equal(await role(panes()[0]), '결재자');
  assert.equal(await role(panes()[1]), '일반 직원');
  await panes()[0].view.webContents.executeJavaScript(
    'localStorage.setItem("verification", "left-only")',
  );
  assert.equal(
    await panes()[1].view.webContents.executeJavaScript('localStorage.getItem("verification")'),
    null,
  );
  await sign(panes()[0], 2);
  await load(panes()[1], address());
  assert.equal(await role(panes()[0]), '로그인 안 됨');
  assert.equal(await role(panes()[1]), '일반 직원');
  await choose('responsive');
  await waitUntil(
    () =>
      panes().every(
        p =>
          p.appliedMetrics &&
          !p.emulating &&
          p.contents.getURL() === address() &&
          !p.contents.isLoadingMainFrame(),
      ),
    'All startup devices must load the demo and apply their metrics',
  );
  const startupMetrics = await Promise.all(
    panes().map(async p => {
      const metrics = await p.contents.executeJavaScript(
        '({width: innerWidth, height: innerHeight, dpr: devicePixelRatio})',
      );
      return { id: p.device?.id, width: metrics.width, height: metrics.height, dpr: metrics.dpr };
    }),
  );
  assert.deepEqual(
    startupMetrics,
    startupDevices,
    'Loaded startup pages must match their preset CSS viewports and DPRs',
  );
  const startupAgents = await Promise.all(
    panes().map(p => p.contents.executeJavaScript('navigator.userAgent')),
  );
  assert.deepEqual(
    startupAgents,
    panes().map(
      p =>
        deviceIdentity(findDevice(p.device!.id, settings().customPresets)!, process.versions.chrome)
          .userAgent,
    ),
    'Each startup page must present its device user agent',
  );

  // 시작 페이지 4개를 확인한 뒤 3개 프레임 레이아웃과 동기화 픽스처를 유지합니다.
  const iphone = panes().find(p => p.device?.id === 'iphone-17');
  assert.ok(iphone);
  const iphoneCard = `#panes article[data-pane="${iphone.id}"]`;
  const hasIphoneCard = () =>
    shell.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(iphoneCard)}))`);
  await waitUntil(hasIphoneCard, 'Shell must show the default iPhone card');
  await click(`${iphoneCard} [data-action="device-remove"]`);
  await waitUntil(
    async () => !panes().includes(iphone) && !(await hasIphoneCard()),
    'Removing the iPhone must release its page and card',
  );
  assert.deepEqual(
    panes().map(p => p.device?.id),
    ['galaxy-s25', 'ipad-11', 'macbook-air-m1'],
  );
  await verifyFrameConditions(
    shell,
    panes().map(p => p.contents),
  );
  await verifySyncToggles(shell, panes()[0].contents, panes()[1].contents);
  await Promise.all(panes().map(p => load(p, address())));
  for (const size of [1320, 990]) {
    // 이어지는 크기 조절 테스트에서 태블릿 배율이 최소 너비 360px보다 큰 상태에서 시작할 수 있도록
    // 하단 콘솔 바 위쪽에 충분한 높이를 확보합니다.
    win.setSize(size, 850);
    layout();
    const measured = await Promise.all(
      panes().map(p =>
        p.view.webContents.executeJavaScript(
          '({width: innerWidth, compact: matchMedia("(max-width: 767px)").matches})',
        ),
      ),
    );
    assert.deepEqual(
      measured.map(p => p.width),
      [360, 834, 1440],
    );
    assert.deepEqual(
      measured.map(p => p.compact),
      [true, false, false],
    );
  }
  await sign(panes()[0], 0);
  await load(panes()[1], address());
  assert.equal(await role(panes()[1]), '결재자');
  await choose('sessions');
  await choose('responsive');
  for (let i = 0; i < 100 && panes().some(p => !p.appliedMetrics); i++)
    await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(
    panes().every(p => p.appliedMetrics),
    'Switching again must recreate usable responsive panes',
  );
  // 멀티 기기 회귀 테스트에는 모의 Electron 뷰 대신 실제 앱 컨트롤을 사용합니다.
  const select = (preset: string) =>
    shell.executeJavaScript(
      '(() => {document.querySelector("#preset").click(); document.getElementById("preset-option-" + ' +
        JSON.stringify(preset) +
        ').click();})()',
    );
  await waitUntil(
    () => !!scene()?.frames.get(panes()[1].id),
    'Responsive frame geometry must reach the main process',
  );
  const beforeResize = scene()!.frames.get(panes()[1].id)!;
  const otherBefore = scene()!.frames.get(panes()[0].id)!;
  await shell.executeJavaScript(
    'document.querySelector("#panes article:nth-child(2) .frame-grip").dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowLeft", bubbles:true}))',
  );
  await waitUntil(
    () => (scene()?.frames.get(panes()[1].id)?.width ?? Infinity) < beforeResize.width,
    'A resize control must change the selected frame size',
  );
  const resized = scene()!.frames.get(panes()[1].id)!;
  const otherAfter = scene()!.frames.get(panes()[0].id)!;
  assert.ok(
    Math.abs(resized.height - (resized.width * 1210) / 834) < 3,
    'Tablet frame must retain the preset ratio',
  );
  assert.ok(resized.width >= 360, 'Resized frame must respect the 360px minimum width');
  assert.deepEqual([otherAfter.width, otherAfter.height], [otherBefore.width, otherBefore.height]);
  assert.equal(
    await panes()[1].view.webContents.executeJavaScript('innerWidth'),
    834,
    'Scaling must not change the page breakpoint',
  );
  await click('#panes article:nth-child(2) [data-scale-action="fit"]');
  await waitUntil(
    () => (scene()?.frames.get(panes()[1].id)?.height ?? 0) > resized.height,
    'Per-frame fit button must expand the frame to fit viewport height',
  );
  win.setSize(1360, 750);
  layout();
  await click('#scale-fit-all');
  await waitUntil(
    () => (scene()?.viewport.width ?? 0) >= 1300,
    'Window resize must expand viewport',
  );
  assert.equal(
    await shell.executeJavaScript(
      'document.querySelector("#scale-fit-all")?.getAttribute("aria-pressed")',
    ),
    'true',
    'Fit-all button must become active',
  );
  let fitAllOverflow = true;
  for (let i = 0; i < 60; i++) {
    fitAllOverflow = await shell.executeJavaScript(
      '(() => { const c = document.querySelector("#canvas"); return c.scrollWidth > c.clientWidth + 1; })()',
    );
    if (!fitAllOverflow) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(
    fitAllOverflow,
    false,
    'Fit-all mode must fit three frames inside canvas without horizontal overflow',
  );
  await click('#scale-reset-all');
  assert.equal(
    await shell.executeJavaScript(
      'document.querySelector("#scale-fit-all")?.getAttribute("aria-pressed")',
    ),
    'false',
    'Reset-all must restore manual sizing mode',
  );
  win.setSize(990, 750);
  layout();
  await select('z-fold8');
  await click('#add-pair');
  await waitUntil(() => panes().length === 5, 'Fold pair must add two independent panes');
  for (const [id, count] of [
    ['pixel-9', 6],
    ['ipad-11', 7],
    ['macbook-air-m1', 8],
  ] as const) {
    await select(id);
    await click('#add-device');
    await waitUntil(() => panes().length === count, 'Preset must add one pane');
  }
  await select('surface-duo');
  await click('#add-pair');
  await waitUntil(
    () => panes().length === 10 && panes().every(p => p.appliedMetrics),
    'A fold pair beyond eight must initialize both live pages',
  );
  const selectedWidths = await Promise.all(
    panes().map(p => p.view.webContents.executeJavaScript('innerWidth')),
  );
  assert.deepEqual(
    selectedWidths,
    panes().map(
      p =>
        deviceScreen(findDevice(p.device!.id, settings().customPresets)!, p.device!.posture).width,
    ),
  );
  const foldPane = panes()[3];
  const key = foldPane.appliedMetrics;
  await click('#panes article:nth-child(4) [data-action="posture"]');
  await waitUntil(
    () => foldPane.appliedMetrics !== key,
    'Fold toggle must resize without creating a new page',
  );
  assert.equal(panes()[3], foldPane);
  assert.equal(
    await foldPane.view.webContents.executeJavaScript('innerWidth'),
    deviceScreen(findDevice('z-fold8', settings().customPresets)!, 'open').width,
  );
  let foldGuideInfo: { axis?: string; count?: string } | null = null;
  for (let i = 0; i < 60; i++) {
    foldGuideInfo = await foldPane.view.webContents
      .executeJavaScript(
        '(() => { const el = document.querySelector("[data-pane-workbench-fold-guide]"); return el ? { axis: el.dataset.foldAxis, count: el.dataset.foldCount } : null; })()',
      )
      .catch(() => null);
    if (foldGuideInfo?.axis === 'vertical' && foldGuideInfo?.count === '1') break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.deepEqual(
    foldGuideInfo,
    { axis: 'vertical', count: '1' },
    'Unfolded device must show live vertical fold guide line',
  );
  // 실제 페이지와 React 카드는 접힘 상태 변경을 각각 독립적으로 수신합니다.
  // 페이지에 가이드선이 표시되었더라도 셸이 오버레이를 아직 커밋하지 않았을 수 있습니다.
  const guideSelector = `#panes article[data-pane="${foldPane.id}"] .frame-preview .fold-guide-overlay[data-fold-axis="vertical"]`;
  const cardHasGuide = () =>
    shell.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(guideSelector)}))`);
  let guideRendered = await cardHasGuide();
  for (let i = 0; i < 60 && !guideRendered; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    guideRendered = await cardHasGuide();
  }
  assert.equal(guideRendered, true, 'Unfolded card preview must render fold guide overlay');
  assert.equal(
    await panes()[0].view.webContents.executeJavaScript(
      'document.querySelector("[data-pane-workbench-fold-guide]")',
    ),
    null,
    'Non-foldable pane must not display fold guide overlay',
  );
  assert.equal(
    await shell.executeJavaScript('document.querySelector("#add-device").disabled'),
    false,
  );
  const leaderBeforeJump = sync()?.leader;
  const lastFrame = panes()[9];
  await lastFrame.contents.executeJavaScript('window.jumpDocumentMarker = 1');
  await click(`[data-frame-jump="${lastFrame.id}"]`);
  await waitUntil(
    () => lastFrame.view.getVisible(),
    'Shortcut must reveal the offscreen live preview',
  );
  assert.equal(
    sync()?.leader,
    leaderBeforeJump,
    'Jumping to a frame must not switch the sync leader',
  );
  assert.equal(await lastFrame.contents.executeJavaScript('window.jumpDocumentMarker'), 1);
  const lastAgent = '#panes article:nth-child(10) [data-action="user-agent"]';
  await click(lastAgent);
  await waitUntil(
    () =>
      shell.executeJavaScript(
        `document.activeElement?.matches('[data-user-agent-dialog] [data-user-agent-input]')`,
      ),
    'Opening the UA dialog must focus its field',
  );
  await waitUntil(
    () => overlayOpen() && panes().every(p => !p.view.getVisible()),
    'The UA dialog must hide native views',
  );
  await shell.executeJavaScript(
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
  );
  await waitUntil(
    () =>
      shell.executeJavaScript(
        `document.activeElement === document.querySelector(${JSON.stringify(lastAgent)})`,
      ),
    'Escape must close the UA editor and restore focus to its button',
  );
  await click('#panes article:nth-child(10) [data-action="device-remove"]');
  await waitUntil(() => panes().length === 9, 'Removing a pane must release its view');
  await click(`[data-frame-jump="${panes()[0].id}"]`);
  assert.equal(
    await shell.executeJavaScript(
      '(() => {const c=document.querySelector("#canvas"); return c.scrollWidth > c.clientWidth && getComputedStyle(c).overflowY === "hidden";})()',
    ),
    true,
    'Nine panes must scroll horizontally only',
  );
  await shell.executeJavaScript('document.querySelector("#canvas").scrollLeft = 120');
  await waitUntil(
    () =>
      panes()[0].view.getVisible() &&
      panes()[0].view.getBounds().x < 0 &&
      panes()[0].clip.getBounds().x >= 0,
    'Partially scrolled frame must stay visible inside its clipping container',
  );
  await verifyCaptureAll(shell, panes());
  await shell.executeJavaScript('document.querySelector("#canvas").scrollLeft = 0');
  await waitUntil(
    () => panes()[0].view.getBounds().x === 0,
    'Restoring scroll must unclip the leading frame',
  );
  const portrait = panes()[0],
    neighbor = panes()[1];
  await click('#panes article:first-child [data-action="rotate"]');
  await waitUntil(
    () => portrait.device?.orientation === 'landscape',
    'Mobile rotation must update orientation',
  );
  await waitUntil(
    () => !portrait.emulating && !!portrait.appliedMetrics?.startsWith('780:360:'),
    'Mobile rotation must swap CSS dimensions',
  );
  assert.deepEqual(
    await portrait.view.webContents.executeJavaScript('[innerWidth, innerHeight]'),
    [780, 360],
  );
  await click('#panes article:first-child .move-right');
  await waitUntil(() => panes()[1] === portrait, 'Arrow control must reorder the original frame');
  assert.equal(panes()[0], neighbor);
  for (
    let i = 0;
    i < 60 &&
    (await shell.executeJavaScript(
      'document.querySelectorAll("#panes .pane-card")[1]?.dataset.pane',
    )) !== portrait.id;
    i++
  ) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const orderBeforeCancel = panes().map(p => p.id);
  const cancelResult = await shell.executeJavaScript(`(() => {
    const surface = document.querySelectorAll('#panes .pane-card')[1].querySelector('.pane-heading .device');
    const r = surface.getBoundingClientRect();
    const x = r.left + 8, y = r.top + 4;
    surface.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0, pointerId:1, clientX:x, clientY:y}));
    window.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, pointerId:1, clientX:x + 3, clientY:y}));
    const ph = document.querySelector('.grid-placeholder');
    const hiddenBeforeCancel = ph.hidden;
    window.dispatchEvent(new PointerEvent('pointercancel', {bubbles:true, pointerId:1, clientX:x + 3, clientY:y}));
    return {
      hiddenBeforeCancel,
      hiddenAfterCancel: ph.hidden,
      dragging: document.querySelectorAll('#panes .grid-dragging').length,
      reordering: document.querySelector('#canvas').classList.contains('reordering'),
      order: [...document.querySelectorAll('#panes .pane-card')].map(card => card.dataset.pane),
    };
  })()`);
  assert.deepEqual(
    cancelResult,
    {
      hiddenBeforeCancel: true,
      hiddenAfterCancel: true,
      dragging: 0,
      reordering: false,
      order: orderBeforeCancel,
    },
    'A below-threshold card press cancelled by the pointer must not start a drag or reorder frames',
  );
  assert.deepEqual(
    panes().map(p => p.id),
    orderBeforeCancel,
    'A cancelled card press must leave the frame order unchanged',
  );
  const dragResult = await shell.executeJavaScript(`(async () => {
    const flush = () => new Promise(resolve => setTimeout(resolve, 20));
    const cards = document.querySelectorAll('#panes .pane-card');
    const source = cards[1];
    const handle = source.querySelector('.frame-reorder');
    const beforeLeft = source.getBoundingClientRect().left;
    const r = handle.getBoundingClientRect();
    const target = cards[2].getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0, pointerId:1, clientX:r.left+4, clientY:r.top+4}));
    const downImmediateLeft = source.getBoundingClientRect().left;
    await flush();
    const downSettledLeft = source.getBoundingClientRect().left;
    window.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, pointerId:1, clientX:target.right - 20, clientY:r.top+4}));
    const moveImmediateLeft = source.getBoundingClientRect().left;
    const ph = document.querySelector('.grid-placeholder');
    const shown = ph ? !ph.hidden : false;
    await flush();
    const moveSettledLeft = source.getBoundingClientRect().left;
    window.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerId:1, clientX:target.right - 20, clientY:r.top+4}));
    const dropImmediateLeft = source.getBoundingClientRect().left;
    await flush();
    const dropSettledLeft = source.getBoundingClientRect().left;
    return { beforeLeft, downImmediateLeft, downSettledLeft, moveImmediateLeft, moveSettledLeft, shown, dropImmediateLeft, dropSettledLeft };
  })()`);
  assert.equal(dragResult.shown, true, 'Horizontal strip drag must show a live placeholder');
  assert.ok(dragResult.beforeLeft > 300, 'Second frame must start past the first frame');
  assert.ok(
    Math.abs(dragResult.downImmediateLeft - dragResult.beforeLeft) <= 1 &&
      Math.abs(dragResult.downSettledLeft - dragResult.beforeLeft) <= 1,
    'Drag start must keep card at its origin without jumping to x=0',
  );
  assert.ok(
    dragResult.moveImmediateLeft > dragResult.beforeLeft + 50 &&
      Math.abs(dragResult.moveSettledLeft - dragResult.moveImmediateLeft) <= 2,
    'Dragged card must stay at dragged offset across React renders',
  );
  assert.ok(
    dragResult.dropImmediateLeft > dragResult.beforeLeft + 50 &&
      Math.abs(dragResult.dropSettledLeft - dragResult.dropImmediateLeft) <= 2,
    'Dropping a frame must settle without flashing back to old order',
  );
  await waitUntil(
    () => panes()[2] === portrait,
    'Horizontal strip drop must commit the reordered frame',
  );
  // Command+, / 설정 오버레이가 네이티브 뷰를 숨기고 사용자 정의 프리셋을 저장한 뒤 Esc로 복원되는지 검증합니다.
  openOptions();
  await waitUntil(
    () => overlayOpen() && panes().every(p => !p.view.getVisible()),
    'Options page must hide native views',
  );
  const settingsBeforeInvalidPreset = JSON.stringify(settings());
  const invalidPreset = await shell.executeJavaScript(`(() => {
    document.querySelector('[data-options-tab="presets"]').click();
    const form = document.getElementById('custom-preset-form');
    let submitted = 0;
    const onSubmit = () => submitted++;
    form.addEventListener('submit', onSubmit);
    document.getElementById('cp-name').value = 'QA Custom Phone';
    document.getElementById('cp-width').value = '199';
    document.getElementById('cp-height').value = '874';
    form.requestSubmit();
    form.removeEventListener('submit', onSubmit);
    const draft = ['cp-name', 'cp-width', 'cp-height', 'cp-dpr'].map(id => document.getElementById(id).value);
    return { submitted, draft };
  })()`);
  assert.equal(invalidPreset.submitted, 0, 'A custom preset narrower than 200 px must not submit');
  assert.deepEqual(
    invalidPreset.draft,
    ['QA Custom Phone', '199', '874', '2'],
    'A rejected custom preset must keep its draft values',
  );
  assert.equal(
    JSON.stringify(settings()),
    settingsBeforeInvalidPreset,
    'A rejected custom preset must leave settings unchanged',
  );
  await shell.executeJavaScript(`(() => {
    document.getElementById('cp-width').value = '402';
    document.getElementById('custom-preset-form').requestSubmit();
  })()`);
  await waitUntil(
    () => settings().customPresets.some(p => p.name === 'QA Custom Phone'),
    'Custom preset must be saved to settings',
  );
  const savedPreset = settings().customPresets.find(p => p.name === 'QA Custom Phone')!;
  assert.deepEqual(
    [savedPreset.closed.width, savedPreset.closed.height, savedPreset.closed.dpr],
    [402, 874, 2],
    'A corrected custom preset must save the corrected width',
  );
  await waitUntil(
    () =>
      shell.executeJavaScript(
        `['cp-name', 'cp-width', 'cp-height', 'cp-dpr'].map(id => document.getElementById(id).value).join('|') === '|412|915|2'`,
      ),
    'Saving a custom preset must reset the draft to 412x915 at DPR 2',
  );
  await shell.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))',
  );
  await waitUntil(
    () => !overlayOpen() && panes().some(p => p.view.getVisible()),
    'Closing options must restore native views',
  );
  // 반응형 프레임은 별도 설정 없이 하나의 리더를 따라갑니다. 팔로워는 스스로 문서 탐색을
  // 실행하지 않고 리더가 정착한 주소를 다시 엽니다.
  const scope = sync();
  assert.ok(scope, 'Responsive view must synchronize the opened site by default');
  // 사용자는 화면에 보이는 프레임을 조작합니다. 화면 밖 프레임은 스크롤 이벤트를 발생시키지 않습니다.
  const leader = panes().find(p => p.view.getVisible())!;
  scope.leader = leader.id;
  const follower = panes().find(p => p !== leader)!;
  await Promise.all(panes().map(p => load(p, address())));
  const postsBefore = demo.posts();
  await follower.view.webContents.executeJavaScript('window.beforeFollow = true');
  await follower.view.webContents.executeJavaScript('document.forms[1].requestSubmit()');
  await leader.view.webContents.executeJavaScript('document.forms[1].requestSubmit()');
  const settled = async (p: P, check: string) => {
    let value: unknown;
    for (let i = 0; i < 120; i++) {
      value = p.view.webContents.isLoading()
        ? undefined
        : await p.view.webContents.executeJavaScript(check).catch(() => undefined);
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return value;
  };
  assert.ok(
    await settled(follower, '!window.beforeFollow && document.readyState === "complete"'),
    "A follower must reopen the leader's new document",
  );
  assert.equal(
    await role(follower),
    '일반 직원',
    'The follower must show the session the leader created',
  );
  assert.equal(demo.posts() - postsBefore, 1, 'Only the leader may submit the form');
  const route = new URL('?after=route', address()).href;
  await leader.view.webContents.executeJavaScript('history.pushState({}, "", "?after=route")');
  assert.ok(
    await settled(follower, 'location.href === ' + JSON.stringify(route)),
    "A follower must reach the leader's route",
  );
  // 스크롤 위치는 각 레이아웃의 스크롤 가능 범위 대비 비율로 전달됩니다.
  await Promise.all(
    panes().map(p =>
      p.view.webContents.executeJavaScript('document.body.style.minHeight = "6000px"'),
    ),
  );
  await leader.view.webContents.executeJavaScript(
    'scrollTo(0, (document.scrollingElement.scrollHeight - innerHeight) / 2)',
  );
  assert.ok(
    await settled(
      follower,
      'Math.abs(scrollY / (document.scrollingElement.scrollHeight - innerHeight) - 0.5) < 0.02',
    ),
    "A follower must scroll to the leader's position",
  );
  // 같은 프로필에서 재현된 동작으로 반복되는 데이터 변경 요청은 한 번만 전송됩니다.
  const post = (p: P) =>
    p.view.webContents.executeJavaScript(
      'fetch("/qa-change", { method: "POST" }).then(() => "sent", () => "blocked")',
    );
  assert.equal(await post(leader), 'sent');
  assert.equal(await post(follower), 'sent', "A follower's own request must not be blocked");
  scope.replayedAt.set(follower.id, Date.now());
  assert.equal(
    await post(follower),
    'blocked',
    'A replayed change must not reach the server twice',
  );
  const openFold = panes().find(p => p !== foldPane && p.device?.id === 'z-fold8');
  assert.ok(openFold);
  await click(`#panes article[data-pane="${foldPane.id}"] [data-action="posture"]`);
  await waitUntil(
    () => foldPane.device?.posture === 'closed',
    'Fixture needs one folded and one unfolded pane',
  );
  win.setSize(850, 550);
  layout();
  if (process.env.PANE_QA_WORKSPACE_PNG) {
    const originalTheme = settings().theme;
    await click(`[data-frame-jump="${panes()[0].id}"]`);
    for (const theme of ['dark', 'light'] as const) {
      await shell.executeJavaScript(`window.pane.command('theme', '${theme}')`);
      await shell.executeJavaScript(`(async () => {
        for (let i=0;i<100 && document.documentElement.dataset.theme!=='${theme}';i++)
          await new Promise(done => setTimeout(done,20));
        if (document.documentElement.dataset.theme!=='${theme}') throw Error('Theme did not settle');
        await new Promise(done => requestAnimationFrame(done));
        await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished));
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      })()`);
      const rect = await shell.executeJavaScript(`({
        x:0, y:0, width:innerWidth, height:Math.ceil(document.querySelector('.frame-preview').getBoundingClientRect().top)
      })`);
      await writeFile(
        `${process.env.PANE_QA_WORKSPACE_PNG}-${theme}.png`,
        (await shell.capturePage(rect)).toPNG(),
      );
    }
    await shell.executeJavaScript(`window.pane.command('theme', '${originalTheme}')`);
  }
  await verifyConsole(shell, foldPane, openFold);
  const dockTop = () =>
    shell.executeJavaScript('document.querySelector("#console-panel").getBoundingClientRect().top');
  const fitsAbove = (y: number) =>
    panes().every(p => {
      const rect = p.clip.getBounds();
      return !p.clip.getVisible() || rect.y + rect.height <= y;
    });
  assert.ok(fitsAbove(await dockTop()), 'Responsive frames must not cover the console');
  await choose('sessions');
  await waitUntil(() => panes().every(p => p.ready), 'Account frames must load with console open');
  const panelTop = await dockTop();
  assert.ok(
    panelTop > paneGrid.top && fitsAbove(panelTop),
    'Account frames must not cover the console',
  );
  await click('#console-toggle');
  await waitUntil(
    () => !consoleDockOpen() && !fitsAbove(panelTop),
    'Closing the console restores account preview height',
  );
  assert.ok(
    fitsAbove(await dockTop()),
    'Account frames must also leave the collapsed console header clickable',
  );
  const agentOf = (p: P) => async () =>
    p.ready && !p.contents.isLoading()
      ? await p.contents.executeJavaScript('navigator.userAgent').catch(() => '')
      : '';
  const customAgent = 'Mozilla/5.0 (X11; Linux x86_64) NaranhiCustom/1.0';
  await click('#panes article:first-child [data-action="user-agent"]');
  await shell.executeJavaScript(`(() => {
    const field = document.querySelector('[data-user-agent-dialog] [data-user-agent-input]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(customAgent)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('[data-user-agent-dialog] [data-action="user-agent-apply"]');
  await waitUntil(
    async () => (await agentOf(panes()[0])()) === customAgent,
    'A custom UA must reload the frame with that UA',
  );
  assert.notEqual(
    await agentOf(panes()[1])(),
    customAgent,
    'A custom UA must stay on its own frame',
  );
  await waitUntil(
    () =>
      shell.executeJavaScript(
        '!!document.querySelector("#panes article:first-child [data-custom-user-agent]")',
      ),
    'The card must mark a custom UA',
  );
  const iphoneAgent = commonUserAgents(process.versions.chrome).find(
    pick => pick.id === 'iphone',
  )!.userAgent;
  await click('#panes article:first-child [data-action="user-agent"]');
  await click('[data-user-agent-dialog] [data-user-agent-pick="iphone"]');
  await click('[data-user-agent-dialog] [data-action="user-agent-apply"]');
  await waitUntil(
    async () => (await agentOf(panes()[0])()) === iphoneAgent,
    'A quick pick must fill and apply its UA',
  );
  await click('#panes article:first-child [data-action="user-agent"]');
  await click('[data-user-agent-dialog] [data-action="user-agent-reset"]');
  await waitUntil(
    async () => (await agentOf(panes()[0])()) === panes()[0].contents.session.getUserAgent(),
    'Resetting must restore the default UA',
  );
  await click('#panes article:first-child [data-action="inspect"]');
  const inspected = panes()[0].view.webContents;
  await waitUntil(
    () => !!inspected.devToolsWebContents,
    'Card action must bind a frontend to the selected account',
  );
  const firstFrontend = inspected.devToolsWebContents;
  assert.equal(
    await dockTop(),
    win.getContentBounds().height - paneGrid.consoleBarHeight,
    'Opening DevTools must leave the collapsed console alone',
  );
  await click('#panes article:nth-child(2) [data-action="inspect"]');
  await waitUntil(
    () => !!firstFrontend?.isDestroyed() && !!panes()[1].view.webContents.devToolsWebContents,
    'Changing the target must disconnect the previous account',
  );
  await choose('responsive');
  await waitUntil(
    () => panes().every(p => !p.view.webContents.devToolsWebContents),
    'Mode change must not silently retarget the inspector',
  );
  assert.equal(
    await dockTop(),
    win.getContentBounds().height - paneGrid.consoleBarHeight,
    'Destroying the inspected pane must restore the previously collapsed console',
  );
  console.log(
    'Desktop verification passed: live panes, resize, sync, unified console and detached frame inspector',
  );
}

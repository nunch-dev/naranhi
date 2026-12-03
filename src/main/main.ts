import { app, BaseWindow, dialog, ipcMain, session, WebContentsView } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { layout, paneGrid, partition, profiles, responsiveMetrics, safeNavigation, webURL } from '../shared/model.ts';
import type { Mode, Profile } from '../shared/model.ts';
import { visibleFrameBounds, frameRect, movedFrameOrder } from '../shared/frames.ts';
import type { FrameRect } from '../shared/frames.ts';
import { startDemo } from './demo.ts';
import { deviceChoices, devicePresets, deviceScreen, findDevice, initialDevices, maxResponsivePanes } from '../shared/devices.ts';
import type { DeviceChoice } from '../shared/devices.ts';
import { makeFieldScript, validateFieldSync } from '../shared/field-sync.ts';
import { mirrorPageKey, parseMirrorEvent, sameMirrorPage } from '../shared/mirror.ts';
import { parsePickField, samePickPage, validPickValue } from '../shared/picker.ts';
import type { PickField } from '../shared/picker.ts';
import { comparisonInput, runComparison, viewportChoices } from '../compat/compare.ts';
import { captureChrome } from '../compat/chrome.ts';
import { captureSafari, verifySafariConnection } from '../compat/safari.ts';
import { enableSafariWebDriver } from '../compat/safari-setup.ts';

const verify = process.argv.includes('--verify-desktop');
if (verify) app.setPath('userData', join(app.getPath('temp'), 'pane-workbench-qa-' + randomUUID()));
const shellURL = new URL('../renderer/shell.html', import.meta.url);
const preload = fileURLToPath(new URL('../preload/preload.cjs', import.meta.url));
const mirrorPreload = fileURLToPath(new URL('../preload/mirror-preload.cjs', import.meta.url));
const hardened = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };
type Pane = { id: string; view: WebContentsView; profile: Profile; error: string; ready: boolean; device?: DeviceChoice; appliedMetrics?: string };
let win: BaseWindow, ui: WebContentsView;
let frameScene: { viewport: FrameRect; frames: Map<string, FrameRect>; dragging: boolean } | undefined;
let mode: Mode = 'sessions';
let active: Pane[] = [];
let url = '';
let comparison: AbortController | undefined;
let safariSetupPending = false;
let mirroredPage: string | undefined;
let picker: { phase: 'picking' } | { phase: 'active'; url: string; field: PickField; source: string } | undefined;
const pickerMatches = new Set<string>();
let demo: Awaited<ReturnType<typeof startDemo>> | undefined;
type Selection = { id: string; profile: Profile; device?: DeviceChoice };
const selected: Record<Mode, Selection[]> = {
  compat: [],
  sessions: [{ id: randomUUID(), profile: 'a' }, { id: randomUUID(), profile: 'b' }],
  responsive: initialDevices.map(device => ({ id: randomUUID(), profile: 'shared', device }))
};
const protectedProfiles = new Set<Profile>();

function getSession(profile: Profile) {
  const ses = session.fromPartition(partition(profile));
  if (!protectedProfiles.has(profile)) {
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    ses.on('will-download', event => event.preventDefault());
    protectedProfiles.add(profile);
  }
  return ses;
}
function make({ id, profile, device }: Selection): Pane {
  const view = new WebContentsView({ webPreferences: { ...hardened, session: getSession(profile), preload: mirrorPreload } });
  const p: Pane = { id, view, profile, device, error: '', ready: false };
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('will-redirect', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      p.ready = false;
      p.appliedMetrics = undefined;
      pickerMatches.delete(p.id);
      if (picker?.phase === 'active' && picker.source === p.id &&
          !samePickPage(picker.url, details.url)) setPicker(undefined);
    }
  });
  view.webContents.on('did-navigate-in-page', (_event, address, isMainFrame) => {
    if (!isMainFrame || !active.includes(p) || !picker) return;
    if (picker.phase === 'active' && samePickPage(picker.url, address)) return;
    pickerMatches.delete(p.id);
    if (picker.phase === 'active' && picker.source === p.id) setPicker(undefined);
    else configurePicker(p);
    state();
  });
  view.webContents.on('did-start-loading', () => { p.error = ''; state(); });
  view.webContents.on('dom-ready', () => {
    p.ready = true;
    if (active.includes(p)) {
      configureMirror(p);
      configurePicker(p);
      bounds();
      state();
    }
  });
  view.webContents.on('render-process-gone', () => {
    p.ready = false;
    p.appliedMetrics = undefined;
    pickerMatches.delete(p.id);
    if (picker?.phase === 'active' && picker.source === p.id) setPicker(undefined);
    p.error = '화면 프로세스가 종료됐어요. 새로고침해 주세요.';
    state();
  });
  view.webContents.on('did-stop-loading', state);
  view.webContents.on('did-fail-load', (_event, code, description, _target, isMainFrame) => {
    if (isMainFrame && code !== -3) { p.error = description; state(); }
  });
  return p;
}
function state() {
  if (!ui || ui.webContents.isDestroyed()) return;
  ui.webContents.send('pane:state', {
    mode, url, viewportChoices, safariSetupAvailable: process.platform === 'darwin', pickerAvailable: mode === 'responsive' && active.length >= 2 &&
      active.some(p => p.ready && samePickPage(p.view.webContents.getURL(), p.view.webContents.getURL())),
    pickerPhase: picker?.phase ?? 'off', pickerCount: pickerMatches.size,
    mirrorAvailable: mode === 'responsive' && !!mirrorPageKey(url), mirrorEnabled: !!mirroredPage, chromium: process.versions.chrome, maxPanes: maxResponsivePanes,
    presets: devicePresets.map(p => ({ id: p.id, name: p.name, group: p.group, foldable: !!p.open })),
    items: active.map(p => {
      const preset = findDevice(p.device?.id);
      const screen = preset && p.device && deviceScreen(preset, p.device.posture, p.device.orientation);
      return {
        id: p.id, profile: p.profile, pickerMatch: pickerMatches.has(p.id), status: p.error || (p.view.webContents.isLoading() ? '불러오는 중' : (url ? '준비됨' : '주소 대기')),
        preset: preset && { name: preset.name, mobile: preset.mobile, foldable: !!preset.open, posture: p.device?.posture, screen }
      };
    })
  });
}
function bounds() {
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height });
  if (mode === 'sessions') {
    layout(width, height, active.length).forEach((rect, i) => {
      active[i].view.setBounds(rect);
      active[i].view.setVisible(Boolean(url));
    });
    return;
  }
  const scene = frameScene;
  if (!scene || scene.dragging) {
    active.forEach(p => p.view.setVisible(false));
    return;
  }
  const origin = scene.viewport;
  // Keep native contents out of the app toolbar and scrollbar.
  const x = Math.max(0, origin.x), y = Math.max(paneGrid.top, origin.y);
  const area = { x, y, width: Math.max(0, Math.min(origin.width, width - x)), height: Math.max(0, Math.min(origin.height, height - y)) };
  for (const p of active) {
    const rect = scene.frames.get(p.id);
    if (!rect) { p.view.setVisible(false); continue; }
    const visible = visibleFrameBounds(rect, area);
    p.view.setVisible(!!visible && Boolean(url));
    if (visible) p.view.setBounds({ ...visible, x: x + visible.x, y: y + visible.y });
    const preset = findDevice(p.device?.id);
    const contents = p.view.webContents;
    // Do not call the native emulation method before a render widget exists.
    if (!preset || !p.device || contents.isDestroyed() || contents.isCrashed()) continue;
    const metrics = responsiveMetrics(p.ready, rect, deviceScreen(preset, p.device.posture, p.device.orientation), preset.mobile);
    if (!metrics || p.appliedMetrics === metrics.key) continue;
    contents.enableDeviceEmulation(metrics.params);
    p.appliedMetrics = metrics.key;
  }
}
function mount(p: Pane) {
  if (mode === 'responsive') p.view.setVisible(false);
  win.contentView.addChildView(p.view);
}
function closePane(p: Pane) {
  pickerMatches.delete(p.id);
  win.contentView.removeChildView(p.view);
  p.view.webContents.close();
}
function rebuild() {
  const old = active; active = [];
  old.forEach(closePane);
  active = selected[mode].map(make);
  frameScene = undefined;
  active.forEach(mount);
  bounds();
  if (url) active.forEach(p => void load(p, url));
  state();
}
async function load(p: Pane, target: string) {
  try { await p.view.webContents.loadURL(target); } catch { /* did-fail-load reports main frame errors */ }
}
function configureMirror(p: Pane) {
  const contents = p.view.webContents;
  if (!contents.isDestroyed()) {
    contents.send('mirror:config', Boolean(mode === 'responsive' && mirroredPage && sameMirrorPage(mirroredPage, contents.getURL())));
  }
}
function setMirror(page: string | undefined) {
  mirroredPage = page;
  active.forEach(configureMirror);
}
function mirrorEvent(e: IpcMainEvent, raw: unknown) {
  if (mode !== 'responsive' || !mirroredPage || !e.senderFrame ||
      e.senderFrame !== e.sender.mainFrame || !sameMirrorPage(mirroredPage, e.senderFrame.url)) return;
  const source = active.find(p => p.ready && p.view.webContents === e.sender);
  const event = parseMirrorEvent(raw);
  if (!source || !event || !sameMirrorPage(mirroredPage, e.sender.getURL())) return;
  for (const p of active) {
    const other = p.view.webContents;
    if (p !== source && p.ready && !other.isDestroyed() && !other.isCrashed() && sameMirrorPage(mirroredPage, other.getURL())) {
      other.send('mirror:apply', event, e.senderFrame.url);
    }
  }
}

function configurePicker(p: Pane) {
  const contents = p.view.webContents;
  if (contents.isDestroyed() || !p.ready) return;
  const address = contents.getURL();
  const config = mode === 'responsive' && picker && samePickPage(address, address)
    ? picker.phase === 'picking'
      ? { url: address, phase: 'picking' as const }
      : samePickPage(picker.url, address) ? { url: picker.url, phase: 'active' as const, field: picker.field } : null
    : null;
  contents.send('picker:config', config);
}
function setPicker(next: typeof picker) {
  picker = next;
  pickerMatches.clear();
  active.forEach(configurePicker);
}
function pickSender(e: IpcMainEvent) {
  if (mode !== 'responsive' || !picker || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
  const address = e.senderFrame.url;
  if (!samePickPage(address, e.sender.getURL())) return;
  const pane = active.find(p => p.ready && p.view.webContents === e.sender);
  if (pane) return { pane, address };
}
function pickerPicked(e: IpcMainEvent, raw: unknown) {
  const sender = pickSender(e);
  const field = parsePickField(raw);
  if (!sender || picker?.phase !== 'picking' || !field) return;
  setPicker({ phase: 'active', url: sender.address, field, source: sender.pane.id });
  state();
}
function pickerMatch(e: IpcMainEvent, matched: unknown) {
  const sender = pickSender(e);
  if (!sender || picker?.phase !== 'active' || !samePickPage(picker.url, sender.address) || typeof matched !== 'boolean') return;
  if (pickerMatches.has(sender.pane.id) === matched) return;
  if (matched) pickerMatches.add(sender.pane.id);
  else pickerMatches.delete(sender.pane.id);
  state();
}
function pickerInput(e: IpcMainEvent, raw: unknown) {
  const sender = pickSender(e);
  if (!sender || picker?.phase !== 'active' || !samePickPage(picker.url, sender.address) || !raw || typeof raw !== 'object') return;
  const { value } = raw as { value?: unknown };
  if (!validPickValue(value)) return;
  for (const p of active) {
    const contents = p.view.webContents;
    if (p === sender.pane || !p.ready || contents.isDestroyed() || contents.isCrashed() || !samePickPage(picker.url, contents.getURL())) continue;
    contents.send('picker:apply', { url: picker.url, field: picker.field, value });
  }
}

function command(e: IpcMainInvokeEvent, action: string, payload: unknown, data: unknown) {
  if (e.sender !== ui.webContents || e.senderFrame !== ui.webContents.mainFrame || e.senderFrame?.url !== shellURL.href) {
    throw new Error('Untrusted request');
  }
  if (action === 'safari-webdriver-setup' || action === 'safari-webdriver-check') {
    if (mode !== 'compat' || comparison || safariSetupPending) throw new Error('진행 중인 검사를 마친 뒤 Safari 연결을 확인해 주세요.');
    safariSetupPending = true;
    return (async () => {
      if (action === 'safari-webdriver-setup') {
        const result = await enableSafariWebDriver({
          confirm: async () => {
            if (win.isDestroyed() || mode !== 'compat') return false;
            const response = await dialog.showMessageBox(win, {
              type: 'warning',
              title: 'Safari 웹드라이버 설정',
              message: 'Safari 원격 자동화를 허용할까요?',
              detail: 'macOS가 관리자 인증을 요청하면 시스템 창에서 승인해 주세요. 승인 후 Safari 테스트 창을 잠깐 열어 연결을 확인합니다. 설정은 Safari의 개발자 설정에서 언제든 끌 수 있습니다.',
              buttons: ['취소', 'macOS에서 승인'],
              defaultId: 0,
              cancelId: 0
            });
            return response.response === 1;
          }
        });
        if (result !== 'configured') return { status: result };
      }
      if (win.isDestroyed() || mode !== 'compat') return { status: 'cancelled' };
      try {
        const connection = await verifySafariConnection(AbortSignal.timeout(15_000));
        return { status: 'connected', ...connection };
      } catch (error) {
        const reason = error instanceof Error && error.name !== 'TimeoutError' && error.name !== 'AbortError'
          ? error.message : 'Safari 테스트 창이 시간 안에 응답하지 않았어요.';
        return { status: 'not-connected', reason };
      }
    })().finally(() => { safariSetupPending = false; });
  }
  if (action === 'compare-browsers') {
    if (mode !== 'compat') throw new Error('호환성 검사 탭에서 실행해 주세요.');
    if (comparison) throw new Error('이미 실행 중인 비교가 있어요.');
    if (safariSetupPending) throw new Error('Safari 설정을 마친 뒤 비교해 주세요.');
    const input = comparisonInput(payload, data);
    const controller = new AbortController();
    comparison = controller;
    return runComparison(input.url, input.size, { Chrome: captureChrome, Safari: captureSafari }, controller.signal)
      .then(results => ({ size: input.size, results }))
      .finally(() => { if (comparison === controller) comparison = undefined; });
  }
  if (action === 'frame-scene') {
    if (mode !== 'responsive' || !payload || typeof payload !== 'object') return;
    const value = payload as { viewport?: unknown; frames?: unknown; dragging?: unknown };
    const viewport = frameRect(value.viewport);
    if (!viewport || !Array.isArray(value.frames) || value.frames.length > maxResponsivePanes) return;
    const frames = new Map<string, FrameRect>();
    for (const entry of value.frames) {
      if (!entry || typeof entry.id !== 'string' || !active.some(p => p.id === entry.id)) continue;
      const rect = frameRect(entry.rect);
      if (rect) frames.set(entry.id, rect);
    }
    frameScene = { viewport, frames, dragging: value.dragging === true };
    bounds();
    return;
  }
  if (action === 'field-fill') {
    if (mode !== 'responsive' || !url) throw new Error('반응형 보기에서 주소를 먼저 열어 주세요.');
    const field = validateFieldSync(payload, data);
    const origin = new URL(url).origin;
    const script = makeFieldScript(origin, field.selector, field.value);
    return Promise.all(active.map(async p => {
      const contents = p.view.webContents;
      if (!p.ready || contents.isDestroyed() || contents.isCrashed()) return 'unavailable';
      try { return await contents.executeJavaScript(script); } catch { return 'unavailable'; }
    }));
  }
  if (action === 'picker-toggle') {
    if (picker) setPicker(undefined);
    else {
      if (mode !== 'responsive' || active.length < 2 || !active.some(p => p.ready && samePickPage(p.view.webContents.getURL(), p.view.webContents.getURL()))) {
        throw new Error('웹페이지를 열고 화면을 두 개 이상 준비해 주세요.');
      }
      setMirror(undefined);
      setPicker({ phase: 'picking' });
    }
  } else if (action === 'mirror-toggle') {
    if (payload === true && (mode !== 'responsive' || !mirrorPageKey(url))) {
      throw new Error('동작 동기화는 localhost 테스트 페이지에서만 켤 수 있어요.');
    }
    if (payload === true) setPicker(undefined);
    setMirror(payload === true ? url : undefined);
  } else if (action === 'frame-move' && mode === 'responsive') {
    const from = active.findIndex(p => p.id === payload);
    const to = typeof data === 'string' ? active.findIndex(p => p.id === data) : -1;
    const ordered = movedFrameOrder(active, from, to);
    const selection = movedFrameOrder(selected.responsive, from, to);
    if (ordered && selection) {
      active = ordered;
      selected.responsive = selection;
    }
  } else if (action === 'open') {
    url = webURL(payload);
    setMirror(undefined);
    setPicker(undefined);
    active.forEach(p => void load(p, url));
  } else if (action === 'demo' || action === 'mirror-demo') {
    if (!demo) throw new Error('데모를 시작하지 못했어요.');
    setMirror(undefined);
    setPicker(undefined);
    url = demo.url;
    mode = action === 'mirror-demo' ? 'responsive' : 'sessions';
    rebuild();
  } else if (action === 'layout') {
    if (payload !== 'sessions' && payload !== 'responsive' && payload !== 'compat') return;
    if (mode !== payload) { setMirror(undefined); setPicker(undefined); mode = payload; rebuild(); }
  } else if (action === 'device-add' && mode === 'responsive') {
    const choices = deviceChoices(payload, data === true, maxResponsivePanes - active.length);
    if (!choices.length) throw new Error('프리셋을 확인해 주세요. 반응형 화면은 최대 8개까지 추가할 수 있어요.');
    for (const device of choices) {
      const choice: Selection = { id: randomUUID(), profile: 'shared', device };
      const pane = make(choice);
      selected.responsive.push(choice);
      active.push(pane);
      mount(pane);
      if (url) void load(pane, url);
    }
    bounds();
  } else if (action === 'refresh') {
    active.forEach(p => p.view.webContents.reload());
  } else if (action === 'profile' || action === 'back' || action === 'inspect' || action === 'capture' || action === 'device-remove' || action === 'posture' || action === 'rotate') {
    if (typeof payload !== 'number' || !Number.isInteger(payload) || !active[payload]) return;
    const p = active[payload];
    if (action === 'device-remove' && mode === 'responsive' && active.length > 1) {
      active.splice(payload, 1);
      selected.responsive.splice(payload, 1);
      closePane(p);
      if (active.length < 2 || (picker?.phase === 'active' && picker.source === p.id)) setPicker(undefined);
      bounds();
    }
    if (action === 'posture' && mode === 'responsive' && p.device && findDevice(p.device.id)?.open) {
      p.device = { ...p.device, posture: p.device.posture === 'closed' ? 'open' : 'closed' };
      selected.responsive[payload] = { id: p.id, profile: p.profile, device: p.device };
      bounds();
    }
    if (action === 'rotate' && mode === 'responsive' && p.device) {
      const preset = findDevice(p.device.id);
      if (preset?.mobile) {
        const screen = deviceScreen(preset, p.device.posture, p.device.orientation);
        p.device = { ...p.device, orientation: screen.width > screen.height ? 'portrait' : 'landscape' };
        selected.responsive[payload] = { id: p.id, profile: p.profile, device: p.device };
      }
    }
    if (action === 'back') {
      const history = p.view.webContents.navigationHistory;
      if (history.canGoBack()) history.goBack();
    }
    if (action === 'inspect') p.view.webContents.openDevTools({ mode: 'detach' });
    if (action === 'profile' && profiles.includes(data as Profile) && data !== p.profile) {
      const selection = { id: p.id, profile: data as Profile, device: p.device };
      selected[mode][payload] = selection;
      const current = p.view.webContents.getURL();
      const replacement = make(selection);
      active[payload] = replacement;
      closePane(p);
      mount(replacement);
      bounds();
      if (safeNavigation(current)) void load(replacement, current);
      else if (url) void load(replacement, url);
    }
    if (action === 'capture') {
      return (async () => {
        const bitmap = await p.view.webContents.capturePage();
        if (bitmap.isEmpty()) throw new Error('캡처할 화면이 없어요.');
        const result = await dialog.showSaveDialog(win, { defaultPath: 'pane-' + (payload + 1) + '.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
        if (!result.canceled && result.filePath) await writeFile(result.filePath, bitmap.toPNG());
      })();
    }
  }
  state();
}
function createWindow() {
  win = new BaseWindow({
    width: 1360, height: 850, minWidth: 850, minHeight: 550, title: 'Pane Workbench', backgroundColor: '#f8fafd',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : {})
  });
  ui = new WebContentsView({ webPreferences: { ...hardened, preload } });
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.webContents.on('will-navigate', e => e.preventDefault());
  win.contentView.addChildView(ui);
  ui.webContents.on('did-finish-load', state);
  void ui.webContents.loadURL(shellURL.href);
  win.on('resize', bounds);
  win.on('closed', () => {
    active.forEach(p => p.view.webContents.close());
    active = [];
    ui.webContents.close();
    app.quit();
  });
  rebuild();
}

async function verifyDesktop() {
  if (!demo) throw new Error('Demo missing');
  if (ui.webContents.isLoading()) await new Promise<void>(resolve => ui.webContents.once('did-finish-load', () => resolve()));
  const choose = async (tab: Mode) => {
    await ui.webContents.executeJavaScript(
      'document.querySelector("[data-mode=' + tab + ']").click()'
    );
    for (let i = 0; i < 100 && mode !== tab; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(mode, tab, 'Toolbar mode switch must reach the main process');
  };
  await choose('responsive');
  assert.equal(active.length, 3);
  assert.ok(active.every(p => !p.appliedMetrics), 'Blank panes must not try to emulate an uninitialized renderer');
  await choose('sessions');
  url = demo.url;
  const loaded = (p: Pane) => new Promise<void>(resolve => p.view.webContents.once('did-finish-load', () => resolve()));
  const sign = async (p: Pane, index: number) => {
    const ready = loaded(p);
    await p.view.webContents.executeJavaScript('document.forms[' + index + '].requestSubmit()');
    await ready;
  };
  const role = (p: Pane) => p.view.webContents.executeJavaScript('document.querySelector("#role").innerText');
  await Promise.all(active.map(p => load(p, url)));
  await sign(active[0], 0); await sign(active[1], 1);
  assert.equal(await role(active[0]), '결재자');
  assert.equal(await role(active[1]), '일반 직원');
  await active[0].view.webContents.executeJavaScript('localStorage.setItem("verification", "left-only")');
  assert.equal(await active[1].view.webContents.executeJavaScript('localStorage.getItem("verification")'), null);
  await sign(active[0], 2);
  await load(active[1], url);
  assert.equal(await role(active[0]), '로그인 안 됨');
  assert.equal(await role(active[1]), '일반 직원');
  await choose('responsive');
  for (let i = 0; i < 100 && active.some(p => !p.appliedMetrics); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(active.every(p => p.appliedMetrics), 'All loaded responsive panes must apply their metrics');
  for (const size of [1320, 990]) {
    win.setSize(size, 750); bounds();
    const measured = await Promise.all(active.map(p => p.view.webContents.executeJavaScript('({width: innerWidth, compact: matchMedia("(max-width: 767px)").matches})')));
    assert.deepEqual(measured.map(p => p.width), [360, 768, 1440]);
    assert.deepEqual(measured.map(p => p.compact), [true, false, false]);
  }
  await sign(active[0], 0);
  await load(active[1], url);
  assert.equal(await role(active[1]), '결재자');
  await choose('sessions');
  await choose('responsive');
  for (let i = 0; i < 100 && active.some(p => !p.appliedMetrics); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(active.every(p => p.appliedMetrics), 'Switching again must recreate usable responsive panes');
  // Use the app controls for the multi-device regression, not mocked Electron views.
  const waitUntil = async (check: () => boolean, label: string) => {
    for (let i = 0; i < 160 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(check(), label);
  };
  const click = (selector: string) => ui.webContents.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const select = (preset: string) => ui.webContents.executeJavaScript(
    '(() => {const el = document.querySelector("#preset"); el.value = ' + JSON.stringify(preset) + '; el.dispatchEvent(new Event("change"));})()'
  );
  await waitUntil(() => !!frameScene?.frames.get(active[0].id), 'Responsive frame geometry must reach the main process');
  const beforeResize = frameScene!.frames.get(active[0].id)!;
  const otherBefore = frameScene!.frames.get(active[1].id)!;
  await ui.webContents.executeJavaScript(
    'document.querySelector("#panes article:first-child .frame-grip").dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowLeft", bubbles:true}))'
  );
  await waitUntil(() => (frameScene?.frames.get(active[0].id)?.width ?? Infinity) < beforeResize.width,
    'A resize control must change the selected frame size');
  const resized = frameScene!.frames.get(active[0].id)!;
  const otherAfter = frameScene!.frames.get(active[1].id)!;
  assert.ok(Math.abs(resized.height - resized.width * 800 / 360) < 3, 'Portrait frame must retain the preset ratio');
  assert.deepEqual([otherAfter.width, otherAfter.height], [otherBefore.width, otherBefore.height]);
  assert.equal(await active[0].view.webContents.executeJavaScript('innerWidth'), 360, 'Scaling must not change the page breakpoint');
  await select('z-fold8');
  await click('#add-pair');
  await waitUntil(() => active.length === 5, 'Fold pair must add two independent panes');
  for (const [id, count] of [['iphone-duo', 6], ['ipad-11', 7], ['wide', 8]] as const) {
    await select(id);
    await click('#add-device');
    await waitUntil(() => active.length === count, 'Preset must add one pane');
  }
  await waitUntil(() => active.every(p => p.appliedMetrics), 'All eight documents must initialize');
  const selectedWidths = await Promise.all(active.map(p => p.view.webContents.executeJavaScript('innerWidth')));
  assert.deepEqual(selectedWidths, active.map(p => deviceScreen(findDevice(p.device!.id)!, p.device!.posture).width));
  const foldPane = active[3];
  const key = foldPane.appliedMetrics;
  await click('#panes article:nth-child(4) [data-action="posture"]');
  await waitUntil(() => foldPane.appliedMetrics !== key, 'Fold toggle must resize without creating a new page');
  assert.equal(active[3], foldPane);
  assert.equal(await foldPane.view.webContents.executeJavaScript('innerWidth'), deviceScreen(findDevice('z-fold8')!, 'open').width);
  assert.equal(await ui.webContents.executeJavaScript('document.querySelector("#add-device").disabled'), true);
  await click('#panes article:nth-child(8) [data-action="device-remove"]');
  await waitUntil(() => active.length === 7, 'Removing a pane must release its view');
  assert.equal(await ui.webContents.executeJavaScript(
    '(() => {const c=document.querySelector("#canvas"); return c.scrollWidth > c.clientWidth && getComputedStyle(c).overflowY === "hidden";})()'
  ), true, 'Eight panes must scroll horizontally only');
  const portrait = active[0], neighbor = active[1];
  await click('#panes article:first-child [data-action="rotate"]');
  await waitUntil(() => portrait.device?.orientation === 'landscape', 'Mobile rotation must update orientation');
  await waitUntil(() => !!portrait.appliedMetrics?.startsWith('800:360:'), 'Mobile rotation must swap CSS dimensions');
  assert.equal(await portrait.view.webContents.executeJavaScript('innerWidth'), 800);
  await click('#panes article:first-child .move-right');
  await waitUntil(() => active[1] === portrait, 'Arrow control must reorder the original frame');
  assert.equal(active[0], neighbor);
  const indicator = await ui.webContents.executeJavaScript(`(() => {
    const cards = document.querySelectorAll('#panes article');
    const transfer = new DataTransfer();
    cards[1].querySelector('.frame-reorder').dispatchEvent(new DragEvent('dragstart', {bubbles:true,dataTransfer:transfer}));
    const target = cards[2], r = target.getBoundingClientRect();
    target.dispatchEvent(new DragEvent('dragover', {bubbles:true,clientX:r.right-1,dataTransfer:transfer}));
    const shown = target.dataset.dropLabel;
    target.dispatchEvent(new DragEvent('drop', {bubbles:true,clientX:r.right-1,dataTransfer:transfer}));
    return shown;
  })()`);
  assert.equal(indicator, '3번째 자리');
  await waitUntil(() => active[2] === portrait, 'Dropping must use the shown insertion index');
  const statuses = await ui.webContents.executeJavaScript('window.pane.command("field-fill", "#sample-search", "search fixture")');
  assert.ok(statuses.every((s: string) => s === 'filled'), 'The same safe field should fill in each loaded demo');
  assert.equal(await portrait.view.webContents.executeJavaScript('document.querySelector("#sample-search").value'), 'search fixture');
  console.log('Desktop verification passed: live panes, horizontal scrolling, fixed-ratio resizing, rotation, reordering and field fill');
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { comparison?.abort(); demo?.close(); });
void app.whenReady().then(async () => {
  demo = await startDemo();
  ipcMain.handle('pane:command', command);
  ipcMain.on('mirror:event', mirrorEvent);
  ipcMain.on('picker:picked', pickerPicked);
  ipcMain.on('picker:match', pickerMatch);
  ipcMain.on('picker:input', pickerInput);
  createWindow();
  if (verify) {
    const timer = setTimeout(() => { console.error('Desktop verification timed out'); app.exit(1); }, 20000);
    try { await verifyDesktop(); clearTimeout(timer); app.quit(); }
    catch (err) { clearTimeout(timer); console.error(err); app.exit(1); }
  }
}).catch(err => { console.error(err); app.exit(1); });

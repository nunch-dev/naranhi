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
import { actionRecipients, actionPage, sameActionPage, parsePaneAction, followableActionURL, compareNavigation, followTarget, mutationKey, parsePaneScroll, repeatsLeaderMutation, replayWindowMs } from '../shared/actions.ts';

const verify = process.argv.includes('--verify-desktop');
if (verify) app.setPath('userData', join(app.getPath('temp'), 'pane-workbench-qa-' + randomUUID()));
const shellURL = new URL('../renderer/shell.html', import.meta.url);
const preload = fileURLToPath(new URL('../preload/preload.cjs', import.meta.url));
const actionPreload = fileURLToPath(new URL('../preload/action-preload.cjs', import.meta.url));
const hardened = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };
type Pane = { id: string; view: WebContentsView; profile: Profile; error: string; ready: boolean; device?: DeviceChoice; appliedMetrics?: string; rendererNavigation?: boolean };
let win: BaseWindow, ui: WebContentsView;
let frameScene: { viewport: FrameRect; frames: Map<string, FrameRect>; dragging: boolean } | undefined;
let mode: Mode = 'responsive';
let active: Pane[] = [];
let url = '';
// Responsive frames show one profile at several sizes. The leader is the frame
// the user last touched; the others replay its actions and follow its address.
type ActionSync = {
  id: string; origin: string; leader: string;
  // A leader commit waiting to be copied once the leader settles.
  follow?: { newDocument: boolean; timer: NodeJS.Timeout };
  leaderMutations: Map<string, number>; replayedAt: Map<string, number>;
};
let actionSync: ActionSync | undefined;
let demo: Awaited<ReturnType<typeof startDemo>> | undefined;
type Selection = { id: string; profile: Profile; device?: DeviceChoice };
const selected: Record<Mode, Selection[]> = {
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
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: repeatedFollowerMutation(details) }));
    protectedProfiles.add(profile);
  }
  return ses;
}
function make({ id, profile, device }: Selection): Pane {
  const view = new WebContentsView({ webPreferences: { ...hardened, session: getSession(profile), preload: actionPreload } });
  const p: Pane = { id, view, profile, device, error: '', ready: false };
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (event) => {
    // A follower takes documents only from the leader, so a replayed link or
    // form submission never runs twice.
    if (!safeNavigation(event.url) || (actionSync && actionSync.leader !== p.id && active.includes(p))) event.preventDefault();
    else p.rendererNavigation = true;
  });
  view.webContents.on('will-redirect', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      p.ready = false;
      p.appliedMetrics = undefined;
    }
  });
  view.webContents.on('did-navigate-in-page', (_event, _address, isMainFrame) => {
    if (!isMainFrame || !active.includes(p) || !actionSync) return;
    configureActionSync(p);
    if (actionSync.leader === p.id) queueFollow(actionSync, false);
    state();
  });
  view.webContents.on('did-navigate', () => {
    // Only the page itself can produce a document the followers could not
    // reach; a document the app opened in every frame is not reopened.
    const newDocument = Boolean(p.rendererNavigation);
    p.rendererNavigation = false;
    if (actionSync?.leader === p.id) queueFollow(actionSync, newDocument);
  });
  view.webContents.on('did-start-loading', () => { p.error = ''; state(); });
  view.webContents.on('dom-ready', () => {
    p.ready = true;
    if (active.includes(p)) {
      configureActionSync(p);
      bounds();
      state();
    }
  });
  view.webContents.on('render-process-gone', () => {
    p.ready = false;
    p.appliedMetrics = undefined;
    p.error = '화면 프로세스가 종료됐어요. 새로고침해 주세요.';
    state();
  });
  view.webContents.on('did-stop-loading', () => {
    if (actionSync?.leader === p.id && actionSync.follow) queueFollow(actionSync, false);
    state();
  });
  view.webContents.on('did-fail-load', (_event, code, description, _target, isMainFrame) => {
    if (isMainFrame && code !== -3) { p.error = description; state(); }
  });
  return p;
}
function readyWebPanes() {
  return active.filter(p => p.ready && !p.view.webContents.isDestroyed() && !p.view.webContents.isCrashed());
}
function state() {
  if (!ui || ui.webContents.isDestroyed()) return;
  const reference = actionSync && active.find(p => p.id === actionSync?.leader);
  ui.webContents.send('pane:state', {
    mode, url,
    actionEnabled: Boolean(actionSync),
    actionAddress: actionSync && reference && followableActionURL(reference.view.webContents.getURL(), actionSync.origin),
    chromium: process.versions.chrome, maxPanes: maxResponsivePanes,
    presets: devicePresets.map(p => ({ id: p.id, name: p.name, group: p.group, mobile: p.mobile, closed: p.closed, open: p.open })),
    items: active.map(p => {
      const preset = findDevice(p.device?.id);
      const screen = preset && p.device && deviceScreen(preset, p.device.posture, p.device.orientation);
      const navigation = actionSync && reference && frameNavigation(actionSync, p, reference);
      return {
        id: p.id, profile: p.profile, navigation: p === reference ? 'reference' : navigation && compareNavigation(navigation),
        status: p.error || (p.view.webContents.isLoading() ? '불러오는 중' : (url ? '준비됨' : '주소 대기')),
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
    p.appliedMetrics = metrics.key;
    void emulate(p, metrics.key, metrics.params);
  }
}
// Electron's enableDeviceEmulation lays a mobile page out at a desktop width
// (360 came out as 1440); the DevTools protocol override yields the preset.
async function emulate(p: Pane, key: string, params: NonNullable<ReturnType<typeof responsiveMetrics>>['params']) {
  const debug = p.view.webContents.debugger;
  try {
    if (!debug.isAttached()) debug.attach('1.3');
    await debug.sendCommand('Emulation.setDeviceMetricsOverride', params);
    await debug.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: params.mobile });
  } catch (error) {
    // Let the next layout pass apply it again instead of keeping a size that never took effect.
    if (p.appliedMetrics === key) p.appliedMetrics = undefined;
    console.error('Device emulation failed', error);
  }
}
function mount(p: Pane) {
  if (mode === 'responsive') p.view.setVisible(false);
  win.contentView.addChildView(p.view);
}
function closePane(p: Pane) {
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
  syncResponsive();
  if (url) active.forEach(p => void load(p, url));
  state();
}
async function load(p: Pane, target: string) {
  try { await p.view.webContents.loadURL(target); } catch { /* did-fail-load reports main frame errors */ }
}
function configureActionSync(p: Pane) {
  const contents = p.view.webContents;
  if (contents.isDestroyed() || contents.isCrashed() || !p.ready) return;
  const scope = actionSync;
  contents.send('action-sync:config', scope && actionPage(contents.getURL())?.origin === scope.origin
    ? { id: scope.id, origin: scope.origin } : null);
}

function scopedSender(e: IpcMainEvent, id: unknown, page: unknown) {
  const scope = actionSync, frame = e.senderFrame;
  if (!scope || id !== scope.id || typeof page !== 'string' ||
      actionPage(page)?.origin !== scope.origin || !frame || frame !== e.sender.mainFrame ||
      frame.url !== page || e.sender.getURL() !== page) return;
  const pane = active.find(p => p.ready && p.view.webContents === e.sender);
  if (pane) return { scope, pane, page };
}
function frameNavigation(scope: ActionSync, pane: Pane, reference: Pane) {
  if (pane === reference) return;
  const contents = pane.view.webContents;
  const leader = reference.view.webContents;
  if (contents.isDestroyed() || contents.isCrashed() || leader.isDestroyed() || leader.isCrashed()) return;
  return { origin: scope.origin, current: contents.getURL(), reference: leader.getURL(),
    loading: contents.isLoadingMainFrame() || leader.isLoadingMainFrame() };
}
function startActionFrom(scope: ActionSync, pane: Pane) {
  if (scope.leader === pane.id || actionPage(pane.view.webContents.getURL())?.origin !== scope.origin) return;
  scope.leader = pane.id;
  clearTimeout(scope.follow?.timer);
  scope.follow = undefined;
  state();
}
function relayIntent(e: IpcMainEvent, id: unknown, page: unknown) {
  const sender = scopedSender(e, id, page);
  if (sender) startActionFrom(sender.scope, sender.pane);
}
function relayAction(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
  const sender = scopedSender(e, id, page);
  const event = parsePaneAction(raw);
  if (!sender || !event) return;
  const { scope, pane, page: sourcePage } = sender;
  startActionFrom(scope, pane);
  const peers = readyWebPanes().filter(p => p !== pane && sameActionPage(sourcePage, p.view.webContents.getURL()))
    .map(p => ({ pane: p, partition: partition(p.profile) }));
  const { recipients } = actionRecipients(event, partition(pane.profile), peers);
  const now = Date.now();
  for (const { pane: recipient } of recipients) {
    if (event.kind !== 'input') scope.replayedAt.set(recipient.id, now);
    recipient.view.webContents.send('action-sync:apply', scope.id, sourcePage, event);
  }
}
function relayScroll(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
  const sender = scopedSender(e, id, page);
  const scroll = parsePaneScroll(raw);
  // Followers scroll as a result of this relay; only the leader's position counts.
  if (!sender || !scroll || sender.scope.leader !== sender.pane.id) return;
  for (const p of readyWebPanes()) {
    if (p !== sender.pane && sameActionPage(sender.page, p.view.webContents.getURL())) {
      p.view.webContents.send('action-sync:apply-scroll', sender.scope.id, sender.page, scroll);
    }
  }
}
function queueFollow(scope: ActionSync, newDocument: boolean) {
  clearTimeout(scope.follow?.timer);
  // A replayed in-page route usually lands in the followers on its own; give it
  // a moment before reopening only the frames that did not get there.
  scope.follow = { newDocument: newDocument || Boolean(scope.follow?.newDocument), timer: setTimeout(() => followLeader(scope), 250) };
}
function followLeader(scope: ActionSync) {
  const leader = active.find(p => p.id === scope.leader);
  const reference = leader?.view.webContents;
  // A leader still loading reports did-stop-loading, which queues this again.
  if (actionSync !== scope || !scope.follow || !leader || !reference || reference.isDestroyed() || reference.isLoadingMainFrame()) return;
  const { newDocument } = scope.follow;
  scope.follow = undefined;
  for (const p of active) {
    const contents = p.view.webContents;
    if (p === leader || contents.isDestroyed()) continue;
    const target = followTarget({ origin: scope.origin, current: contents.getURL(), reference: reference.getURL(), newDocument });
    if (target) void load(p, target);
  }
  state();
}
function repeatedFollowerMutation(details: Electron.OnBeforeRequestListenerDetails) {
  const scope = actionSync;
  const key = scope && details.resourceType === 'xhr' ? mutationKey(details.method, details.url) : undefined;
  const pane = key && active.find(p => !p.view.webContents.isDestroyed() && p.view.webContents.id === details.webContentsId);
  if (!scope || !key || !pane) return false;
  const now = Date.now();
  if (pane.id === scope.leader) {
    for (const [sent, at] of scope.leaderMutations) if (now - at > replayWindowMs) scope.leaderMutations.delete(sent);
    scope.leaderMutations.set(key, now);
    return false;
  }
  // Another profile is another session, so its change is its own.
  const leader = active.find(p => p.id === scope.leader);
  return leader?.profile === pane.profile &&
    repeatsLeaderMutation({ leaderSentAt: scope.leaderMutations.get(key), replayedAt: scope.replayedAt.get(pane.id), now });
}
function syncResponsive() {
  const origin = mode === 'responsive' ? actionPage(url)?.origin : undefined;
  if (actionSync?.origin !== origin) {
    clearTimeout(actionSync?.follow?.timer);
    actionSync = origin ? { id: randomUUID(), origin, leader: active[0]?.id ?? '', leaderMutations: new Map(), replayedAt: new Map() } : undefined;
  }
  active.forEach(configureActionSync);
}

function command(e: IpcMainInvokeEvent, action: string, payload: unknown, data: unknown) {
  if (e.sender !== ui.webContents || e.senderFrame !== ui.webContents.mainFrame || e.senderFrame?.url !== shellURL.href) {
    throw new Error('Untrusted request');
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
  if (action === 'frame-move' && mode === 'responsive') {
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
    syncResponsive();
    active.forEach(p => void load(p, url));
  } else if (action === 'layout') {
    if (payload !== 'sessions' && payload !== 'responsive') return;
    if (mode !== payload) { actionSync = undefined; mode = payload; rebuild(); }
  } else if (action === 'device-add' && mode === 'responsive') {
    const choices = deviceChoices(payload, data === true, maxResponsivePanes - active.length);
    if (!choices.length) throw new Error('프리셋을 확인해 주세요. 반응형 화면은 최대 8개까지 추가할 수 있어요.');
    for (const device of choices) {
      const choice: Selection = { id: randomUUID(), profile: 'shared', device };
      const pane = make(choice);
      selected.responsive.push(choice);
      active.push(pane);
      mount(pane);
      const currentLeaderURL = actionSync && active.find(p => p.id === actionSync?.leader)?.view.webContents.getURL();
      const linkedURL = actionSync && currentLeaderURL && followableActionURL(currentLeaderURL, actionSync.origin);
      if (linkedURL || url) void load(pane, linkedURL || url);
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
      if (actionSync?.leader === p.id) actionSync.leader = active[0].id;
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
      if (history.canGoBack()) {
        if (actionSync) startActionFrom(actionSync, p);
        history.goBack();
      }
    }
    if (action === 'inspect') p.view.webContents.openDevTools({ mode: 'detach' });
    // Responsive frames are one profile shown at several sizes.
    if (action === 'profile' && mode === 'sessions' && profiles.includes(data as Profile) && data !== p.profile) {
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
    '(() => {document.querySelector("#preset").click(); document.getElementById("preset-option-" + ' + JSON.stringify(preset) + ').click();})()'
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
  // Responsive frames follow one leader with no setup. A follower never runs
  // a document navigation of its own; it reopens what the leader settled on.
  const scope = actionSync;
  assert.ok(scope, 'Responsive view must synchronize the opened site by default');
  // A user drives a frame they can see; an off-screen frame renders no scroll events.
  const leader = active.find(p => p.view.getVisible())!;
  scope.leader = leader.id;
  const follower = active.find(p => p !== leader)!;
  await Promise.all(active.map(p => load(p, url)));
  const postsBefore = demo.posts();
  await follower.view.webContents.executeJavaScript('window.beforeFollow = true');
  await follower.view.webContents.executeJavaScript('document.forms[1].requestSubmit()');
  await leader.view.webContents.executeJavaScript('document.forms[1].requestSubmit()');
  const settled = async (p: Pane, check: string) => {
    let value: unknown;
    for (let i = 0; i < 120; i++) {
      value = p.view.webContents.isLoading() ? undefined : await p.view.webContents.executeJavaScript(check).catch(() => undefined);
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return value;
  };
  assert.ok(await settled(follower, '!window.beforeFollow && document.readyState === "complete"'), 'A follower must reopen the leader\'s new document');
  assert.equal(await role(follower), '일반 직원', 'The follower must show the session the leader created');
  assert.equal(demo.posts() - postsBefore, 1, 'Only the leader may submit the form');
  const route = new URL('?after=route', url).href;
  await leader.view.webContents.executeJavaScript('history.pushState({}, "", "?after=route")');
  assert.ok(await settled(follower, 'location.href === ' + JSON.stringify(route)), 'A follower must reach the leader\'s route');
  // Scroll positions travel as a fraction of each layout's scrollable range.
  await Promise.all(active.map(p => p.view.webContents.executeJavaScript('document.body.style.minHeight = "6000px"')));
  await leader.view.webContents.executeJavaScript('scrollTo(0, (document.scrollingElement.scrollHeight - innerHeight) / 2)');
  assert.ok(await settled(follower, 'Math.abs(scrollY / (document.scrollingElement.scrollHeight - innerHeight) - 0.5) < 0.02'), 'A follower must scroll to the leader\'s position');
  // A data change repeated by a replayed action in the same profile is sent once.
  const post = (p: Pane) => p.view.webContents.executeJavaScript('fetch("/qa-change", { method: "POST" }).then(() => "sent", () => "blocked")');
  assert.equal(await post(leader), 'sent');
  assert.equal(await post(follower), 'sent', 'A follower\'s own request must not be blocked');
  scope.replayedAt.set(follower.id, Date.now());
  assert.equal(await post(follower), 'blocked', 'A replayed change must not reach the server twice');
  console.log('Desktop verification passed: live panes, horizontal scrolling, fixed-ratio resizing, rotation, reordering and responsive sync');
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { demo?.close(); });
void app.whenReady().then(async () => {
  if (verify) demo = await startDemo();
  ipcMain.handle('pane:command', command);
  ipcMain.on('action-sync:intent', relayIntent);
  ipcMain.on('action-sync:event', relayAction);
  ipcMain.on('action-sync:scroll', relayScroll);
  createWindow();
  if (verify) {
    const timer = setTimeout(() => { console.error('Desktop verification timed out'); app.exit(1); }, 20000);
    try { await verifyDesktop(); clearTimeout(timer); app.quit(); }
    catch (err) { clearTimeout(timer); console.error(err); app.exit(1); }
  }
}).catch(err => { console.error(err); app.exit(1); });

import { app, BaseWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, session, View, WebContentsView } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, MenuItemConstructorOptions, WebContents } from 'electron';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { layout, paneGrid, partition, profiles, responsiveMetrics, safeNavigation, webURL } from '../shared/model.ts';
import type { Mode, Profile } from '../shared/model.ts';
import { consolePaneLabel } from '../shared/pane-label.ts';
import { visibleFrameBounds, frameRect } from '../shared/frames.ts';
import type { FrameRect } from '../shared/frames.ts';
import { isPageScheme, userAgentInput } from '../shared/frame-conditions.ts';
import type { PageScheme } from '../shared/frame-conditions.ts';
import { startDemo } from './demo.ts';
import { CaptureAllError, composeResponsiveCapture } from './capture-all.ts';
import { createFrameConsole } from './frame-console.ts';
import { moveResponsiveOrder } from './frame-order.ts';
import { verifyCaptureAll } from './verify-capture-all.ts';
import { verifyConsole } from './verify-console.ts';
import { verifyFrameConditions } from './verify-frame-conditions.ts';
import { verifySyncToggles } from './verify-sync-toggles.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { allDevicePresets, commonUserAgents, deviceChoices, deviceFoldGuide, deviceIdentity, deviceScreen, findDevice, initialDevices } from '../shared/devices.ts';
import type { BrowserIdentity, DeviceChoice } from '../shared/devices.ts';
import { defaultSettings, isSyncKind, parseCustomPreset, sanitizeDeviceChoices } from '../shared/settings.ts';
import type { AppSettings } from '../shared/settings.ts';
import { actionRecipients, actionPage, sameActionPage, parsePaneAction, paneActionSyncKind, followableActionURL, compareNavigation, followTarget, mutationKey, parsePaneScroll, recentlyReplayed, repeatsLeaderMutation, replayWindowMs } from '../shared/actions.ts';

const verify = process.argv.includes('--verify-desktop');
// Keep existing settings and browser profiles when the product name changes.
const dataPath = verify ? join(app.getPath('temp'), 'naranhi-qa-' + randomUUID()) : join(app.getPath('appData'), 'pane-workbench');
app.setPath('userData', dataPath);
app.setPath('sessionData', dataPath);
const shellURL = new URL('../renderer/shell.html', import.meta.url);
const preload = fileURLToPath(new URL('../preload/preload.cjs', import.meta.url));
const actionPreload = fileURLToPath(new URL('../preload/action-preload.cjs', import.meta.url));
const appIconPath = fileURLToPath(new URL('../assets/icon.png', import.meta.url));
function loadAppIcon() {
  const icon = nativeImage.createFromPath(appIconPath);
  return icon.isEmpty() ? undefined : icon;
}
const hardened = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };
type Conditions = { pageScheme: PageScheme; customUserAgent?: string };
type Emulation = { metrics: ReturnType<typeof responsiveMetrics>; pageScheme: PageScheme };
type Pane = {
  id: string; clip: View; view: WebContentsView; contents: WebContents; profile: Profile; error: string; ready: boolean;
  device?: DeviceChoice; conditions: Conditions; appliedMetrics?: string; appliedScheme?: PageScheme;
  pendingEmulation?: Emulation; emulating?: boolean; emulationTask?: Promise<void>;
  capturing?: boolean; appliedFoldGuide?: string; rendererNavigation?: boolean;
};
let win: BaseWindow, ui: WebContentsView;
let overlayOpen = false;
let consoleDockOpen = false;
let settings: AppSettings = defaultSettings();
let frameScene: { viewport: FrameRect; frames: Map<string, FrameRect>; dragging: boolean } | undefined;
let mode: Mode = 'responsive';
let active: Pane[] = [];
let url = '';
const frameConsole = createFrameConsole<WebContents>(entries => {
  if (ui && !ui.webContents.isDestroyed() && ui.webContents.getURL() === shellURL.href) {
    ui.webContents.send('pane:console', entries);
  }
});
// Responsive frames show one profile at several sizes. The leader is the frame
// the user last touched; the others replay its actions and follow its address.
type ActionSync = {
  id: string; origin: string; leader: string;
  // A leader commit waiting to be copied once the leader settles.
  follow?: { newDocument: boolean; timer: NodeJS.Timeout };
  leaderMutations: Map<string, number>; replayedAt: Map<string, number>;
  navigationReplayAt: Map<string, number>;
};
let actionSync: ActionSync | undefined;
let demo: Awaited<ReturnType<typeof startDemo>> | undefined;
type Selection = { id: string; profile: Profile; device?: DeviceChoice; conditions?: Conditions };
const selected: Record<Mode, Selection[]> = {
  sessions: [{ id: randomUUID(), profile: 'a' }, { id: randomUUID(), profile: 'b' }],
  responsive: initialDevices.map(device => ({ id: randomUUID(), profile: 'shared', device }))
};
const protectedProfiles = new Set<Profile>();
// Device identity per frame, keyed by webContents id so request hooks can match it.
const frameIdentities = new Map<number, BrowserIdentity>();
function withDeviceHints(details: Electron.OnBeforeSendHeadersListenerDetails) {
  const identity = details.webContentsId === undefined ? undefined : frameIdentities.get(details.webContentsId);
  if (!identity) return details.requestHeaders;
  const headers = Object.fromEntries(Object.entries(details.requestHeaders)
    .filter(([name]) => !/^sec-ch-ua-(mobile|platform)$/i.test(name) && !(identity.hints === null && /^sec-ch-ua/i.test(name))));
  if (identity.hints) {
    headers['sec-ch-ua-mobile'] = identity.hints.mobile ? '?1' : '?0';
    headers['sec-ch-ua-platform'] = `"${identity.hints.platform}"`;
  }
  return headers;
}

function getSession(profile: Profile) {
  const ses = session.fromPartition(partition(profile));
  if (!protectedProfiles.has(profile)) {
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    ses.on('will-download', event => event.preventDefault());
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: repeatedFollowerMutation(details) }));
    ses.webRequest.onBeforeSendHeaders((details, done) => done({ requestHeaders: withDeviceHints(details) }));
    protectedProfiles.add(profile);
  }
  return ses;
}
// A custom UA wins over the preset; it sends no client hints because their values are unknown.
function presetIdentity(p: Pane) {
  const preset = findDevice(p.device?.id, settings.customPresets);
  return preset && deviceIdentity(preset, process.versions.chrome);
}
function applyIdentity(p: Pane) {
  const { contents } = p;
  const custom = p.conditions.customUserAgent;
  const identity: BrowserIdentity | undefined = custom ? { userAgent: custom, hints: null } : presetIdentity(p);
  if (identity) frameIdentities.set(contents.id, identity);
  else frameIdentities.delete(contents.id);
  contents.setUserAgent(identity?.userAgent ?? contents.session.getUserAgent());
}
function openFrameTools(pane: Pane, point?: { x: number; y: number }) {
  const { contents } = pane;
  if (!active.includes(pane) || contents.isDestroyed() || contents.isCrashed()) return;
  for (const peer of active) {
    if (peer !== pane && !peer.contents.isDestroyed() && peer.contents.isDevToolsOpened()) peer.contents.closeDevTools();
  }
  contents.openDevTools({ mode: 'detach', activate: true });
  if (point) contents.inspectElement(point.x, point.y);
}
function make(selection: Selection): Pane {
  const { id, profile, device } = selection;
  const conditions = selection.conditions ??= { pageScheme: 'auto' };
  const clip = new View();
  const view = new WebContentsView({ webPreferences: { ...hardened, session: getSession(profile), preload: actionPreload } });
  clip.addChildView(view);
  const contents = view.webContents;
  const p: Pane = { id, clip, view, contents, profile, device, conditions, error: '', ready: false };
  // Set before the first load so server-side UA sniffing sees the device, not Electron.
  applyIdentity(p);
  const contentsId = contents.id;
  contents.once('destroyed', () => frameIdentities.delete(contentsId));
  contents.on('console-message', ({ level, message }) => {
    const index = active.indexOf(p);
    if (index < 0) return;
    const preset = findDevice(p.device?.id, settings.customPresets);
    const label = consolePaneLabel(mode, index, {
      profile: p.profile,
      preset: preset && { name: preset.name, foldable: Boolean(preset.open), posture: p.device?.posture },
    });
    frameConsole.record(contents, { paneId: p.id, label, level, message });
  });
  contents.once('destroyed', () => frameConsole.purge(contents));
  contents.on('context-menu', (_event, { x, y }) => {
    if (!active.includes(p) || overlayOpen || win.isDestroyed()) return;
    Menu.buildFromTemplate([{
      label: '요소 검사',
      click: () => {
        if (!overlayOpen) openFrameTools(p, { x, y });
      }
    }]).popup({ window: win });
  });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === ',' && (process.platform === 'darwin' ? input.meta : input.control) && !input.alt && !input.shift) {
      event.preventDefault();
      openOptionsInUI();
    }
  });
  view.webContents.on('will-navigate', (event) => {
    const scope = active.includes(p) ? actionSync : undefined;
    // With follow off, only suppress likely replay side effects, not a pane's
    // own navigation. Trusted local interaction retires its replay marker.
    const blocked = scope && (settings.syncActions.navigation
      ? scope.leader !== p.id
      : recentlyReplayed(scope.navigationReplayAt.get(p.id), Date.now()));
    if (!safeNavigation(event.url) || blocked) event.preventDefault();
    else p.rendererNavigation = Boolean(scope && settings.syncActions.navigation);
  });
  view.webContents.on('will-redirect', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      p.ready = false;
      p.appliedMetrics = undefined;
      p.appliedScheme = undefined;
      p.pendingEmulation = undefined;
      p.appliedFoldGuide = undefined;
    }
  });
  view.webContents.on('did-navigate-in-page', (_event, _address, isMainFrame) => {
    if (!isMainFrame || !active.includes(p) || !actionSync) return;
    const followed = p.rendererNavigation;
    p.rendererNavigation = false;
    configureActionSync(p);
    if (actionSync.leader === p.id && (followed || !recentlyReplayed(actionSync.navigationReplayAt.get(p.id), Date.now()))) {
      queueFollow(actionSync, false);
    }
    state();
  });
  view.webContents.on('did-navigate', () => {
    // Only the page itself can produce a document the followers could not
    // reach; a document the app opened in every frame is not reopened.
    const newDocument = Boolean(p.rendererNavigation);
    p.rendererNavigation = false;
    if (newDocument && actionSync?.leader === p.id) queueFollow(actionSync, true);
  });
  view.webContents.on('did-start-loading', () => { p.error = ''; state(); });
  view.webContents.on('dom-ready', () => {
    p.ready = true;
    if (active.includes(p)) {
      configureActionSync(p);
      syncFoldGuide(p, paneFoldScale(p), true);
      bounds();
      state();
    }
  });
  view.webContents.on('did-finish-load', () => {
    if (active.includes(p)) syncFoldGuide(p, paneFoldScale(p), true);
  });
  view.webContents.on('render-process-gone', () => {
    p.ready = false;
    p.appliedMetrics = undefined;
    p.appliedScheme = undefined;
    p.pendingEmulation = undefined;
    p.appliedFoldGuide = undefined;
    p.error = '화면 프로세스가 종료됐어요. 새로고침해 주세요.';
    if (!contents.isDestroyed() && contents.isDevToolsOpened()) contents.closeDevTools();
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
  return active.filter(p => p.ready && !p.contents.isDestroyed() && !p.contents.isCrashed());
}
function state() {
  if (!win || win.isDestroyed() || !ui?.webContents) return;
  const reference = settings.syncActions.navigation && actionSync ? active.find(p => p.id === actionSync?.leader) : undefined;
  ui.webContents.send('pane:state', {
    mode, url, settings,
    actionEnabled: Boolean(actionSync && Object.values(settings.syncActions).some(Boolean)),
    actionAddress: actionSync && reference && !reference.contents.isDestroyed() && followableActionURL(reference.contents.getURL(), actionSync.origin),
    chromium: process.versions.chrome,
    presets: allDevicePresets(settings.customPresets).map(p => ({ id: p.id, name: p.name, group: p.group, mobile: p.mobile, closed: p.closed, open: p.open, fold: p.fold })),
    items: active.map(p => {
      const preset = findDevice(p.device?.id, settings.customPresets);
      const screen = preset && p.device && deviceScreen(preset, p.device.posture, p.device.orientation);
      const foldGuide = settings.showFoldGuides && preset && p.device ? deviceFoldGuide(preset, p.device.posture, p.device.orientation) : undefined;
      const navigation = actionSync && reference && frameNavigation(actionSync, p, reference);
      return {
        id: p.id, profile: p.profile, navigation: p === reference ? 'reference' : navigation && compareNavigation(navigation),
        status: p.error || (p.contents.isDestroyed() ? '화면이 종료됐어요.' : p.contents.isLoading() ? '불러오는 중' : (url ? '준비됨' : '주소 대기')),
        ...p.conditions,
        userAgent: p.contents.isDestroyed() ? '' : p.contents.getUserAgent(),
        defaultUserAgent: presetIdentity(p)?.userAgent ?? (p.contents.isDestroyed() ? '' : p.contents.session.getUserAgent()),
        preset: preset && screen && {
          name: preset.name, mobile: preset.mobile, foldable: !!preset.open, posture: p.device?.posture,
          screen, foldGuide
        }
      };
    })
  });
}
function syncWindowBackground() {
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0b0d12' : '#f3f5f9');
}
function bounds() {
  if (win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height });
  const workHeight = height - (consoleDockOpen ? paneGrid.consoleDockHeight : paneGrid.consoleBarHeight);
  if (overlayOpen) {
    active.forEach(p => {
      if (p.capturing) return;
      p.clip.setVisible(false); p.view.setVisible(false);
      if (mode === 'responsive') requestEmulation(p, null);
    });
    return;
  }
  if (mode === 'sessions') {
    layout(width, workHeight, active.length).forEach((rect, i) => {
      active[i].clip.setBounds(rect);
      active[i].view.setBounds({ x: 0, y: 0, width: rect.width, height: rect.height });
      active[i].clip.setVisible(Boolean(url) && !active[i].contents.isDestroyed());
      active[i].view.setVisible(Boolean(url) && !active[i].contents.isDestroyed());
    });
    return;
  }
  const scene = frameScene;
  if (!scene || scene.dragging) {
    active.forEach(p => {
      if (p.capturing) return;
      p.clip.setVisible(false); p.view.setVisible(false);
      requestEmulation(p, null);
    });
    return;
  }
  const origin = scene.viewport;
  // Keep native contents out of the app toolbar and scrollbar.
  const x = Math.max(0, origin.x), y = Math.max(paneGrid.top, origin.y);
  const area = { x, y, width: Math.max(0, Math.min(origin.width, width - x)), height: Math.max(0, Math.min(origin.height, workHeight - y)) };
  for (const p of active) {
    if (p.capturing) continue;
    const rect = scene.frames.get(p.id);
    if (!rect) {
      p.clip.setVisible(false); p.view.setVisible(false);
      requestEmulation(p, null);
      continue;
    }
    const visible = visibleFrameBounds(rect, area);
    const show = Boolean(visible) && Boolean(url) && !p.contents.isDestroyed();
    p.clip.setVisible(show);
    p.view.setVisible(show);
    if (visible) {
      p.clip.setBounds({ x: x + visible.x, y: y + visible.y, width: visible.width, height: visible.height });
      p.view.setBounds({ x: visible.offsetX, y: visible.offsetY, width: rect.width, height: rect.height });
    }
    const metrics = frameMetrics(p, rect);
    syncFoldGuide(p, metrics?.params.scale ?? 1);
    requestEmulation(p, metrics);
  }
}
function frameMetrics(p: Pane, rect: FrameRect | undefined) {
  const preset = findDevice(p.device?.id, settings.customPresets);
  if (!rect || !preset || !p.device) return null;
  const screen = deviceScreen(preset, p.device.posture, p.device.orientation);
  return responsiveMetrics(p.ready, rect, screen, preset.mobile);
}
function paneFoldScale(p: Pane): number {
  return frameMetrics(p, frameScene?.frames.get(p.id))?.params.scale ?? 1;
}
function syncFoldGuide(p: Pane, scale = 1, force = false) {
  const contents = p.view.webContents;
  if (p.capturing || contents.isDestroyed() || contents.isCrashed() || !p.ready) return;
  const preset = findDevice(p.device?.id, settings.customPresets);
  const guide = mode === 'responsive' && settings.showFoldGuides && preset && p.device
    ? deviceFoldGuide(preset, p.device.posture, p.device.orientation)
    : undefined;
  const safeScale = Number.isFinite(scale) && scale > 0 ? Math.min(1, Math.max(0.2, scale)) : 1;
  const payload = guide
    ? { axis: guide.axis, positions: [...guide.positions], hingeWidth: guide.hingeWidth ?? 0, scale: Number(safeScale.toFixed(3)) }
    : null;
  const key = JSON.stringify(payload);
  if (!force && p.appliedFoldGuide === key) return;
  p.appliedFoldGuide = key;
  contents.send('fold-guide:set', payload);
}
function requestEmulation(p: Pane, metrics: Emulation['metrics']) {
  // Do not send emulation commands before a render widget exists.
  if (!p.ready || p.contents.isDestroyed() || p.contents.isCrashed()) return;
  p.pendingEmulation = { metrics, pageScheme: p.conditions.pageScheme };
  if (!p.emulating && !p.capturing) p.emulationTask = emulate(p);
}
// Electron's enableDeviceEmulation lays a mobile page out at a desktop width
// (360 came out as 1440); the DevTools protocol override yields the preset.
async function emulate(p: Pane) {
  const { contents } = p;
  p.emulating = true;
  try {
    // Finish each batch before consuming the latest layout and scheme together.
    while (p.pendingEmulation && p.ready && !contents.isDestroyed() && !contents.isCrashed()) {
      const { metrics, pageScheme } = p.pendingEmulation;
      p.pendingEmulation = undefined;
      const debug = contents.debugger;
      if (!debug.isAttached()) {
        p.appliedMetrics = undefined;
        p.appliedScheme = undefined;
        if (!metrics && pageScheme === 'auto') continue;
      }
      const updateMetrics = metrics && p.appliedMetrics !== metrics.key;
      const updateScheme = p.appliedScheme !== pageScheme;
      if (!updateMetrics && !updateScheme) continue;
      try {
        if (!debug.isAttached()) debug.attach('1.3');
        const commands = [];
        if (updateMetrics) {
          p.appliedMetrics = metrics.key;
          commands.push(debug.sendCommand('Emulation.setDeviceMetricsOverride', metrics.params));
          commands.push(debug.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: metrics.params.mobile }));
        }
        if (updateScheme) {
          p.appliedScheme = pageScheme;
          commands.push(debug.sendCommand('Emulation.setEmulatedMedia', {
            features: pageScheme === 'auto' ? [] : [{ name: 'prefers-color-scheme', value: pageScheme }],
          }));
        }
        const results = await Promise.allSettled(commands);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
      } catch (error) {
        // Retry on the next layout instead of caching an override that did not take effect.
        if (updateMetrics) p.appliedMetrics = undefined;
        if (updateScheme) p.appliedScheme = undefined;
        if (!contents.isDestroyed()) console.error('Device emulation failed', error);
      }
    }
  } finally {
    p.emulating = false;
  }
}
function mount(p: Pane) {
  if (mode === 'responsive') {
    p.clip.setVisible(false);
    p.view.setVisible(false);
  }
  win.contentView.addChildView(p.clip);
}
function closePane(p: Pane) {
  frameConsole.purge(p.contents);
  win.contentView.removeChildView(p.clip);
  p.clip.removeChildView(p.view);
  if (!p.contents.isDestroyed()) p.contents.close();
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
  p.rendererNavigation = false;
  try { await p.view.webContents.loadURL(target); } catch { /* did-fail-load reports main frame errors */ }
}
function configureActionSync(p: Pane) {
  const contents = p.view.webContents;
  if (contents.isDestroyed() || contents.isCrashed() || !p.ready) return;
  const scope = actionSync;
  contents.send('action-sync:config', scope && actionPage(contents.getURL())?.origin === scope.origin
    ? { id: scope.id, origin: scope.origin, actions: settings.syncActions } : null);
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
  const contents = pane.contents;
  const leader = reference.contents;
  if (contents.isDestroyed() || contents.isCrashed() || leader.isDestroyed() || leader.isCrashed()) return;
  return { origin: scope.origin, current: contents.getURL(), reference: leader.getURL(),
    loading: contents.isLoadingMainFrame() || leader.isLoadingMainFrame() };
}
function startActionFrom(scope: ActionSync, pane: Pane) {
  if (scope.leader === pane.id || actionPage(pane.view.webContents.getURL())?.origin !== scope.origin) return;
  scope.leader = pane.id;
  scope.leaderMutations.clear();
  cancelFollow(scope);
  state();
}
function cancelFollow(scope: ActionSync) {
  clearTimeout(scope.follow?.timer);
  scope.follow = undefined;
}
function relayIntent(e: IpcMainEvent, id: unknown, page: unknown) {
  const sender = scopedSender(e, id, page);
  if (!sender) return;
  sender.scope.replayedAt.delete(sender.pane.id);
  sender.scope.navigationReplayAt.delete(sender.pane.id);
  if (settings.syncActions.scroll || settings.syncActions.navigation) startActionFrom(sender.scope, sender.pane);
}
function relayAction(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
  const sender = scopedSender(e, id, page);
  const event = parsePaneAction(raw);
  if (!sender || !event || !settings.syncActions[paneActionSyncKind(event)]) return;
  const { scope, pane, page: sourcePage } = sender;
  startActionFrom(scope, pane);
  const peers = readyWebPanes().filter(p => p !== pane && sameActionPage(sourcePage, p.view.webContents.getURL()))
    .map(p => ({ pane: p, partition: partition(p.profile) }));
  const { recipients } = actionRecipients(event, partition(pane.profile), peers);
  const now = Date.now();
  for (const { pane: recipient } of recipients) {
    if (event.kind !== 'input') scope.replayedAt.set(recipient.id, now);
    scope.navigationReplayAt.set(recipient.id, now);
    recipient.view.webContents.send('action-sync:apply', scope.id, sourcePage, event);
  }
}
function relayScroll(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
  const sender = scopedSender(e, id, page);
  const scroll = parsePaneScroll(raw);
  // Followers scroll as a result of this relay; only the leader's position counts.
  if (!settings.syncActions.scroll || !sender || !scroll || sender.scope.leader !== sender.pane.id) return;
  const now = Date.now();
  for (const p of readyWebPanes()) {
    if (p !== sender.pane && sameActionPage(sender.page, p.view.webContents.getURL())) {
      sender.scope.navigationReplayAt.set(p.id, now);
      p.view.webContents.send('action-sync:apply-scroll', sender.scope.id, sender.page, scroll);
    }
  }
}
function queueFollow(scope: ActionSync, newDocument: boolean) {
  if (!settings.syncActions.navigation) return;
  clearTimeout(scope.follow?.timer);
  // A replayed in-page route usually lands in the followers on its own; give it
  // a moment before reopening only the frames that did not get there.
  scope.follow = { newDocument: newDocument || Boolean(scope.follow?.newDocument), timer: setTimeout(() => followLeader(scope), 250) };
}
function followLeader(scope: ActionSync) {
  const leader = active.find(p => p.id === scope.leader);
  const reference = leader?.view.webContents;
  // A leader still loading reports did-stop-loading, which queues this again.
  if (!settings.syncActions.navigation || actionSync !== scope || !scope.follow ||
      !leader || !reference || reference.isDestroyed() || reference.isLoadingMainFrame()) return;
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
    actionSync = origin ? { id: randomUUID(), origin, leader: active[0]?.id ?? '', leaderMutations: new Map(), replayedAt: new Map(), navigationReplayAt: new Map() } : undefined;
  }
  if (actionSync && !settings.syncActions.navigation) {
    cancelFollow(actionSync);
    for (const pane of active) pane.rendererNavigation = false;
  }
  active.forEach(configureActionSync);
}
let settingsWrites = Promise.resolve();
function persistSettings() {
  const snapshot = settings;
  settingsWrites = settingsWrites.then(() => saveSettings(app.getPath('userData'), snapshot))
    .catch(err => console.error('Failed to save settings', err));
  return settingsWrites;
}
function openOptionsInUI() {
  if (ui && !ui.webContents.isDestroyed()) ui.webContents.send('pane:open-options');
}
let captureAllInProgress = false;
async function captureAll() {
  if (mode !== 'responsive' || !url || !active.length) throw new CaptureAllError('반응형 보기에서 페이지를 먼저 열어 주세요.');
  if (captureAllInProgress) throw new CaptureAllError('이미 전체 화면을 캡처하고 있어요.');
  const owner = win;
  const frames = active.map((pane, index) => {
    const device = pane.device;
    const preset = findDevice(device?.id, settings.customPresets);
    if (!device || !preset) throw new CaptureAllError('프레임의 기기 설정을 찾을 수 없어요.');
    const screen = deviceScreen(preset, device.posture, device.orientation);
    const metrics = responsiveMetrics(true, screen, screen, preset.mobile);
    if (!metrics) throw new CaptureAllError('캡처할 화면 크기를 확인할 수 없어요.');
    const label = consolePaneLabel('responsive', index, {
      profile: pane.profile, preset: { name: preset.name, foldable: Boolean(preset.open), posture: device.posture },
    });
    return { pane, device, screen, metrics, label };
  });
  captureAllInProgress = true;
  try {
    const captures = [];
    for (const { pane, device, screen, metrics, label } of frames) {
      const { contents } = pane;
      const available = () => mode === 'responsive' && active.includes(pane) && pane.device === device
        && pane.ready && !pane.error && !contents.isDestroyed() && !contents.isCrashed() && !contents.isLoadingMainFrame();
      if (!available()) throw new CaptureAllError(`${label}: 캡처하려면 화면이 준비되어 있어야 해요.`);
      const frame = contents.mainFrame;
      const debug = contents.debugger;
      let resized = false;
      pane.capturing = true;
      try {
        await pane.emulationTask;
        if (!available()) throw new CaptureAllError('캡처하는 동안 프레임이 변경됐어요. 다시 시도해 주세요.');
        if (!debug.isAttached()) debug.attach('1.3');
        // The preview surface can be clipped, scaled down or still 0×0 for a
        // never-shown frame. CDP paints the live page without revealing it.
        resized = true;
        await debug.sendCommand('Emulation.setDeviceMetricsOverride', { ...metrics.params, dontSetVisibleSize: false });
        const { data } = await debug.sendCommand('Page.captureScreenshot', {
          format: 'png', fromSurface: true, captureBeyondViewport: false,
        });
        if (!available() || contents.mainFrame !== frame) {
          throw new CaptureAllError('캡처하는 동안 프레임이 변경됐어요. 다시 시도해 주세요.');
        }
        const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
        const size = image.getSize();
        if (image.isEmpty() || Math.abs(size.width - screen.width * screen.dpr) > 1
            || Math.abs(size.height - screen.height * screen.dpr) > 1) {
          throw new CaptureAllError(`${label}: 전체 뷰포트를 캡처할 수 없어요.`);
        }
        captures.push({ label, width: screen.width, height: screen.height,
          image: image.resize({ width: screen.width, height: screen.height, quality: 'best' }) });
      } finally {
        try {
          if (resized && !contents.isDestroyed() && !contents.isCrashed() && debug.isAttached()) {
            // Clearing also releases the temporary native surface size.
            pane.appliedMetrics = undefined;
            await debug.sendCommand('Emulation.clearDeviceMetricsOverride');
          }
        } finally {
          pane.capturing = false;
          if (active.includes(pane) && mode === 'responsive' && !owner.isDestroyed()) {
            bounds();
            // Overlay and drag paths hide the view without applying preview
            // metrics; restore those too when capture ran on a hidden canvas.
            if (overlayOpen || frameScene?.dragging) {
              requestEmulation(pane, frameMetrics(pane, frameScene?.frames.get(pane.id)));
            }
            await pane.emulationTask;
          }
        }
      }
    }
    const png = await composeResponsiveCapture(captures);
    if (owner.isDestroyed()) return;
    const result = await dialog.showSaveDialog(owner, {
      defaultPath: '나란히-전체-화면.png', filters: [{ name: 'PNG', extensions: ['png'] }],
    });
    if (!result.canceled && result.filePath) await writeFile(result.filePath, png);
  } finally {
    captureAllInProgress = false;
  }
}
function setupMenu() {
  const settingsItem: MenuItemConstructorOptions = {
    label: '설정…',
    accelerator: 'CommandOrControl+,',
    click: () => openOptionsInUI(),
  };
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' as const },
            { type: 'separator' as const },
            settingsItem,
            { type: 'separator' as const },
            { role: 'services' as const },
            { type: 'separator' as const },
            { role: 'hide' as const },
            { role: 'hideOthers' as const },
            { role: 'unhide' as const },
            { type: 'separator' as const },
            { role: 'quit' as const },
          ],
        }]
      : [{
          label: '파일',
          submenu: [settingsItem, { type: 'separator' as const }, { role: 'quit' as const }],
        }]),
    { role: 'editMenu' as const },
    {
      role: 'viewMenu',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' as const },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function command(e: IpcMainInvokeEvent, action: string, payload: unknown, data: unknown) {
  if (e.sender !== ui.webContents || e.senderFrame !== ui.webContents.mainFrame || e.senderFrame?.url !== shellURL.href) {
    throw new Error('Untrusted request');
  }
  if (action === 'console-snapshot') return frameConsole.snapshot();
  if (action === 'capture-all') return captureAll();
  if (action === 'console-clear') return frameConsole.clear();
  if (action === 'console-inspect') {
    if (typeof payload !== 'number' || !Number.isSafeInteger(payload)) return;
    const contents = frameConsole.sourceFor(payload);
    const pane = active.find(p => p.contents === contents);
    if (pane) openFrameTools(pane);
    return;
  }
  if (action === 'theme') {
    if (payload !== 'system' && payload !== 'light' && payload !== 'dark') return;
    settings = { ...settings, theme: payload };
    nativeTheme.themeSource = payload;
    syncWindowBackground();
    persistSettings();
    state();
    return;
  }
  if (action === 'sync-toggle') {
    if (!isSyncKind(payload) || typeof data !== 'boolean' || settings.syncActions[payload] === data) return;
    settings = { ...settings, syncActions: { ...settings.syncActions, [payload]: data } };
    syncResponsive();
    state();
    return persistSettings();
  }
  if (action === 'settings-update') {
    if (!payload || typeof payload !== 'object') return;
    const patch = payload as Record<string, unknown>;
    const next: AppSettings = { ...settings };
    if (patch.theme === 'system' || patch.theme === 'light' || patch.theme === 'dark') {
      next.theme = patch.theme;
      nativeTheme.themeSource = patch.theme;
      syncWindowBackground();
    }
    if (typeof patch.showGrid === 'boolean') next.showGrid = patch.showGrid;
    if (typeof patch.showFoldGuides === 'boolean') next.showFoldGuides = patch.showFoldGuides;
    if (patch.scalePreset === 'compact' || patch.scalePreset === 'standard' || patch.scalePreset === 'large') {
      next.scalePreset = patch.scalePreset;
    }
    if (patch.gridCompaction === 'vertical' || patch.gridCompaction === 'free') {
      next.gridCompaction = patch.gridCompaction;
    }
    if (patch.defaultMode === 'responsive' || patch.defaultMode === 'sessions') next.defaultMode = patch.defaultMode;
    if (typeof patch.defaultUrl === 'string') {
      const trimmed = patch.defaultUrl.trim();
      next.defaultUrl = trimmed ? webURL(trimmed) : '';
    }
    settings = next;
    syncResponsive();
    bounds();
    active.forEach(p => syncFoldGuide(p, paneFoldScale(p), true));
    persistSettings();
    state();
    return;
  }
  if (action === 'preset-add') {
    const created = parseCustomPreset(payload, settings.customPresets);
    settings = { ...settings, customPresets: [...settings.customPresets, created] };
    persistSettings();
    state();
    return created.id;
  }
  if (action === 'preset-delete') {
    if (typeof payload !== 'string') return;
    const customPresets = settings.customPresets.filter(p => p.id !== payload);
    if (customPresets.length === settings.customPresets.length) return;
    const remainingDevices = settings.defaultDevices.filter(d => d.id !== payload);
    settings = {
      ...settings,
      customPresets,
      defaultDevices: remainingDevices.length ? remainingDevices : initialDevices.map(d => ({ ...d })),
    };
    persistSettings();
    state();
    return;
  }
  if (action === 'defaults-update') {
    if (!Array.isArray(payload) || !payload.length) throw new Error('기본 프레임은 최소 1개 이상 있어야 해요.');
    settings = { ...settings, defaultDevices: sanitizeDeviceChoices(payload, settings.customPresets) };
    persistSettings();
    state();
    return;
  }
  if (action === 'defaults-save-current') {
    const current = selected.responsive.map(s => s.device).filter((d): d is DeviceChoice => Boolean(d));
    if (current.length) {
      settings = { ...settings, defaultDevices: sanitizeDeviceChoices(current, settings.customPresets) };
      persistSettings();
      state();
    }
    return;
  }
  if (action === 'defaults-apply') {
    actionSync = undefined;
    mode = 'responsive';
    selected.responsive = settings.defaultDevices.map(device => ({ id: randomUUID(), profile: 'shared', device: { ...device } }));
    rebuild();
    return;
  }
  if (action === 'settings-reset') {
    settings = defaultSettings();
    nativeTheme.themeSource = settings.theme;
    syncWindowBackground();
    syncResponsive();
    bounds();
    active.forEach(p => syncFoldGuide(p, 1, true));
    persistSettings();
    state();
    return;
  }
  if (action === 'overlay') {
    overlayOpen = payload === true;
    bounds();
    return;
  }
  if (action === 'console-dock' && typeof payload === 'boolean') {
    consoleDockOpen = payload;
    bounds();
    return;
  }
  if (action === 'frame-scene') {
    if (mode !== 'responsive' || !payload || typeof payload !== 'object') return;
    const value = payload as { viewport?: unknown; frames?: unknown; dragging?: unknown };
    const viewport = frameRect(value.viewport);
    if (!viewport || !Array.isArray(value.frames) || value.frames.length > active.length) return;
    const activeIds = new Set(active.map(p => p.id));
    const frames = new Map<string, FrameRect>();
    for (const entry of value.frames) {
      if (!entry || !activeIds.has(entry.id)) continue;
      const rect = frameRect(entry.rect);
      if (rect) frames.set(entry.id, rect);
    }
    frameScene = { viewport, frames, dragging: value.dragging === true };
    bounds();
    return;
  }
  if (action === 'frame-scheme') {
    if (mode !== 'responsive' || typeof payload !== 'string' || !isPageScheme(data)) return;
    const pane = active.find(p => p.id === payload && p.device);
    if (!pane) return;
    pane.conditions.pageScheme = data;
    bounds();
  } else if (action === 'frame-user-agent') {
    const pane = active.find(p => p.id === payload);
    const userAgent = userAgentInput(data);
    if (!pane || userAgent === undefined || pane.contents.isDestroyed()) return;
    if (userAgent) pane.conditions.customUserAgent = userAgent;
    else delete pane.conditions.customUserAgent;
    applyIdentity(pane);
    if (pane.contents.getURL()) pane.contents.reload();
  } else if (action === 'frame-move' && mode === 'responsive') {
    const order = moveResponsiveOrder(active, selected.responsive, payload, data);
    if (order) {
      active = order.active;
      selected.responsive = order.selected;
    }
  } else if (action === 'open') {
    url = webURL(payload);
    if (actionSync) cancelFollow(actionSync);
    syncResponsive();
    active.forEach(p => void load(p, url));
  } else if (action === 'layout') {
    if (payload !== 'sessions' && payload !== 'responsive') return;
    if (mode !== payload) { actionSync = undefined; mode = payload; rebuild(); }
  } else if (action === 'device-add' && mode === 'responsive') {
    const choices = deviceChoices(payload, data === true, settings.customPresets);
    if (!choices.length) throw new Error('선택한 기기와 접힘·펼침 지원 여부를 확인해 주세요.');
    for (const device of choices) {
      const choice: Selection = { id: randomUUID(), profile: 'shared', device };
      const pane = make(choice);
      selected.responsive.push(choice);
      active.push(pane);
      mount(pane);
      const currentLeaderURL = settings.syncActions.navigation && actionSync
        ? active.find(p => p.id === actionSync?.leader)?.view.webContents.getURL() : undefined;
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
      actionSync?.replayedAt.delete(p.id);
      actionSync?.navigationReplayAt.delete(p.id);
      if (actionSync?.leader === p.id) {
        cancelFollow(actionSync);
        actionSync.leaderMutations.clear();
        actionSync.leader = active[0].id;
      }
      bounds();
    }
    if (action === 'posture' && mode === 'responsive' && p.device && findDevice(p.device.id, settings.customPresets)?.open) {
      p.device = { ...p.device, posture: p.device.posture === 'closed' ? 'open' : 'closed' };
      selected.responsive[payload].device = p.device;
      bounds();
      syncFoldGuide(p, paneFoldScale(p), true);
    }
    if (action === 'rotate' && mode === 'responsive' && p.device) {
      const preset = findDevice(p.device.id, settings.customPresets);
      if (preset?.mobile) {
        const screen = deviceScreen(preset, p.device.posture, p.device.orientation);
        p.device = { ...p.device, orientation: screen.width > screen.height ? 'portrait' : 'landscape' };
        selected.responsive[payload].device = p.device;
        bounds();
        syncFoldGuide(p, paneFoldScale(p), true);
      }
    }
    if (action === 'back') {
      const history = p.view.webContents.navigationHistory;
      if (history.canGoBack()) {
        if (actionSync) {
          actionSync.replayedAt.delete(p.id);
          actionSync.navigationReplayAt.delete(p.id);
          if (settings.syncActions.navigation) startActionFrom(actionSync, p);
          p.rendererNavigation = settings.syncActions.navigation;
        }
        history.goBack();
      }
    }
    if (action === 'inspect') {
      openFrameTools(p);
      return;
    }
    // Responsive frames are one profile shown at several sizes.
    if (action === 'profile' && mode === 'sessions' && profiles.includes(data as Profile) && data !== p.profile) {
      const selection = { id: p.id, profile: data as Profile, device: p.device, conditions: p.conditions };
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
        const result = await dialog.showSaveDialog(win, { defaultPath: '나란히-화면-' + (payload + 1) + '.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
        if (!result.canceled && result.filePath) await writeFile(result.filePath, bitmap.toPNG());
      })();
    }
  }
  state();
}
function createWindow() {
  nativeTheme.themeSource = settings.theme;
  const appIcon = loadAppIcon();
  win = new BaseWindow({
    width: 1360, height: 850, minWidth: 850, minHeight: 550, title: '나란히',
    ...(appIcon ? { icon: appIcon } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0d12' : '#f3f5f9',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : {})
  });
  nativeTheme.on('updated', syncWindowBackground);
  ui = new WebContentsView({ webPreferences: { ...hardened, preload } });
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.webContents.on('will-navigate', e => e.preventDefault());
  win.contentView.addChildView(ui);
  ui.webContents.on('did-finish-load', state);
  void ui.webContents.loadURL(shellURL.href);
  win.on('resize', bounds);
  win.on('closed', () => {
    nativeTheme.off('updated', syncWindowBackground);
    const closing = active;
    active = [];
    frameConsole.clear();
    closing.forEach(p => { if (!p.contents.isDestroyed()) p.contents.close(); });
    ui.webContents?.close();
    app.quit();
  });
  rebuild();
  if (!verify) win.maximize();
}

async function verifyDesktop() {
  if (!demo) throw new Error('Demo missing');
  if (ui.webContents.isLoading()) await new Promise<void>(resolve => ui.webContents.once('did-finish-load', () => resolve()));
  // The shell document can finish before React has committed its first toolbar.
  await ui.webContents.executeJavaScript(`new Promise(resolve => {
    const ready = () => document.querySelector('#console-toggle') && document.querySelector('[data-mode="responsive"]');
    if (ready()) return resolve(true);
    const observer = new MutationObserver(() => {
      if (ready()) { observer.disconnect(); resolve(true); }
    });
    observer.observe(document.body, {childList:true, subtree:true});
  })`);
  assert.equal(await ui.webContents.executeJavaScript(`document.querySelector('#console-toggle').getAttribute('aria-expanded')`), 'false');
  assert.equal(consoleDockOpen, false);
  const choose = async (tab: Mode) => {
    await ui.webContents.executeJavaScript(
      'document.querySelector("[data-mode=' + tab + ']").click()'
    );
    for (let i = 0; i < 100 && mode !== tab; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(mode, tab, 'Toolbar mode switch must reach the main process');
  };
  const waitUntil = async (check: () => boolean | Promise<boolean>, label: string) => {
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail(label);
  };
  const click = (selector: string) => ui.webContents.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const startupDevices = [
    { id: 'galaxy-s25', width: 360, height: 780, dpr: 3 },
    { id: 'iphone-17', width: 402, height: 874, dpr: 3 },
    { id: 'ipad-11', width: 834, height: 1210, dpr: 2 },
    { id: 'macbook-air-m1', width: 1440, height: 900, dpr: 2 },
  ];
  await choose('responsive');
  assert.deepEqual(active.map(p => p.device?.id), startupDevices.map(d => d.id), 'Startup must open the four default devices in order');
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
  await waitUntil(() => active.every(p => p.appliedMetrics && !p.emulating && p.contents.getURL() === url && !p.contents.isLoadingMainFrame()),
    'All startup devices must load the demo and apply their metrics');
  const startupMetrics = await Promise.all(active.map(async p => ({
    id: p.device?.id,
    ...await p.contents.executeJavaScript('({width: innerWidth, height: innerHeight, dpr: devicePixelRatio})'),
  })));
  assert.deepEqual(startupMetrics, startupDevices, 'Loaded startup pages must match their preset CSS viewports and DPRs');
  const startupAgents = await Promise.all(active.map(p => p.contents.executeJavaScript('navigator.userAgent')));
  assert.deepEqual(startupAgents, active.map(p => deviceIdentity(findDevice(p.device!.id, settings.customPresets)!, process.versions.chrome).userAgent),
    'Each startup page must present its device user agent');

  // Keep the three-frame layout and sync fixtures after checking the four startup pages.
  const iphone = active.find(p => p.device?.id === 'iphone-17');
  assert.ok(iphone);
  const iphoneCard = `#panes article[data-pane="${iphone.id}"]`;
  const hasIphoneCard = () => ui.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(iphoneCard)}))`);
  await waitUntil(hasIphoneCard, 'Shell must show the default iPhone card');
  await click(`${iphoneCard} [data-action="device-remove"]`);
  await waitUntil(async () => !active.includes(iphone) && !(await hasIphoneCard()), 'Removing the iPhone must release its page and card');
  assert.deepEqual(active.map(p => p.device?.id), ['galaxy-s25', 'ipad-11', 'macbook-air-m1']);
  await verifyFrameConditions(ui.webContents, active.map(p => p.contents));
  await verifySyncToggles(ui.webContents, active[0].contents, active[1].contents);
  await Promise.all(active.map(p => load(p, url)));
  for (const size of [1320, 990]) {
    // Leave enough height above the persistent console bar for the tablet's
    // scale to start above its 360px minimum in the subsequent resize test.
    win.setSize(size, 850); bounds();
    const measured = await Promise.all(active.map(p => p.view.webContents.executeJavaScript('({width: innerWidth, compact: matchMedia("(max-width: 767px)").matches})')));
    assert.deepEqual(measured.map(p => p.width), [360, 834, 1440]);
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
  const select = (preset: string) => ui.webContents.executeJavaScript(
    '(() => {document.querySelector("#preset").click(); document.getElementById("preset-option-" + ' + JSON.stringify(preset) + ').click();})()'
  );
  await waitUntil(() => !!frameScene?.frames.get(active[1].id), 'Responsive frame geometry must reach the main process');
  const beforeResize = frameScene!.frames.get(active[1].id)!;
  const otherBefore = frameScene!.frames.get(active[0].id)!;
  await ui.webContents.executeJavaScript(
    'document.querySelector("#panes article:nth-child(2) .frame-grip").dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowLeft", bubbles:true}))'
  );
  await waitUntil(() => (frameScene?.frames.get(active[1].id)?.width ?? Infinity) < beforeResize.width,
    'A resize control must change the selected frame size');
  const resized = frameScene!.frames.get(active[1].id)!;
  const otherAfter = frameScene!.frames.get(active[0].id)!;
  assert.ok(Math.abs(resized.height - resized.width * 1210 / 834) < 3, 'Tablet frame must retain the preset ratio');
  assert.ok(resized.width >= 360, 'Resized frame must respect the 360px minimum width');
  assert.deepEqual([otherAfter.width, otherAfter.height], [otherBefore.width, otherBefore.height]);
  assert.equal(await active[1].view.webContents.executeJavaScript('innerWidth'), 834, 'Scaling must not change the page breakpoint');
  await click('#panes article:nth-child(2) [data-scale-action="fit"]');
  await waitUntil(() => (frameScene?.frames.get(active[1].id)?.height ?? 0) > resized.height,
    'Per-frame fit button must expand the frame to fit viewport height');
  win.setSize(1360, 750); bounds();
  await click('#scale-fit-all');
  await waitUntil(() => (frameScene?.viewport.width ?? 0) >= 1300, 'Window resize must expand viewport');
  assert.equal(
    await ui.webContents.executeJavaScript('document.querySelector("#scale-fit-all")?.getAttribute("aria-pressed")'),
    'true',
    'Fit-all button must become active'
  );
  let fitAllOverflow = true;
  for (let i = 0; i < 60; i++) {
    fitAllOverflow = await ui.webContents.executeJavaScript(
      '(() => { const c = document.querySelector("#canvas"); return c.scrollWidth > c.clientWidth + 1; })()'
    );
    if (!fitAllOverflow) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(fitAllOverflow, false, 'Fit-all mode must fit three frames inside canvas without horizontal overflow');
  await click('#scale-reset-all');
  assert.equal(
    await ui.webContents.executeJavaScript('document.querySelector("#scale-fit-all")?.getAttribute("aria-pressed")'),
    'false',
    'Reset-all must restore manual sizing mode'
  );
  win.setSize(990, 750); bounds();
  await select('z-fold8');
  await click('#add-pair');
  await waitUntil(() => active.length === 5, 'Fold pair must add two independent panes');
  for (const [id, count] of [['pixel-9', 6], ['ipad-11', 7], ['macbook-air-m1', 8]] as const) {
    await select(id);
    await click('#add-device');
    await waitUntil(() => active.length === count, 'Preset must add one pane');
  }
  await select('surface-duo');
  await click('#add-pair');
  await waitUntil(() => active.length === 10 && active.every(p => p.appliedMetrics), 'A fold pair beyond eight must initialize both live pages');
  const selectedWidths = await Promise.all(active.map(p => p.view.webContents.executeJavaScript('innerWidth')));
  assert.deepEqual(selectedWidths, active.map(p => deviceScreen(findDevice(p.device!.id, settings.customPresets)!, p.device!.posture).width));
  const foldPane = active[3];
  const key = foldPane.appliedMetrics;
  await click('#panes article:nth-child(4) [data-action="posture"]');
  await waitUntil(() => foldPane.appliedMetrics !== key, 'Fold toggle must resize without creating a new page');
  assert.equal(active[3], foldPane);
  assert.equal(await foldPane.view.webContents.executeJavaScript('innerWidth'), deviceScreen(findDevice('z-fold8', settings.customPresets)!, 'open').width);
  let foldGuideInfo: { axis?: string; count?: string } | null = null;
  for (let i = 0; i < 60; i++) {
    foldGuideInfo = await foldPane.view.webContents.executeJavaScript(
      '(() => { const el = document.querySelector("[data-pane-workbench-fold-guide]"); return el ? { axis: el.dataset.foldAxis, count: el.dataset.foldCount } : null; })()'
    ).catch(() => null);
    if (foldGuideInfo?.axis === 'vertical' && foldGuideInfo?.count === '1') break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.deepEqual(foldGuideInfo, { axis: 'vertical', count: '1' }, 'Unfolded device must show live vertical fold guide line');
  // The live page and the React card receive the posture change independently.
  // A guide in the page does not mean the shell has committed its overlay yet.
  const guideSelector = `#panes article[data-pane="${foldPane.id}"] .frame-preview .fold-guide-overlay[data-fold-axis="vertical"]`;
  const cardHasGuide = () => ui.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(guideSelector)}))`);
  let guideRendered = await cardHasGuide();
  for (let i = 0; i < 60 && !guideRendered; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    guideRendered = await cardHasGuide();
  }
  assert.equal(guideRendered, true, 'Unfolded card preview must render fold guide overlay');
  assert.equal(
    await active[0].view.webContents.executeJavaScript('document.querySelector("[data-pane-workbench-fold-guide]")'),
    null,
    'Non-foldable pane must not display fold guide overlay'
  );
  assert.equal(await ui.webContents.executeJavaScript('document.querySelector("#add-device").disabled'), false);
  const leaderBeforeJump = actionSync?.leader;
  const lastFrame = active[9];
  await lastFrame.contents.executeJavaScript('window.jumpDocumentMarker = 1');
  await click(`[data-frame-jump="${lastFrame.id}"]`);
  await waitUntil(() => lastFrame.view.getVisible(), 'Shortcut must reveal the offscreen live preview');
  assert.equal(actionSync?.leader, leaderBeforeJump, 'Jumping to a frame must not switch the sync leader');
  assert.equal(await lastFrame.contents.executeJavaScript('window.jumpDocumentMarker'), 1);
  const lastAgent = '#panes article:nth-child(10) [data-action="user-agent"]';
  await click(lastAgent);
  await waitUntil(() => ui.webContents.executeJavaScript(`document.activeElement?.matches('[data-user-agent-dialog] [data-user-agent-input]')`),
    'Opening the UA dialog must focus its field');
  await waitUntil(() => overlayOpen && active.every(p => !p.view.getVisible()), 'The UA dialog must hide native views');
  await ui.webContents.executeJavaScript(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await waitUntil(() => ui.webContents.executeJavaScript(`document.activeElement === document.querySelector(${JSON.stringify(lastAgent)})`),
    'Escape must close the UA editor and restore focus to its button');
  await click('#panes article:nth-child(10) [data-action="device-remove"]');
  await waitUntil(() => active.length === 9, 'Removing a pane must release its view');
  await click(`[data-frame-jump="${active[0].id}"]`);
  assert.equal(await ui.webContents.executeJavaScript(
    '(() => {const c=document.querySelector("#canvas"); return c.scrollWidth > c.clientWidth && getComputedStyle(c).overflowY === "hidden";})()'
  ), true, 'Nine panes must scroll horizontally only');
  await ui.webContents.executeJavaScript('document.querySelector("#canvas").scrollLeft = 120');
  await waitUntil(() => active[0].view.getVisible() && active[0].view.getBounds().x < 0 && active[0].clip.getBounds().x >= 0,
    'Partially scrolled frame must stay visible inside its clipping container');
  await verifyCaptureAll(ui.webContents, active);
  await ui.webContents.executeJavaScript('document.querySelector("#canvas").scrollLeft = 0');
  await waitUntil(() => active[0].view.getBounds().x === 0, 'Restoring scroll must unclip the leading frame');
  const portrait = active[0], neighbor = active[1];
  await click('#panes article:first-child [data-action="rotate"]');
  await waitUntil(() => portrait.device?.orientation === 'landscape', 'Mobile rotation must update orientation');
  await waitUntil(() => !portrait.emulating && !!portrait.appliedMetrics?.startsWith('780:360:'), 'Mobile rotation must swap CSS dimensions');
  assert.deepEqual(await portrait.view.webContents.executeJavaScript('[innerWidth, innerHeight]'), [780, 360]);
  await click('#panes article:first-child .move-right');
  await waitUntil(() => active[1] === portrait, 'Arrow control must reorder the original frame');
  assert.equal(active[0], neighbor);
  for (let i = 0; i < 60 && await ui.webContents.executeJavaScript('document.querySelectorAll("#panes .pane-card")[1]?.dataset.pane') !== portrait.id; i++) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const dragResult = await ui.webContents.executeJavaScript(`(async () => {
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
  assert.ok(Math.abs(dragResult.downImmediateLeft - dragResult.beforeLeft) <= 1 && Math.abs(dragResult.downSettledLeft - dragResult.beforeLeft) <= 1,
    'Drag start must keep card at its origin without jumping to x=0');
  assert.ok(dragResult.moveImmediateLeft > dragResult.beforeLeft + 50 && Math.abs(dragResult.moveSettledLeft - dragResult.moveImmediateLeft) <= 2,
    'Dragged card must stay at dragged offset across React renders');
  assert.ok(dragResult.dropImmediateLeft > dragResult.beforeLeft + 50 && Math.abs(dragResult.dropSettledLeft - dragResult.dropImmediateLeft) <= 2,
    'Dropping a frame must settle without flashing back to old order');
  await waitUntil(() => active[2] === portrait, 'Horizontal strip drop must commit the reordered frame');
  // Verify Command+, / options overlay hides native views, saves custom preset, and Esc restores.
  openOptionsInUI();
  await waitUntil(() => overlayOpen === true && active.every(p => !p.view.getVisible()), 'Options page must hide native views');
  await ui.webContents.executeJavaScript(`(() => {
    document.querySelector('[data-options-tab="presets"]').click();
    document.getElementById('cp-name').value = 'QA Custom Phone';
    document.getElementById('cp-width').value = '402';
    document.getElementById('cp-height').value = '874';
    document.getElementById('custom-preset-form').requestSubmit();
  })()`);
  await waitUntil(() => settings.customPresets.some(p => p.name === 'QA Custom Phone'), 'Custom preset must be saved to settings');
  await ui.webContents.executeJavaScript('document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))');
  await waitUntil(() => overlayOpen === false && active.some(p => p.view.getVisible()), 'Closing options must restore native views');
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
  const openFold = active.find(p => p !== foldPane && p.device?.id === 'z-fold8');
  assert.ok(openFold);
  await click(`#panes article[data-pane="${foldPane.id}"] [data-action="posture"]`);
  await waitUntil(() => foldPane.device?.posture === 'closed', 'Fixture needs one folded and one unfolded pane');
  win.setSize(850, 550);
  bounds();
  if (process.env.PANE_QA_WORKSPACE_PNG) {
    const originalTheme = settings.theme;
    await click(`[data-frame-jump="${active[0].id}"]`);
    for (const theme of ['dark', 'light'] as const) {
      await ui.webContents.executeJavaScript(`window.pane.command('theme', '${theme}')`);
      await ui.webContents.executeJavaScript(`(async () => {
        for (let i=0;i<100 && document.documentElement.dataset.theme!=='${theme}';i++)
          await new Promise(done => setTimeout(done,20));
        if (document.documentElement.dataset.theme!=='${theme}') throw Error('Theme did not settle');
        await new Promise(done => requestAnimationFrame(done));
        await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished));
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      })()`);
      const rect = await ui.webContents.executeJavaScript(`({
        x:0, y:0, width:innerWidth, height:Math.ceil(document.querySelector('.frame-preview').getBoundingClientRect().top)
      })`);
      await writeFile(`${process.env.PANE_QA_WORKSPACE_PNG}-${theme}.png`, (await ui.webContents.capturePage(rect)).toPNG());
    }
    await ui.webContents.executeJavaScript(`window.pane.command('theme', '${originalTheme}')`);
  }
  await verifyConsole(ui.webContents, foldPane, openFold);
  const dockTop = () => ui.webContents.executeJavaScript('document.querySelector("#console-panel").getBoundingClientRect().top');
  const fitsAbove = (y: number) => active.every(p => {
    const rect = p.clip.getBounds();
    return !p.clip.getVisible() || rect.y + rect.height <= y;
  });
  assert.ok(fitsAbove(await dockTop()), 'Responsive frames must not cover the console');
  await choose('sessions');
  await waitUntil(() => active.every(p => p.ready), 'Account frames must load with console open');
  const panelTop = await dockTop();
  assert.ok(panelTop > paneGrid.top && fitsAbove(panelTop), 'Account frames must not cover the console');
  await click('#console-toggle');
  await waitUntil(() => !consoleDockOpen && !fitsAbove(panelTop), 'Closing the console restores account preview height');
  assert.ok(fitsAbove(await dockTop()), 'Account frames must also leave the collapsed console header clickable');
  const agentOf = (p: Pane) => async () => p.ready && !p.contents.isLoading()
    ? await p.contents.executeJavaScript('navigator.userAgent').catch(() => '') : '';
  const customAgent = 'Mozilla/5.0 (X11; Linux x86_64) NaranhiCustom/1.0';
  await click('#panes article:first-child [data-action="user-agent"]');
  await ui.webContents.executeJavaScript(`(() => {
    const field = document.querySelector('[data-user-agent-dialog] [data-user-agent-input]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(customAgent)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('[data-user-agent-dialog] [data-action="user-agent-apply"]');
  await waitUntil(async () => await agentOf(active[0])() === customAgent, 'A custom UA must reload the frame with that UA');
  assert.notEqual(await agentOf(active[1])(), customAgent, 'A custom UA must stay on its own frame');
  await waitUntil(() => ui.webContents.executeJavaScript('!!document.querySelector("#panes article:first-child [data-custom-user-agent]")'),
    'The card must mark a custom UA');
  const iphoneAgent = commonUserAgents(process.versions.chrome).find(pick => pick.id === 'iphone')!.userAgent;
  await click('#panes article:first-child [data-action="user-agent"]');
  await click('[data-user-agent-dialog] [data-user-agent-pick="iphone"]');
  await click('[data-user-agent-dialog] [data-action="user-agent-apply"]');
  await waitUntil(async () => await agentOf(active[0])() === iphoneAgent, 'A quick pick must fill and apply its UA');
  await click('#panes article:first-child [data-action="user-agent"]');
  await click('[data-user-agent-dialog] [data-action="user-agent-reset"]');
  await waitUntil(async () => await agentOf(active[0])() === active[0].contents.session.getUserAgent(), 'Resetting must restore the default UA');
  await click('#panes article:first-child [data-action="inspect"]');
  const inspected = active[0].view.webContents;
  await waitUntil(() => !!inspected.devToolsWebContents, 'Card action must bind a frontend to the selected account');
  const firstFrontend = inspected.devToolsWebContents;
  assert.equal(await dockTop(), win.getContentBounds().height - paneGrid.consoleBarHeight, 'Opening DevTools must leave the collapsed console alone');
  await click('#panes article:nth-child(2) [data-action="inspect"]');
  await waitUntil(() => !!firstFrontend?.isDestroyed() && !!active[1].view.webContents.devToolsWebContents,
    'Changing the target must disconnect the previous account');
  await choose('responsive');
  await waitUntil(() => active.every(p => !p.view.webContents.devToolsWebContents), 'Mode change must not silently retarget the inspector');
  assert.equal(await dockTop(), win.getContentBounds().height - paneGrid.consoleBarHeight,
    'Destroying the inspected pane must restore the previously collapsed console');
  console.log('Desktop verification passed: live panes, resize, sync, unified console and detached frame inspector');
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { demo?.close(); });
void app.whenReady().then(async () => {
  settings = await loadSettings(app.getPath('userData'));
  mode = settings.defaultMode;
  selected.responsive = settings.defaultDevices.map(device => ({ id: randomUUID(), profile: 'shared', device: { ...device } }));
  url = settings.defaultUrl;
  if (verify) demo = await startDemo();
  if (process.platform === 'darwin') {
    const appIcon = loadAppIcon();
    if (appIcon) app.dock?.setIcon(appIcon);
    app.setAboutPanelOptions({ applicationName: '나란히', iconPath: appIconPath });
  }
  setupMenu();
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

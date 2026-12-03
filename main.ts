import { app, BaseWindow, dialog, ipcMain, session, WebContentsView } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { layout, partition, profiles, responsiveMetrics, safeNavigation, webURL } from './model.ts';
import type { Mode, Profile } from './model.ts';
import { startDemo } from './demo.ts';

const verify = process.argv.includes('--verify-desktop');
if (verify) app.setPath('userData', join(app.getPath('temp'), 'pane-workbench-qa-' + randomUUID()));
const shellURL = new URL('../shell.html', import.meta.url);
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const hardened = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };
type Pane = { view: WebContentsView; profile: Profile; error: string; ready: boolean; appliedMetrics?: string };
let win: BaseWindow, ui: WebContentsView;
let mode: Mode = 'sessions';
let active: Pane[] = [];
let url = '';
let demo: Awaited<ReturnType<typeof startDemo>> | undefined;
const selected: Record<Mode, Profile[]> = { sessions: ['a', 'b'], responsive: ['shared', 'shared', 'shared'] };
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
function make(profile: Profile): Pane {
  const view = new WebContentsView({ webPreferences: { ...hardened, session: getSession(profile) } });
  const p: Pane = { view, profile, error: '', ready: false };
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('will-redirect', (event) => { if (!safeNavigation(event.url)) event.preventDefault(); });
  view.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      p.ready = false;
      p.appliedMetrics = undefined;
    }
  });
  view.webContents.on('did-start-loading', () => { p.error = ''; state(); });
  view.webContents.on('dom-ready', () => {
    p.ready = true;
    if (active.includes(p)) bounds();
  });
  view.webContents.on('render-process-gone', () => {
    p.ready = false;
    p.appliedMetrics = undefined;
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
    mode, url, items: active.map(p => ({
      profile: p.profile,
      status: p.error || (p.view.webContents.isLoading() ? '불러오는 중' : '준비됨')
    }))
  });
}
function bounds() {
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height });
  layout(width, height, mode).forEach(({ bounds: rect, scale, target }, i) => {
    const p = active[i];
    if (!p) return;
    p.view.setBounds(rect);
    // Electron's native method requires a live render-widget view; a newly
    // attached WebContentsView does not have one until its document is ready.
    const contents = p.view.webContents;
    if (mode !== 'responsive' || contents.isDestroyed() || contents.isCrashed()) return;
    const metrics = responsiveMetrics(p.ready, rect, target, scale);
    if (!metrics || p.appliedMetrics === metrics.key) return;
    contents.enableDeviceEmulation(metrics.params);
    p.appliedMetrics = metrics.key;
  });
}
function closePane(p: Pane) {
  win.contentView.removeChildView(p.view);
  p.view.webContents.close();
}
function rebuild() {
  const old = active; active = [];
  old.forEach(closePane);
  active = selected[mode].map(make);
  active.forEach(p => win.contentView.addChildView(p.view));
  bounds();
  if (url) active.forEach(p => void load(p, url));
  state();
}
async function load(p: Pane, target: string) {
  try { await p.view.webContents.loadURL(target); } catch { /* did-fail-load reports main frame errors */ }
}
function command(e: IpcMainInvokeEvent, action: string, payload: unknown, data: unknown) {
  if (e.sender !== ui.webContents || e.senderFrame !== ui.webContents.mainFrame || e.senderFrame?.url !== shellURL.href) {
    throw new Error('Untrusted request');
  }
  if (action === 'open') {
    url = webURL(payload);
    active.forEach(p => void load(p, url));
  } else if (action === 'demo') {
    if (!demo) throw new Error('데모를 시작하지 못했어요.');
    url = demo.url;
    mode = 'sessions';
    rebuild();
  } else if (action === 'layout') {
    if (payload !== 'sessions' && payload !== 'responsive') return;
    if (mode !== payload) { mode = payload; rebuild(); }
  } else if (action === 'refresh') {
    active.forEach(p => p.view.webContents.reload());
  } else if (action === 'profile' || action === 'back' || action === 'inspect' || action === 'capture') {
    if (typeof payload !== 'number' || !Number.isInteger(payload) || !active[payload]) return;
    const p = active[payload];
    if (action === 'back') {
      const history = p.view.webContents.navigationHistory;
      if (history.canGoBack()) history.goBack();
    }
    if (action === 'inspect') p.view.webContents.openDevTools({ mode: 'detach' });
    if (action === 'profile' && profiles.includes(data as Profile) && data !== p.profile) {
      selected[mode][payload] = data as Profile;
      const current = p.view.webContents.getURL();
      const replacement = make(data as Profile);
      active[payload] = replacement;
      closePane(p);
      win.contentView.addChildView(replacement.view);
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
  win = new BaseWindow({ width: 1360, height: 850, minWidth: 850, minHeight: 550, title: 'Pane Workbench', backgroundColor: '#111827' });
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
  const assert = (await import('node:assert/strict')).default;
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
  console.log('Desktop verification passed: blank and loaded mode switches, session isolation, shared session, and CSS widths after resize');
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => demo?.close());
void app.whenReady().then(async () => {
  demo = await startDemo();
  ipcMain.handle('pane:command', command);
  createWindow();
  if (verify) {
    const timer = setTimeout(() => { console.error('Desktop verification timed out'); app.exit(1); }, 20000);
    try { await verifyDesktop(); clearTimeout(timer); app.quit(); }
    catch (err) { clearTimeout(timer); console.error(err); app.exit(1); }
  }
}).catch(err => { console.error(err); app.exit(1); });

import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { app, BaseWindow, Menu, nativeImage, nativeTheme, WebContentsView, View } from 'electron';
import type { WebContents } from 'electron';
import { compareNavigation, followableActionURL, recentlyReplayed } from '../../shared/actions.ts';
import {
  allDevicePresets,
  deviceFoldGuide,
  deviceScreen,
  findDevice,
  initialDevices,
} from '../../shared/devices.ts';
import { IPC_CHANNELS } from '../../shared/ipc.ts';
import { layout, paneGrid, safeNavigation } from '../../shared/model.ts';
import type { Mode } from '../../shared/model.ts';
import { consolePaneLabel } from '../../shared/pane-label.ts';
import { defaultSettings } from '../../shared/settings.ts';
import type { AppSettings } from '../../shared/settings.ts';
import type { startDemo } from '../../verify/demo.ts';
import type { DesktopHarness } from '../../verify/verify-desktop.ts';
import { createCaptureAllRunner } from '../capture/capture-all.ts';
import { loadSettings, saveSettings } from '../storage/settings.ts';
import { createActionSyncController } from '../sync/action-sync.ts';
import type { Pane, Selection } from '../types.ts';
import { isTrustedShellURL, resolveShellURL } from '../window/shell-url.ts';
import { frameMetrics, paneFoldScale, requestEmulation, syncFoldGuide } from './emulation.ts';
import { createFrameConsole } from './frame-console.ts';
import { frameSceneArea, nativeFrameBounds } from './frame-scene.ts';
import type { FrameScene } from './frame-scene.ts';
import { createSessionManager } from './session.ts';

const hardened = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
};
const preload = fileURLToPath(new URL('../preload/shell.cjs', import.meta.url));
const actionPreload = fileURLToPath(new URL('../preload/guest-actions.cjs', import.meta.url));

async function load(pane: Pane, target: string) {
  pane.rendererNavigation = false;
  try {
    await pane.view.webContents.loadURL(target);
  } catch {
    /* did-fail-load 이벤트가 메인 프레임 오류를 보고합니다. */
  }
}

export function createWorkbenchController({
  appIconPath,
  verify,
}: {
  appIconPath: string;
  verify: boolean;
}) {
  let win: BaseWindow;
  let ui: WebContentsView;
  let overlayOpen = false;
  let consoleDockOpen = false;
  let settings: AppSettings = defaultSettings();
  let frameScene: FrameScene | undefined;
  let mode: Mode = 'responsive';
  let active: Pane[] = [];
  let url = '';
  let settingsWrites = Promise.resolve();

  const selected: Record<Mode, Selection[]> = {
    sessions: [
      { id: randomUUID(), profile: 'a' },
      { id: randomUUID(), profile: 'b' },
    ],
    responsive: initialDevices.map(device => ({ id: randomUUID(), profile: 'shared', device })),
  };

  function loadAppIcon() {
    const icon = nativeImage.createFromPath(appIconPath);
    return icon.isEmpty() ? undefined : icon;
  }

  const frameConsole = createFrameConsole<WebContents>(entries => {
    if (ui && !ui.webContents.isDestroyed() && isTrustedShellURL(ui.webContents.getURL())) {
      ui.webContents.send(IPC_CHANNELS.console, entries);
    }
  });

  function readyWebPanes() {
    return active.filter(p => p.ready && !p.contents.isDestroyed() && !p.contents.isCrashed());
  }

  const actionSync = createActionSyncController({
    getMode: () => mode,
    getUrl: () => url,
    getSettings: () => settings,
    getActive: () => active,
    getReadyPanes: readyWebPanes,
    loadPane: load,
    onStateChange: state,
  });

  const sessionManager = createSessionManager({
    getCustomPresets: () => settings.customPresets,
    shouldCancelRequest: details => actionSync.repeatedFollowerMutation(details),
  });

  function openOptionsInUI() {
    if (ui && !ui.webContents.isDestroyed()) ui.webContents.send(IPC_CHANNELS.openOptions);
  }

  function openFrameTools(pane: Pane, point?: { x: number; y: number }) {
    const { contents } = pane;
    if (!active.includes(pane) || contents.isDestroyed() || contents.isCrashed()) return;
    for (const peer of active) {
      if (peer !== pane && !peer.contents.isDestroyed() && peer.contents.isDevToolsOpened()) {
        peer.contents.closeDevTools();
      }
    }
    contents.openDevTools({ mode: 'detach', activate: true });
    if (point) contents.inspectElement(point.x, point.y);
  }

  function state() {
    if (!win || win.isDestroyed() || !ui?.webContents) return;
    const scope = actionSync.getScope();
    const reference =
      settings.syncActions.navigation && scope
        ? active.find(p => p.id === scope.leader)
        : undefined;
    ui.webContents.send(IPC_CHANNELS.state, {
      mode,
      url,
      settings,
      actionEnabled: Boolean(scope && Object.values(settings.syncActions).some(Boolean)),
      actionAddress:
        scope &&
        reference &&
        !reference.contents.isDestroyed() &&
        followableActionURL(reference.contents.getURL(), scope.origin),
      chromium: process.versions.chrome,
      presets: allDevicePresets(settings.customPresets).map(p => ({
        id: p.id,
        name: p.name,
        group: p.group,
        mobile: p.mobile,
        closed: p.closed,
        open: p.open,
        fold: p.fold,
      })),
      items: active.map(p => {
        const preset = findDevice(p.device?.id, settings.customPresets);
        const screen =
          preset && p.device && deviceScreen(preset, p.device.posture, p.device.orientation);
        const foldGuide =
          settings.showFoldGuides && preset && p.device
            ? deviceFoldGuide(preset, p.device.posture, p.device.orientation)
            : undefined;
        const navigation = scope && reference && actionSync.frameNavigation(scope, p, reference);
        return {
          id: p.id,
          profile: p.profile,
          navigation: p === reference ? 'reference' : navigation && compareNavigation(navigation),
          status:
            p.error ||
            (p.contents.isDestroyed()
              ? '화면이 종료됐어요.'
              : p.contents.isLoading()
                ? '불러오는 중'
                : url
                  ? '준비됨'
                  : '주소 대기'),
          ...p.conditions,
          userAgent: p.contents.isDestroyed() ? '' : p.contents.getUserAgent(),
          defaultUserAgent:
            sessionManager.presetIdentity(p)?.userAgent ??
            (p.contents.isDestroyed() ? '' : p.contents.session.getUserAgent()),
          preset: preset &&
            p.device &&
            screen && {
              name: preset.name,
              mobile: preset.mobile,
              foldable: !!preset.open,
              posture: p.device.posture,
              screen,
              foldGuide,
            },
        };
      }),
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
    const workHeight =
      height - (consoleDockOpen ? paneGrid.consoleDockHeight : paneGrid.consoleBarHeight);
    if (overlayOpen) {
      active.forEach(p => {
        if (p.capturing) return;
        p.clip.setVisible(false);
        p.view.setVisible(false);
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
        p.clip.setVisible(false);
        p.view.setVisible(false);
        requestEmulation(p, null);
      });
      return;
    }
    const area = frameSceneArea(scene.viewport, width, workHeight);
    for (const p of active) {
      if (p.capturing) continue;
      const rect = scene.frames.get(p.id);
      if (!rect) {
        p.clip.setVisible(false);
        p.view.setVisible(false);
        requestEmulation(p, null);
        continue;
      }
      const native = nativeFrameBounds(rect, area);
      const show = Boolean(native) && Boolean(url) && !p.contents.isDestroyed();
      p.clip.setVisible(show);
      p.view.setVisible(show);
      if (native) {
        p.clip.setBounds(native.clip);
        p.view.setBounds(native.view);
      }
      const metrics = frameMetrics(p, rect, settings.customPresets);
      syncFoldGuide(p, { mode, settings, scale: metrics?.params.scale ?? 1 });
      requestEmulation(p, metrics);
    }
  }

  function make(selection: Selection): Pane {
    const { id, profile, device } = selection;
    const conditions = (selection.conditions ??= { pageScheme: 'auto' });
    const clip = new View();
    const view = new WebContentsView({
      webPreferences: {
        ...hardened,
        session: sessionManager.getSession(profile),
        preload: actionPreload,
      },
    });
    clip.addChildView(view);
    const contents = view.webContents;
    const pane: Pane = {
      id,
      clip,
      view,
      contents,
      profile,
      device,
      conditions,
      error: '',
      ready: false,
    };
    // 서버 측 UA 스니핑이 Electron이 아닌 기기 정보를 보도록 첫 로드 전에 설정합니다.
    sessionManager.applyIdentity(pane);
    const contentsId = contents.id;
    contents.once('destroyed', () => sessionManager.deleteIdentity(contentsId));
    contents.on('console-message', ({ level, message }) => {
      const index = active.indexOf(pane);
      if (index < 0) return;
      const preset = findDevice(pane.device?.id, settings.customPresets);
      const label = consolePaneLabel(mode, index, {
        profile: pane.profile,
        preset: preset && {
          name: preset.name,
          foldable: Boolean(preset.open),
          posture: pane.device?.posture,
        },
      });
      frameConsole.record(contents, { paneId: pane.id, label, level, message });
    });
    contents.once('destroyed', () => frameConsole.purge(contents));
    contents.on('context-menu', (_event, { x, y }) => {
      if (!active.includes(pane) || overlayOpen || win.isDestroyed()) return;
      Menu.buildFromTemplate([
        {
          label: '요소 검사',
          click: () => {
            if (!overlayOpen) openFrameTools(pane, { x, y });
          },
        },
      ]).popup({ window: win });
    });
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('before-input-event', (event, input) => {
      if (
        input.type === 'keyDown' &&
        input.key === ',' &&
        (process.platform === 'darwin' ? input.meta : input.control) &&
        !input.alt &&
        !input.shift
      ) {
        event.preventDefault();
        openOptionsInUI();
      }
    });
    view.webContents.on('will-navigate', event => {
      const scope = active.includes(pane) ? actionSync.getScope() : undefined;
      // 페이지 이동 동기화가 꺼져 있을 때는 재현으로 인한 부수 효과만 억제하고
      // 프레임 자체의 이동은 막지 않습니다. 신뢰할 수 있는 로컬 상호작용은 재현 표시를 해제합니다.
      const blocked =
        scope &&
        (settings.syncActions.navigation
          ? scope.leader !== pane.id
          : recentlyReplayed(scope.navigationReplayAt.get(pane.id), Date.now()));
      if (!safeNavigation(event.url) || blocked) event.preventDefault();
      else pane.rendererNavigation = Boolean(scope && settings.syncActions.navigation);
    });
    view.webContents.on('will-redirect', event => {
      if (!safeNavigation(event.url)) event.preventDefault();
    });
    view.webContents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) {
        pane.ready = false;
        pane.appliedMetrics = undefined;
        pane.appliedScheme = undefined;
        pane.pendingEmulation = undefined;
        pane.appliedFoldGuide = undefined;
      }
    });
    view.webContents.on('did-navigate-in-page', (_event, _address, isMainFrame) => {
      const scope = actionSync.getScope();
      if (!isMainFrame || !active.includes(pane) || !scope) return;
      const followed = pane.rendererNavigation;
      pane.rendererNavigation = false;
      actionSync.configureActionSync(pane);
      if (
        scope.leader === pane.id &&
        (followed || !recentlyReplayed(scope.navigationReplayAt.get(pane.id), Date.now()))
      ) {
        actionSync.queueFollow(scope, false);
      }
      state();
    });
    view.webContents.on('did-navigate', () => {
      // 팔로워가 도달하지 못한 문서는 페이지 자체 탐색에서만 발생합니다.
      // 앱이 모든 프레임에 직접 연 문서는 다시 열지 않습니다.
      const newDocument = Boolean(pane.rendererNavigation);
      pane.rendererNavigation = false;
      const scope = actionSync.getScope();
      if (newDocument && scope?.leader === pane.id) actionSync.queueFollow(scope, true);
    });
    view.webContents.on('did-start-loading', () => {
      pane.error = '';
      state();
    });
    view.webContents.on('dom-ready', () => {
      pane.ready = true;
      if (active.includes(pane)) {
        actionSync.configureActionSync(pane);
        syncFoldGuide(pane, {
          mode,
          settings,
          scale: paneFoldScale(pane, frameScene, settings.customPresets),
          force: true,
        });
        bounds();
        state();
      }
    });
    view.webContents.on('did-finish-load', () => {
      if (active.includes(pane)) {
        syncFoldGuide(pane, {
          mode,
          settings,
          scale: paneFoldScale(pane, frameScene, settings.customPresets),
          force: true,
        });
      }
    });
    view.webContents.on('render-process-gone', () => {
      pane.ready = false;
      pane.appliedMetrics = undefined;
      pane.appliedScheme = undefined;
      pane.pendingEmulation = undefined;
      pane.appliedFoldGuide = undefined;
      pane.error = '화면 프로세스가 종료됐어요. 새로고침해 주세요.';
      if (!contents.isDestroyed() && contents.isDevToolsOpened()) contents.closeDevTools();
      state();
    });
    view.webContents.on('did-stop-loading', () => {
      const scope = actionSync.getScope();
      if (scope?.leader === pane.id && scope.follow) actionSync.queueFollow(scope, false);
      state();
    });
    view.webContents.on('did-fail-load', (_event, code, description, _target, isMainFrame) => {
      if (isMainFrame && code !== -3) {
        pane.error = description;
        state();
      }
    });
    return pane;
  }

  function mount(pane: Pane) {
    if (mode === 'responsive') {
      pane.clip.setVisible(false);
      pane.view.setVisible(false);
    }
    win.contentView.addChildView(pane.clip);
  }

  function closePane(pane: Pane) {
    frameConsole.purge(pane.contents);
    win.contentView.removeChildView(pane.clip);
    pane.clip.removeChildView(pane.view);
    if (!pane.contents.isDestroyed()) pane.contents.close();
  }

  function rebuild() {
    const old = active;
    active = [];
    old.forEach(closePane);
    active = selected[mode].map(make);
    frameScene = undefined;
    active.forEach(mount);
    bounds();
    actionSync.syncResponsive();
    if (url) active.forEach(p => void load(p, url));
    state();
  }

  function persistSettings() {
    const snapshot = settings;
    settingsWrites = settingsWrites
      .then(() => saveSettings(app.getPath('userData'), snapshot))
      .catch(err => console.error('Failed to save settings', err));
    return settingsWrites;
  }

  const captureAll = createCaptureAllRunner({
    getWindow: () => win,
    getMode: () => mode,
    getUrl: () => url,
    getActive: () => active,
    getSettings: () => settings,
    getFrameScene: () => frameScene,
    isOverlayOpen: () => overlayOpen,
    updateBounds: bounds,
  });

  function createWindow() {
    nativeTheme.themeSource = settings.theme;
    const appIcon = loadAppIcon();
    win = new BaseWindow({
      width: 1360,
      height: 850,
      minWidth: 850,
      minHeight: 550,
      title: '나란히',
      ...(appIcon ? { icon: appIcon } : {}),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0d12' : '#f3f5f9',
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : {}),
    });
    nativeTheme.on('updated', syncWindowBackground);
    ui = new WebContentsView({ webPreferences: { ...hardened, preload } });
    ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    ui.webContents.on('will-navigate', e => e.preventDefault());
    win.contentView.addChildView(ui);
    ui.webContents.on('did-finish-load', state);
    void ui.webContents.loadURL(resolveShellURL());
    win.on('resize', bounds);
    win.on('closed', () => {
      nativeTheme.off('updated', syncWindowBackground);
      const closing = active;
      active = [];
      frameConsole.clear();
      closing.forEach(p => {
        if (!p.contents.isDestroyed()) p.contents.close();
      });
      ui.webContents?.close();
      app.quit();
    });
    rebuild();
    if (!verify) win.maximize();
  }

  async function initSettings() {
    settings = await loadSettings(app.getPath('userData'));
    mode = settings.defaultMode;
    selected.responsive = settings.defaultDevices.map(device => ({
      id: randomUUID(),
      profile: 'shared',
      device: { ...device },
    }));
    url = settings.defaultUrl;
  }

  function desktopHarness(
    demo: Awaited<ReturnType<typeof startDemo>> | undefined,
  ): DesktopHarness<Pane> {
    if (!demo) throw new Error('Demo missing');
    return {
      window: win,
      shell: ui.webContents,
      demo,
      panes: () => active,
      mode: () => mode,
      settings: () => settings,
      scene: () => frameScene,
      sync: () => actionSync.getScope(),
      overlayOpen: () => overlayOpen,
      consoleDockOpen: () => consoleDockOpen,
      address: () => url,
      setAddress: next => {
        url = next;
      },
      load,
      layout: bounds,
      openOptions: openOptionsInUI,
    };
  }

  return {
    getWindow: () => win,
    getUi: () => ui,
    getSettings: () => settings,
    setSettings: (next: AppSettings) => {
      settings = next;
    },
    getMode: () => mode,
    setMode: (next: Mode) => {
      mode = next;
    },
    getUrl: () => url,
    setUrl: (next: string) => {
      url = next;
    },
    getActive: () => active,
    setActive: (next: Pane[]) => {
      active = next;
    },
    getSelected: () => selected,
    setOverlayOpen: (next: boolean) => {
      overlayOpen = next;
    },
    setConsoleDockOpen: (next: boolean) => {
      consoleDockOpen = next;
    },
    getFrameScene: () => frameScene,
    setFrameScene: (next: FrameScene | undefined) => {
      frameScene = next;
    },
    frameConsole,
    actionSync,
    sessionManager,
    captureAll,
    loadAppIcon,
    openOptionsInUI,
    openFrameTools,
    state,
    syncWindowBackground,
    bounds,
    make,
    mount,
    closePane,
    rebuild,
    load,
    persistSettings,
    createWindow,
    initSettings,
    desktopHarness,
    syncAllFoldGuides(scale?: number) {
      active.forEach(p =>
        syncFoldGuide(p, {
          mode,
          settings,
          scale: scale ?? paneFoldScale(p, frameScene, settings.customPresets),
          force: true,
        }),
      );
    },
    syncPaneFoldGuide(pane: Pane) {
      syncFoldGuide(pane, {
        mode,
        settings,
        scale: paneFoldScale(pane, frameScene, settings.customPresets),
        force: true,
      });
    },
  };
}

export type WorkbenchController = ReturnType<typeof createWorkbenchController>;

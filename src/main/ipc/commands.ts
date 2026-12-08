import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dialog, nativeTheme } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { followableActionURL } from '../../shared/actions.ts';
import { deviceChoices, deviceScreen, findDevice, initialDevices } from '../../shared/devices.ts';
import type { DeviceChoice } from '../../shared/devices.ts';
import { isPageScheme, userAgentInput } from '../../shared/frame-conditions.ts';
import { profiles, webURL, safeNavigation } from '../../shared/model.ts';
import type { Profile } from '../../shared/model.ts';
import {
  defaultSettings,
  isSyncKind,
  parseCustomPreset,
  sanitizeDeviceChoices,
} from '../../shared/settings.ts';
import type { AppSettings } from '../../shared/settings.ts';
import { moveResponsiveOrder } from '../panes/frame-order.ts';
import { parseFrameScene } from '../panes/frame-scene.ts';
import type { WorkbenchController } from '../panes/workbench-state.ts';
import type { Selection } from '../types.ts';
import { isTrustedShellURL } from '../window/shell-url.ts';

function applySettingsPatch(controller: WorkbenchController, payload: unknown) {
  if (!payload || typeof payload !== 'object') return;
  const patch = payload as Record<string, unknown>;
  const next: AppSettings = { ...controller.getSettings() };
  if (patch.theme === 'system' || patch.theme === 'light' || patch.theme === 'dark') {
    next.theme = patch.theme;
    nativeTheme.themeSource = patch.theme;
    controller.syncWindowBackground();
  }
  if (typeof patch.showGrid === 'boolean') next.showGrid = patch.showGrid;
  if (typeof patch.showFoldGuides === 'boolean') next.showFoldGuides = patch.showFoldGuides;
  if (
    patch.scalePreset === 'compact' ||
    patch.scalePreset === 'standard' ||
    patch.scalePreset === 'large'
  ) {
    next.scalePreset = patch.scalePreset;
  }
  if (patch.gridCompaction === 'vertical' || patch.gridCompaction === 'free') {
    next.gridCompaction = patch.gridCompaction;
  }
  if (patch.defaultMode === 'responsive' || patch.defaultMode === 'sessions')
    next.defaultMode = patch.defaultMode;
  if (typeof patch.defaultUrl === 'string') {
    const trimmed = patch.defaultUrl.trim();
    next.defaultUrl = trimmed ? webURL(trimmed) : '';
  }
  controller.setSettings(next);
  controller.actionSync.syncResponsive();
  controller.bounds();
  controller.syncAllFoldGuides();
  void controller.persistSettings();
  controller.state();
}

function handleSettingsCommand(
  controller: WorkbenchController,
  action: string,
  payload: unknown,
  data: unknown,
) {
  const settings = controller.getSettings();
  const selected = controller.getSelected();
  if (action === 'theme') {
    if (payload !== 'system' && payload !== 'light' && payload !== 'dark') return;
    controller.setSettings({ ...settings, theme: payload });
    nativeTheme.themeSource = payload;
    controller.syncWindowBackground();
    void controller.persistSettings();
    controller.state();
    return;
  }
  if (action === 'sync-toggle') {
    if (!isSyncKind(payload) || typeof data !== 'boolean' || settings.syncActions[payload] === data)
      return;
    controller.setSettings({
      ...settings,
      syncActions: { ...settings.syncActions, [payload]: data },
    });
    controller.actionSync.syncResponsive();
    controller.state();
    return controller.persistSettings();
  }
  if (action === 'settings-update') {
    applySettingsPatch(controller, payload);
    return;
  }
  if (action === 'preset-add') {
    const created = parseCustomPreset(payload, settings.customPresets);
    controller.setSettings({ ...settings, customPresets: [...settings.customPresets, created] });
    void controller.persistSettings();
    controller.state();
    return created.id;
  }
  if (action === 'preset-delete') {
    if (typeof payload !== 'string') return;
    const customPresets = settings.customPresets.filter(p => p.id !== payload);
    if (customPresets.length === settings.customPresets.length) return;
    const remainingDevices = settings.defaultDevices.filter(d => d.id !== payload);
    controller.setSettings({
      ...settings,
      customPresets,
      defaultDevices: remainingDevices.length
        ? remainingDevices
        : initialDevices.map(d => ({ id: d.id, posture: d.posture })),
    });
    void controller.persistSettings();
    controller.state();
    return;
  }
  if (action === 'defaults-update') {
    if (!Array.isArray(payload) || !payload.length)
      throw new Error('기본 프레임은 최소 1개 이상 있어야 해요.');
    controller.setSettings({
      ...settings,
      defaultDevices: sanitizeDeviceChoices(payload, settings.customPresets),
    });
    void controller.persistSettings();
    controller.state();
    return;
  }
  if (action === 'defaults-save-current') {
    const current = selected.responsive
      .map(s => s.device)
      .filter((d): d is DeviceChoice => Boolean(d));
    if (current.length) {
      controller.setSettings({
        ...settings,
        defaultDevices: sanitizeDeviceChoices(current, settings.customPresets),
      });
      void controller.persistSettings();
      controller.state();
    }
    return;
  }
  if (action === 'defaults-apply') {
    controller.actionSync.clear();
    controller.setMode('responsive');
    selected.responsive = settings.defaultDevices.map(device => ({
      id: randomUUID(),
      profile: 'shared',
      device: { ...device },
    }));
    controller.rebuild();
    return;
  }
  if (action === 'settings-reset') {
    const defaults = defaultSettings();
    controller.setSettings(defaults);
    nativeTheme.themeSource = defaults.theme;
    controller.syncWindowBackground();
    controller.actionSync.syncResponsive();
    controller.bounds();
    controller.syncAllFoldGuides(1);
    void controller.persistSettings();
    controller.state();
    return;
  }
}

const settingsActions = new Set([
  'theme',
  'sync-toggle',
  'settings-update',
  'preset-add',
  'preset-delete',
  'defaults-update',
  'defaults-save-current',
  'defaults-apply',
  'settings-reset',
]);

const indexedActions = new Set([
  'profile',
  'back',
  'inspect',
  'capture',
  'device-remove',
  'posture',
  'rotate',
]);

export function createCommandHandler(controller: WorkbenchController) {
  return function command(e: IpcMainInvokeEvent, action: string, payload: unknown, data: unknown) {
    const ui = controller.getUi();
    if (
      e.sender !== ui.webContents ||
      e.senderFrame !== ui.webContents.mainFrame ||
      !isTrustedShellURL(e.senderFrame?.url)
    ) {
      throw new Error('Untrusted request');
    }
    if (action === 'console-snapshot') return controller.frameConsole.snapshot();
    if (action === 'capture-all') return controller.captureAll();
    if (action === 'console-clear') return controller.frameConsole.clear();
    if (action === 'console-inspect') {
      if (typeof payload !== 'number' || !Number.isSafeInteger(payload)) return;
      const contents = controller.frameConsole.sourceFor(payload);
      const pane = controller.getActive().find(p => p.contents === contents);
      if (pane) controller.openFrameTools(pane);
      return;
    }
    if (settingsActions.has(action)) {
      return handleSettingsCommand(controller, action, payload, data);
    }
    if (action === 'overlay') {
      controller.setOverlayOpen(payload === true);
      controller.bounds();
      return;
    }
    if (action === 'console-dock' && typeof payload === 'boolean') {
      controller.setConsoleDockOpen(payload);
      controller.bounds();
      return;
    }
    if (action === 'frame-scene') {
      if (controller.getMode() !== 'responsive') return;
      const scene = parseFrameScene(
        payload,
        controller.getActive().map(p => p.id),
      );
      if (!scene) return;
      controller.setFrameScene(scene);
      controller.bounds();
      return;
    }

    const mode = controller.getMode();
    const settings = controller.getSettings();
    const active = controller.getActive();
    const selected = controller.getSelected();

    if (action === 'frame-scheme') {
      if (mode !== 'responsive' || typeof payload !== 'string' || !isPageScheme(data)) return;
      const pane = active.find(p => p.id === payload && p.device);
      if (!pane) return;
      pane.conditions.pageScheme = data;
      controller.bounds();
    } else if (action === 'frame-user-agent') {
      const pane = active.find(p => p.id === payload);
      const userAgent = userAgentInput(data);
      if (!pane || userAgent === undefined || pane.contents.isDestroyed()) return;
      if (userAgent) pane.conditions.customUserAgent = userAgent;
      else delete pane.conditions.customUserAgent;
      controller.sessionManager.applyIdentity(pane);
      if (pane.contents.getURL()) pane.contents.reload();
    } else if (action === 'frame-move' && mode === 'responsive') {
      const order = moveResponsiveOrder(active, selected.responsive, payload, data);
      if (order) {
        controller.setActive(order.active);
        selected.responsive = order.selected;
      }
    } else if (action === 'open') {
      const nextUrl = webURL(payload);
      controller.setUrl(nextUrl);
      const scope = controller.actionSync.getScope();
      if (scope) controller.actionSync.cancelFollow(scope);
      controller.actionSync.syncResponsive();
      controller.getActive().forEach(p => void controller.load(p, nextUrl));
    } else if (action === 'layout') {
      if (payload !== 'sessions' && payload !== 'responsive') return;
      if (mode !== payload) {
        controller.actionSync.clear();
        controller.setMode(payload);
        controller.rebuild();
      }
    } else if (action === 'device-add' && mode === 'responsive') {
      const choices = deviceChoices(payload, data === true, settings.customPresets);
      if (!choices.length) throw new Error('선택한 기기와 접힘·펼침 지원 여부를 확인해 주세요.');
      const url = controller.getUrl();
      for (const device of choices) {
        const choice: Selection = { id: randomUUID(), profile: 'shared', device };
        const pane = controller.make(choice);
        selected.responsive.push(choice);
        active.push(pane);
        controller.mount(pane);
        const scope = controller.actionSync.getScope();
        const currentLeaderURL =
          settings.syncActions.navigation && scope
            ? active.find(p => p.id === scope.leader)?.view.webContents.getURL()
            : undefined;
        const linkedURL =
          scope && currentLeaderURL && followableActionURL(currentLeaderURL, scope.origin);
        if (linkedURL || url) void controller.load(pane, linkedURL || url);
      }
      controller.bounds();
    } else if (action === 'refresh') {
      active.forEach(p => p.view.webContents.reload());
    } else if (indexedActions.has(action)) {
      if (typeof payload !== 'number' || !Number.isInteger(payload) || !active[payload]) return;
      const pane = active[payload];
      if (action === 'device-remove' && mode === 'responsive' && active.length > 1) {
        active.splice(payload, 1);
        selected.responsive.splice(payload, 1);
        controller.closePane(pane);
        controller.actionSync.handlePaneRemoved(pane.id);
        controller.bounds();
      }
      if (
        action === 'posture' &&
        mode === 'responsive' &&
        pane.device &&
        findDevice(pane.device.id, settings.customPresets)?.open
      ) {
        pane.device = {
          ...pane.device,
          posture: pane.device.posture === 'closed' ? 'open' : 'closed',
        };
        selected.responsive[payload].device = pane.device;
        controller.bounds();
        controller.syncPaneFoldGuide(pane);
      }
      if (action === 'rotate' && mode === 'responsive' && pane.device) {
        const preset = findDevice(pane.device.id, settings.customPresets);
        if (preset?.mobile) {
          const screen = deviceScreen(preset, pane.device.posture, pane.device.orientation);
          pane.device = {
            ...pane.device,
            orientation: screen.width > screen.height ? 'portrait' : 'landscape',
          };
          selected.responsive[payload].device = pane.device;
          controller.bounds();
          controller.syncPaneFoldGuide(pane);
        }
      }
      if (action === 'back') {
        const history = pane.view.webContents.navigationHistory;
        if (history.canGoBack()) {
          controller.actionSync.handleBackNavigation(pane);
          history.goBack();
        }
      }
      if (action === 'inspect') {
        controller.openFrameTools(pane);
        return;
      }
      // 반응형 프레임은 하나의 프로필을 여러 크기로 보여줍니다.
      if (
        action === 'profile' &&
        mode === 'sessions' &&
        profiles.includes(data as Profile) &&
        data !== pane.profile
      ) {
        const selection = {
          id: pane.id,
          profile: data as Profile,
          device: pane.device,
          conditions: pane.conditions,
        };
        selected[mode][payload] = selection;
        const current = pane.view.webContents.getURL();
        const replacement = controller.make(selection);
        active[payload] = replacement;
        controller.closePane(pane);
        controller.mount(replacement);
        controller.bounds();
        const url = controller.getUrl();
        if (safeNavigation(current)) void controller.load(replacement, current);
        else if (url) void controller.load(replacement, url);
      }
      if (action === 'capture') {
        const win = controller.getWindow();
        return (async () => {
          const bitmap = await pane.view.webContents.capturePage();
          if (bitmap.isEmpty()) throw new Error('캡처할 화면이 없어요.');
          const result = await dialog.showSaveDialog(win, {
            defaultPath: '나란히-화면-' + (payload + 1) + '.png',
            filters: [{ name: 'PNG', extensions: ['png'] }],
          });
          if (!result.canceled && result.filePath) await writeFile(result.filePath, bitmap.toPNG());
        })();
      }
    }
    controller.state();
  };
}

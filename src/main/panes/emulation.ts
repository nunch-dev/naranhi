import { deviceFoldGuide, deviceScreen, findDevice } from '../../shared/devices.ts';
import type { Device } from '../../shared/devices.ts';
import type { FrameRect } from '../../shared/frames.ts';
import { IPC_CHANNELS } from '../../shared/ipc.ts';
import { responsiveMetrics } from '../../shared/model.ts';
import type { Mode } from '../../shared/model.ts';
import type { AppSettings } from '../../shared/settings.ts';
import type { Emulation, Pane } from '../types.ts';
import type { FrameScene } from './frame-scene.ts';

export function frameMetrics(
  pane: Pane,
  rect: FrameRect | undefined,
  customPresets: readonly Device[],
) {
  const preset = findDevice(pane.device?.id, customPresets);
  if (!rect || !preset || !pane.device) return null;
  const screen = deviceScreen(preset, pane.device.posture, pane.device.orientation);
  return responsiveMetrics(pane.ready, rect, screen, preset.mobile);
}

export function paneFoldScale(
  pane: Pane,
  scene: FrameScene | undefined,
  customPresets: readonly Device[],
): number {
  return frameMetrics(pane, scene?.frames.get(pane.id), customPresets)?.params.scale ?? 1;
}

export function syncFoldGuide(
  pane: Pane,
  options: { mode: Mode; settings: AppSettings; scale?: number; force?: boolean },
) {
  const { mode, settings, scale = 1, force = false } = options;
  const contents = pane.view.webContents;
  if (pane.capturing || contents.isDestroyed() || contents.isCrashed() || !pane.ready) return;
  const preset = findDevice(pane.device?.id, settings.customPresets);
  const guide =
    mode === 'responsive' && settings.showFoldGuides && preset && pane.device
      ? deviceFoldGuide(preset, pane.device.posture, pane.device.orientation)
      : undefined;
  const safeScale = Number.isFinite(scale) && scale > 0 ? Math.min(1, Math.max(0.2, scale)) : 1;
  const payload = guide
    ? {
        axis: guide.axis,
        positions: [...guide.positions],
        hingeWidth: guide.hingeWidth ?? 0,
        scale: Number(safeScale.toFixed(3)),
      }
    : null;
  const key = JSON.stringify(payload);
  if (!force && pane.appliedFoldGuide === key) return;
  pane.appliedFoldGuide = key;
  contents.send(IPC_CHANNELS.foldGuideSet, payload);
}

export function requestEmulation(pane: Pane, metrics: Emulation['metrics']) {
  // 렌더 위젯이 생성되기 전에는 에뮬레이션 명령을 보내지 않습니다.
  if (!pane.ready || pane.contents.isDestroyed() || pane.contents.isCrashed()) return;
  pane.pendingEmulation = { metrics, pageScheme: pane.conditions.pageScheme };
  if (!pane.emulating && !pane.capturing) pane.emulationTask = emulate(pane);
}

// Electron의 enableDeviceEmulation은 모바일 페이지를 데스크톱 너비로 배치합니다
// (360이 1440으로 렌더링됨). DevTools 프로토콜 오버라이드를 사용해야 프리셋 크기가 적용됩니다.
async function emulate(pane: Pane) {
  const { contents } = pane;
  pane.emulating = true;
  try {
    // 최신 레이아웃과 색상 모드를 함께 소비하기 전에 각 배치를 먼저 완료합니다.
    while (
      pane.pendingEmulation &&
      pane.ready &&
      !contents.isDestroyed() &&
      !contents.isCrashed()
    ) {
      const { metrics, pageScheme } = pane.pendingEmulation;
      pane.pendingEmulation = undefined;
      const debug = contents.debugger;
      if (!debug.isAttached()) {
        pane.appliedMetrics = undefined;
        pane.appliedScheme = undefined;
        if (!metrics && pageScheme === 'auto') continue;
      }
      const updateMetrics = metrics && pane.appliedMetrics !== metrics.key;
      const updateScheme = pane.appliedScheme !== pageScheme;
      if (!updateMetrics && !updateScheme) continue;
      try {
        if (!debug.isAttached()) debug.attach('1.3');
        const commands = [];
        if (updateMetrics) {
          pane.appliedMetrics = metrics.key;
          commands.push(debug.sendCommand('Emulation.setDeviceMetricsOverride', metrics.params));
          commands.push(
            debug.sendCommand('Emulation.setTouchEmulationEnabled', {
              enabled: metrics.params.mobile,
            }),
          );
        }
        if (updateScheme) {
          pane.appliedScheme = pageScheme;
          commands.push(
            debug.sendCommand('Emulation.setEmulatedMedia', {
              features:
                pageScheme === 'auto' ? [] : [{ name: 'prefers-color-scheme', value: pageScheme }],
            }),
          );
        }
        const results = await Promise.allSettled(commands);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
      } catch (error) {
        // 적용되지 않은 오버라이드를 캐시하지 않고 다음 레이아웃에서 다시 시도합니다.
        if (updateMetrics) pane.appliedMetrics = undefined;
        if (updateScheme) pane.appliedScheme = undefined;
        if (!contents.isDestroyed()) console.error('Device emulation failed', error);
      }
    }
  } finally {
    pane.emulating = false;
  }
}

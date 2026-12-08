import { deviceFoldGuide, deviceScreen, findDevice } from '../../shared/devices.ts';
import type { Device } from '../../shared/devices.ts';
import type { FrameRect } from '../../shared/frames.ts';
import { IPC_CHANNELS } from '../../shared/ipc.ts';
import { responsiveMetrics } from '../../shared/model.ts';
import type { Mode } from '../../shared/model.ts';
import type { AppSettings } from '../../shared/settings.ts';
import type { Emulation, Pane } from '../types.ts';
import type { FrameScene } from './frame-scene.ts';

export function frameMetrics(pane: Pane, rect: FrameRect | undefined, customPresets: readonly Device[]) {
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
  const guide = mode === 'responsive' && settings.showFoldGuides && preset && pane.device
    ? deviceFoldGuide(preset, pane.device.posture, pane.device.orientation)
    : undefined;
  const safeScale = Number.isFinite(scale) && scale > 0 ? Math.min(1, Math.max(0.2, scale)) : 1;
  const payload = guide
    ? { axis: guide.axis, positions: [...guide.positions], hingeWidth: guide.hingeWidth ?? 0, scale: Number(safeScale.toFixed(3)) }
    : null;
  const key = JSON.stringify(payload);
  if (!force && pane.appliedFoldGuide === key) return;
  pane.appliedFoldGuide = key;
  contents.send(IPC_CHANNELS.foldGuideSet, payload);
}

export function requestEmulation(pane: Pane, metrics: Emulation['metrics']) {
  // Do not send emulation commands before a render widget exists.
  if (!pane.ready || pane.contents.isDestroyed() || pane.contents.isCrashed()) return;
  pane.pendingEmulation = { metrics, pageScheme: pane.conditions.pageScheme };
  if (!pane.emulating && !pane.capturing) pane.emulationTask = emulate(pane);
}

// Electron's enableDeviceEmulation lays a mobile page out at a desktop width
// (360 came out as 1440); the DevTools protocol override yields the preset.
async function emulate(pane: Pane) {
  const { contents } = pane;
  pane.emulating = true;
  try {
    // Finish each batch before consuming the latest layout and scheme together.
    while (pane.pendingEmulation && pane.ready && !contents.isDestroyed() && !contents.isCrashed()) {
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
          commands.push(debug.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: metrics.params.mobile }));
        }
        if (updateScheme) {
          pane.appliedScheme = pageScheme;
          commands.push(debug.sendCommand('Emulation.setEmulatedMedia', {
            features: pageScheme === 'auto' ? [] : [{ name: 'prefers-color-scheme', value: pageScheme }],
          }));
        }
        const results = await Promise.allSettled(commands);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
      } catch (error) {
        // Retry on the next layout instead of caching an override that did not take effect.
        if (updateMetrics) pane.appliedMetrics = undefined;
        if (updateScheme) pane.appliedScheme = undefined;
        if (!contents.isDestroyed()) console.error('Device emulation failed', error);
      }
    }
  } finally {
    pane.emulating = false;
  }
}

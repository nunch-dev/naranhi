import { writeFile } from 'node:fs/promises';
import { BrowserWindow, dialog, nativeImage } from 'electron';
import type { BaseWindow, NativeImage } from 'electron';
import { deviceScreen, findDevice } from '../../shared/devices.ts';
import { responsiveMetrics } from '../../shared/model.ts';
import type { Mode } from '../../shared/model.ts';
import { consolePaneLabel } from '../../shared/pane-label.ts';
import type { AppSettings } from '../../shared/settings.ts';
import { frameMetrics, requestEmulation } from '../panes/emulation.ts';
import type { FrameScene } from '../panes/frame-scene.ts';
import type { Pane } from '../types.ts';

export class CaptureAllError extends Error {}

type Capture = {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly image: NativeImage;
};

function paintSheet(
  width: number,
  height: number,
  frames: readonly {
    x: number;
    y: number;
    width: number;
    height: number;
    label: string;
    source: string;
  }[],
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캡처 이미지를 만들 수 없어요.');
  context.fillStyle = '#eef1f6';
  context.fillRect(0, 0, width, height);
  return (async () => {
    for (const frame of frames) {
      const image = new Image();
      image.src = frame.source;
      await image.decode();
      context.fillStyle = '#192132';
      context.font = '600 16px system-ui, sans-serif';
      context.fillText(frame.label, frame.x, frame.y + 20, frame.width);
      context.fillStyle = '#526078';
      context.font = '14px system-ui, sans-serif';
      context.fillText(`${frame.width} × ${frame.height}`, frame.x, frame.y + 41);
      context.drawImage(image, frame.x, frame.y + 54, frame.width, frame.height);
    }
    return canvas.toDataURL('image/png');
  })();
}

export async function composeResponsiveCapture(captures: readonly Capture[]): Promise<Buffer> {
  if (!captures.length) throw new CaptureAllError('캡처할 화면이 없어요.');
  const gap = 24;
  let width = gap,
    height = 0;
  const frames = captures.map(({ image, ...frame }) => {
    const position = { ...frame, x: width, y: gap, image };
    width += frame.width + gap;
    height = Math.max(height, frame.height + 54 + 2 * gap);
    return position;
  });
  // 활성 프레임 수에 영향을 주지 않고 캔버스 할당량만 제한합니다.
  if (width > 32767 || width * height > 64_000_000) {
    throw new CaptureAllError('캡처 이미지가 너무 커요. 프레임 수를 줄인 뒤 다시 시도해 주세요.');
  }
  // Canvas 텍스트 렌더링과 PNG 인코딩만을 위한 로컬 전용 샌드박스입니다(앱 프리로드나 원격 페이지 없음).
  const compositor = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await compositor.loadURL('about:blank');
    const input = frames.map(frame => ({
      label: frame.label,
      width: frame.width,
      height: frame.height,
      x: frame.x,
      y: frame.y,
      source: frame.image.toDataURL(),
    }));
    const result: unknown = await compositor.webContents.executeJavaScript(
      `(${paintSheet.toString()})(${width}, ${height}, ${JSON.stringify(input)})`,
    );
    const prefix = 'data:image/png;base64,';
    if (typeof result !== 'string' || !result.startsWith(prefix)) {
      throw new CaptureAllError('캡처 이미지를 만들 수 없어요.');
    }
    return Buffer.from(result.slice(prefix.length), 'base64');
  } finally {
    compositor.destroy();
  }
}

type CaptureAllDeps = {
  getWindow: () => BaseWindow;
  getMode: () => Mode;
  getUrl: () => string;
  getActive: () => readonly Pane[];
  getSettings: () => AppSettings;
  getFrameScene: () => FrameScene | undefined;
  isOverlayOpen: () => boolean;
  updateBounds: () => void;
};

export function createCaptureAllRunner(deps: CaptureAllDeps) {
  let captureAllInProgress = false;

  return async function captureAll() {
    const mode = deps.getMode();
    const url = deps.getUrl();
    const active = deps.getActive();
    const settings = deps.getSettings();
    if (mode !== 'responsive' || !url || !active.length) {
      throw new CaptureAllError('반응형 보기에서 페이지를 먼저 열어 주세요.');
    }
    if (captureAllInProgress) throw new CaptureAllError('이미 전체 화면을 캡처하고 있어요.');
    const owner = deps.getWindow();
    const frames = active.map((pane, index) => {
      const device = pane.device;
      const preset = findDevice(device?.id, settings.customPresets);
      if (!device || !preset) throw new CaptureAllError('프레임의 기기 설정을 찾을 수 없어요.');
      const screen = deviceScreen(preset, device.posture, device.orientation);
      const metrics = responsiveMetrics(true, screen, screen, preset.mobile);
      if (!metrics) throw new CaptureAllError('캡처할 화면 크기를 확인할 수 없어요.');
      const label = consolePaneLabel('responsive', index, {
        profile: pane.profile,
        preset: { name: preset.name, foldable: Boolean(preset.open), posture: device.posture },
      });
      return { pane, device, screen, metrics, label };
    });
    captureAllInProgress = true;
    try {
      const captures = [];
      for (const { pane, device, screen, metrics, label } of frames) {
        const { contents } = pane;
        const available = () =>
          deps.getMode() === 'responsive' &&
          deps.getActive().includes(pane) &&
          pane.device === device &&
          pane.ready &&
          !pane.error &&
          !contents.isDestroyed() &&
          !contents.isCrashed() &&
          !contents.isLoadingMainFrame();
        if (!available())
          throw new CaptureAllError(`${label}: 캡처하려면 화면이 준비되어 있어야 해요.`);
        const frame = contents.mainFrame;
        const debug = contents.debugger;
        let resized = false;
        pane.capturing = true;
        try {
          await pane.emulationTask;
          if (!available())
            throw new CaptureAllError('캡처하는 동안 프레임이 변경됐어요. 다시 시도해 주세요.');
          if (!debug.isAttached()) debug.attach('1.3');
          // 미리보기 영역은 잘리거나 축소되어 있거나, 한 번도 표시되지 않은 프레임의 경우 0×0일 수 있습니다.
          // CDP는 화면에 드러내지 않고도 실제 페이지를 그립니다.
          resized = true;
          await debug.sendCommand('Emulation.setDeviceMetricsOverride', {
            ...metrics.params,
            dontSetVisibleSize: false,
          });
          const { data } = await debug.sendCommand('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
            captureBeyondViewport: false,
          });
          if (!available() || contents.mainFrame !== frame) {
            throw new CaptureAllError('캡처하는 동안 프레임이 변경됐어요. 다시 시도해 주세요.');
          }
          const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
          const size = image.getSize();
          if (
            image.isEmpty() ||
            Math.abs(size.width - screen.width * screen.dpr) > 1 ||
            Math.abs(size.height - screen.height * screen.dpr) > 1
          ) {
            throw new CaptureAllError(`${label}: 전체 뷰포트를 캡처할 수 없어요.`);
          }
          captures.push({
            label,
            width: screen.width,
            height: screen.height,
            image: image.resize({ width: screen.width, height: screen.height, quality: 'best' }),
          });
        } finally {
          try {
            if (resized && !contents.isDestroyed() && !contents.isCrashed() && debug.isAttached()) {
              // 오버라이드 해제는 임시 네이티브 표면 크기도 함께 반환합니다.
              pane.appliedMetrics = undefined;
              await debug.sendCommand('Emulation.clearDeviceMetricsOverride');
            }
          } finally {
            pane.capturing = false;
            if (
              deps.getActive().includes(pane) &&
              deps.getMode() === 'responsive' &&
              !owner.isDestroyed()
            ) {
              deps.updateBounds();
              // 오버레이 및 드래그 경로는 미리보기 메트릭을 적용하지 않고 뷰를 숨깁니다.
              // 숨겨진 캔버스에서 캡처가 실행된 경우 해당 메트릭도 복원합니다.
              const scene = deps.getFrameScene();
              if (deps.isOverlayOpen() || scene?.dragging) {
                requestEmulation(
                  pane,
                  frameMetrics(pane, scene?.frames.get(pane.id), deps.getSettings().customPresets),
                );
              }
              await pane.emulationTask;
            }
          }
        }
      }
      const png = await composeResponsiveCapture(captures);
      if (owner.isDestroyed()) return;
      const result = await dialog.showSaveDialog(owner, {
        defaultPath: '나란히-전체-화면.png',
        filters: [{ name: 'PNG', extensions: ['png'] }],
      });
      if (!result.canceled && result.filePath) await writeFile(result.filePath, png);
    } finally {
      captureAllInProgress = false;
    }
  };
}

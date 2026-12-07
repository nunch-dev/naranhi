import { BrowserWindow } from 'electron';
import type { NativeImage } from 'electron';

export class CaptureAllError extends Error {}

type Capture = {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly image: NativeImage;
};

function paintSheet(width: number, height: number, frames: readonly {
  x: number; y: number; width: number; height: number; label: string; source: string;
}[]) {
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
  let width = gap, height = 0;
  const frames = captures.map(({ image, ...frame }) => {
    const position = { ...frame, x: width, y: gap, image };
    width += frame.width + gap;
    height = Math.max(height, frame.height + 54 + 2 * gap);
    return position;
  });
  // Guard the canvas allocation without changing the number of live frames.
  if (width > 32767 || width * height > 64_000_000) {
    throw new CaptureAllError('캡처 이미지가 너무 커요. 프레임 수를 줄인 뒤 다시 시도해 주세요.');
  }
  // A local-only sandbox for Canvas text and PNG encoding; no app preload or remote pages.
  const compositor = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await compositor.loadURL('about:blank');
    const input = frames.map(({ image, ...frame }) => ({ ...frame, source: image.toDataURL() }));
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

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dialog, nativeImage } from 'electron';
import type { View, WebContents, WebContentsView } from 'electron';

type CaptureFrame = {
  readonly id: string;
  readonly clip: View;
  readonly view: WebContentsView;
  readonly contents: WebContents;
};

// 네이티브 비트맵 채널 순서에 관계없이 픽셀 검사가 동작하도록 빨강과 파랑 채널 값을 일치시킵니다.
const colors = [
  [232, 34],
  [31, 220],
  [70, 35],
  [206, 111],
  [28, 111],
  [130, 24],
  [83, 229],
  [131, 185],
  [237, 160],
] as const;
const marker = 'qa-capture-all-marker';

export async function verifyCaptureAll(shell: WebContents, frames: readonly CaptureFrame[]) {
  assert.equal(
    frames.length,
    colors.length,
    'Capture fixture must give each open frame a distinct color',
  );
  assert.ok(frames[0].view.getVisible(), 'Capture fixture must start with a visible frame');
  assert.ok(
    frames.slice(-2).every(p => !p.clip.getVisible() && !p.view.getVisible()),
    'Capture fixture must include two fully offscreen frames',
  );
  const snapshot = async () => ({
    workspace: await shell.executeJavaScript(`({
      scroll: document.querySelector('#canvas').scrollLeft,
      order: Array.from(document.querySelectorAll('#panes article'), card => card.dataset.pane)
    })`),
    panes: await Promise.all(
      frames.map(async ({ id, contents, clip, view }) => ({
        id,
        url: contents.getURL(),
        visible: [clip.getVisible(), view.getVisible()],
        bounds: [clip.getBounds(), view.getBounds()],
        page: await contents.executeJavaScript(
          '[innerWidth, innerHeight, devicePixelRatio, scrollX, scrollY]',
        ),
      })),
    ),
  });
  const directory = await mkdtemp(join(tmpdir(), 'pane-capture-qa-'));
  const filePath = join(directory, 'all-frames.png');
  // oxlint-disable-next-line typescript/unbound-method
  const showSaveDialog = dialog.showSaveDialog;
  try {
    const paints = await Promise.allSettled(
      frames.map(({ contents }, i) => {
        const [rb, g] = colors[i];
        return contents.executeJavaScript(`(() => {
        const marker = document.createElement('div');
        marker.id = '${marker}';
        marker.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;background:rgb(${rb},${g},${rb})';
        document.documentElement.append(marker);
      })()`);
      }),
    );
    const failedPaint = paints.find(result => result.status === 'rejected');
    if (failedPaint)
      throw new Error('Could not color the capture fixture pages', { cause: failedPaint.reason });
    const before = await snapshot();
    assert.ok(before.workspace.scroll > 0, 'Capture fixture must start with a scrolled workspace');
    assert.deepEqual(
      before.workspace.order,
      frames.map(p => p.id),
      'Capture fixture must follow the visible card order',
    );
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    await shell.executeJavaScript(`new Promise((resolve, reject) => {
      const button = document.querySelector('#capture-all');
      if (!button || button.disabled) return reject(new Error('Capture All button is unavailable'));
      let started = false;
      const observer = new MutationObserver(() => {
        if (button.getAttribute('aria-busy') === 'true') started = true;
        else if (started) finish();
      });
      const finish = error => {
        observer.disconnect();
        clearTimeout(deadline);
        const notice = document.querySelector('#notice')?.textContent;
        if (error || notice) reject(error ?? new Error(notice));
        else resolve(true);
      };
      const deadline = setTimeout(() => finish(new Error('Capture All did not complete')), 8000);
      observer.observe(button, { attributes: true, attributeFilter: ['aria-busy'] });
      button.click();
    })`);
    assert.deepEqual(
      await snapshot(),
      before,
      'Capture All must preserve workspace scroll, order, visibility, and sizing',
    );

    const png = await readFile(filePath);
    assert.equal(
      png.subarray(0, 8).toString('hex'),
      '89504e470d0a1a0a',
      'Capture All must write a PNG',
    );
    const image = nativeImage.createFromPath(filePath);
    const { width, height } = image.getSize();
    const pixels = image.toBitmap();
    assert.ok(
      width > 0 && height > 0 && pixels.length === width * height * 4,
      'Saved PNG must decode to pixels',
    );
    const regions = colors.map(() => ({ columns: 0, left: Infinity, right: -Infinity }));
    for (let x = 0; x < width; x += 8) {
      const matches = colors.map(() => 0);
      for (let y = 0; y < height; y += 8) {
        const at = (y * width + x) * 4;
        const color = colors.findIndex(
          ([rb, g]) =>
            pixels[at + 3] === 255 &&
            Math.abs(pixels[at] - rb) <= 8 &&
            Math.abs(pixels[at + 1] - g) <= 8 &&
            Math.abs(pixels[at + 2] - rb) <= 8,
        );
        if (color >= 0) matches[color]++;
      }
      // 크롬, 텍스트 또는 가이드선의 고립된 픽셀이 아니라 충분한 넓이의 색상 영역을 요구합니다.
      matches.forEach((count, i) => {
        if (count < 8) return;
        regions[i].columns++;
        regions[i].left = Math.min(regions[i].left, x);
        regions[i].right = x;
      });
    }
    regions.forEach((region, i) => {
      assert.ok(region.columns >= 8, `Saved PNG must include the page pixels of frame ${i + 1}`);
      if (i > 0)
        assert.ok(
          regions[i - 1].right < region.left,
          `Saved PNG must place frame ${i + 1} after frame ${i}`,
        );
    });
  } finally {
    dialog.showSaveDialog = showSaveDialog;
    try {
      await Promise.all(
        frames.map(({ contents }) =>
          contents.executeJavaScript(`void document.getElementById('${marker}')?.remove()`),
        ),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

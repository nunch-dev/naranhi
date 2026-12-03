import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { correctedWindow, pageProbe, readPageProbe, screenshotPNG } from './compare.ts';
import type { CaptureRunner, Snapshot, Viewport } from './compare.ts';

async function localPort(): Promise<number> {
  const probe = createServer();
  return new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(err => {
        if (err || !address || typeof address === 'string') reject(err ?? new Error('로컬 테스트 포트를 열지 못했어요.'));
        else resolve(address.port);
      });
    });
  });
}
type Transport = (path: string, method: string, body?: unknown, signal?: AbortSignal) => Promise<unknown>;
export async function safariSession(request: Transport, url: string, size: Viewport, signal: AbortSignal): Promise<Snapshot> {
  const opened = await request('/session', 'POST', { capabilities: { alwaysMatch: { browserName: 'safari' } } }, signal) as
    { sessionId?: unknown; capabilities?: { browserVersion?: unknown } };
  if (!opened || typeof opened.sessionId !== 'string' || !/^[\w-]{1,150}$/.test(opened.sessionId)) {
    throw new Error('Safari 자동화 세션을 시작하지 못했어요.');
  }
  const base = '/session/' + opened.sessionId;
  const command = (path: string, method = 'GET', data?: unknown) => request(base + path, method, data, signal);
  const sizeOf = (value: unknown): Viewport | undefined => {
    if (!value || typeof value !== 'object') return;
    const { width, height } = value as Viewport;
    if (Number.isFinite(width) && Number.isFinite(height)) return { width, height };
  };
  try {
    await command('/timeouts', 'POST', { pageLoad: 18000, script: 5000, implicit: 0 });
    await command('/url', 'POST', { url });
    const measure = async () => readPageProbe(await command('/execute/sync', 'POST', { script: 'return ' + pageProbe + ';', args: [] }));
    let observed = await measure();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (observed.size.width === size.width && observed.size.height === size.height) break;
      try {
        const outer = sizeOf(await command('/window/rect'));
        if (!outer) break;
        const next = correctedWindow(outer, observed.size, size);
        if (next.width === outer.width && next.height === outer.height) break;
        await command('/window/rect', 'POST', next);
        const updated = await measure();
        const unchanged = updated.size.width === observed.size.width && updated.size.height === observed.size.height;
        observed = updated;
        if (unchanged) break;
      } catch (error) {
        if (signal.aborted) throw error;
        // macOS can clamp small windows. Keep the observed dimensions instead
        // of claiming an iPhone-sized viewport was reached.
        break;
      }
    }
    const png = screenshotPNG(await command('/screenshot'));
    const version = typeof opened.capabilities?.browserVersion === 'string' ? opened.capabilities.browserVersion : '버전 미확인';
    return { ...observed, version, png };
  } finally {
    await request(base, 'DELETE', undefined, AbortSignal.timeout(2500)).catch(() => {});
  }
}
export const captureSafari: CaptureRunner = async (url, size, signal) => {
  if (process.platform !== 'darwin') throw new Error('실제 Safari 검사는 macOS에서만 가능해요.');
  const port = await localPort();
  const child = spawn('/usr/bin/safaridriver', ['--port', String(port)], { detached: true, stdio: 'ignore' });
  let stopped = false;
  const ended = new Promise<void>(resolve => {
    child.once('error', () => { stopped = true; resolve(); });
    child.once('exit', () => { stopped = true; resolve(); });
  });
  const request: Transport = async (path, method, body, deadline) => {
    const result = await fetch('http://127.0.0.1:' + port + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error',
      headers: { 'content-type': 'application/json' }, signal: deadline
    });
    const json = await result.json() as { value?: unknown };
    if (!result.ok) {
      const details = json.value as { error?: string; message?: string } | undefined;
      if (details?.error === 'session not created' || /remote automation|enable/i.test(details?.message ?? '')) {
        throw new Error('앱의 Safari 자동화 설정에서 승인한 뒤 다시 실행해 주세요.');
      }
      throw new Error('Safari가 검사 명령을 완료하지 못했어요.');
    }
    return json.value;
  };
  try {
    let connected = false;
    for (let attempt = 0; attempt < 30 && !stopped; attempt++) {
      signal.throwIfAborted();
      try {
        const reply = await request('/status', 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(500)]));
        if (reply && typeof reply === 'object' && 'ready' in reply) { connected = true; break; }
      } catch { /* the local driver may not have opened its listener yet */ }
      await delay(120, undefined, { signal });
    }
    if (!connected) throw new Error('Safari 자동화에 연결하지 못했어요. 앱의 Safari 자동화 설정을 먼저 확인해 주세요.');
    return await safariSession(request, url, size, signal);
  } finally {
    if (!stopped) {
      child.kill();
      await Promise.race([ended, delay(1000)]);
      if (!stopped) child.kill('SIGKILL');
    }
  }
};

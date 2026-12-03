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
async function openSafariSession(request: Transport, signal: AbortSignal) {
  const opened = await request('/session', 'POST', { capabilities: { alwaysMatch: { browserName: 'safari' } } }, signal) as
    { sessionId?: unknown; capabilities?: { browserVersion?: unknown } };
  if (!opened || typeof opened.sessionId !== 'string' || !/^[\w-]{1,150}$/.test(opened.sessionId)) {
    throw new Error('Safari 자동화 세션을 시작하지 못했어요.');
  }
  const version = opened.capabilities?.browserVersion;
  return { base: '/session/' + opened.sessionId, version: typeof version === 'string' ? version.slice(0, 80) : undefined };
}

export async function checkSafariSession(request: Transport, signal: AbortSignal) {
  const { base, version } = await openSafariSession(request, signal);
  let closed = false;
  try {
    const handle = await request(base + '/window', 'GET', undefined, signal);
    if (typeof handle !== 'string' || !handle) throw new Error('Safari는 응답했지만 테스트 창을 확인하지 못했어요.');
  } finally {
    closed = await request(base, 'DELETE', undefined, AbortSignal.timeout(2500)).then(() => true, () => false);
  }
  return { version, closed };
}

export function classifySafariError(code: unknown, message: unknown) {
  const details = typeof message === 'string' ? message : '';
  if (/another (?:webdriver |automation )?session|session.{0,35}(?:in progress|already (?:in use|running|active|exists)|maximum)|only one.{0,30}session|다른.{0,12}세션/i.test(details)) {
    return { kind: 'busy', message: '다른 Safari 자동화 세션이 사용 중이에요. 해당 검사를 종료한 뒤 다시 확인해 주세요.' } as const;
  }
  if (/remote automation|원격 자동화/i.test(details) &&
      /enable|disabled|off|not (?:allowed|authorized|permitted)|allow remote automation|꺼져|허용/i.test(details)) {
    return { kind: 'permission', message: 'Safari 원격 자동화가 꺼져 있어요. 앱의 Safari 자동화 설정에서 승인해 주세요.' } as const;
  }
  if (code === 'session not created') return { kind: 'session', message: 'Safari가 테스트 세션을 만들지 못했어요. Safari가 열려 있는지 확인한 뒤 다시 연결해 보세요.' } as const;
  if (code === 'no such window') return { kind: 'window', message: 'Safari 테스트 창이 열리지 않았거나 닫혔어요.' } as const;
  return { kind: 'generic', message: 'Safari가 검사 명령을 완료하지 못했어요.' } as const;
}

export async function safariSession(request: Transport, url: string, size: Viewport, signal: AbortSignal): Promise<Snapshot> {
  const { base, version } = await openSafariSession(request, signal);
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
    return { ...observed, version: version ?? '버전 미확인', png };
  } finally {
    await request(base, 'DELETE', undefined, AbortSignal.timeout(2500)).catch(() => {});
  }
}
async function withSafariDriver<T>(signal: AbortSignal, run: (request: Transport) => Promise<T>): Promise<T> {
  if (process.platform !== 'darwin') throw new Error('실제 Safari 검사는 macOS에서만 가능해요.');
  const port = await localPort();
  const child = spawn('/usr/bin/safaridriver', ['--port', String(port)], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stopped = false;
  let exitCode: number | null | undefined;
  let spawnError: NodeJS.ErrnoException | undefined;
  let diagnostics = '';
  const collect = (chunk: Buffer) => { diagnostics = (diagnostics + chunk.toString()).slice(-4096); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const ended = new Promise<void>(resolve => {
    child.once('error', error => { spawnError = error; stopped = true; resolve(); });
    child.once('close', code => { exitCode = code; stopped = true; resolve(); });
  });
  const request: Transport = async (path, method, body, deadline) => {
    const result = await fetch('http://127.0.0.1:' + port + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error',
      headers: { 'content-type': 'application/json' }, signal: deadline
    });
    const json = await result.json() as { value?: unknown };
    if (!result.ok) {
      const details = json.value as { error?: string; message?: string } | undefined;
      throw new Error(classifySafariError(details?.error, details?.message).message);
    }
    return json.value;
  };
  try {
    let status: { ready: boolean; message?: string } | undefined;
    for (let attempt = 0; attempt < 30 && !stopped; attempt++) {
      signal.throwIfAborted();
      try {
        const reply = await request('/status', 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(500)]));
        if (reply && typeof reply === 'object' && 'ready' in reply && typeof reply.ready === 'boolean') {
          status = reply as { ready: boolean; message?: string };
          break;
        }
      } catch { /* the local driver may not have opened its listener yet */ }
      await delay(120, undefined, { signal });
    }
    if (!status) {
      const diagnosis = classifySafariError(undefined, diagnostics);
      if (diagnosis.kind === 'permission' || diagnosis.kind === 'busy') throw new Error(diagnosis.message);
      if (spawnError?.code === 'ENOENT') throw new Error('Safari 테스트 드라이버를 찾지 못했어요.');
      if (stopped) throw new Error('Safari 테스트 드라이버가 연결 전에 종료됐어요.' + (typeof exitCode === 'number' ? ' (종료 코드 ' + exitCode + ')' : ''));
      throw new Error('Safari 테스트 드라이버가 시간 안에 연결에 응답하지 않았어요.');
    }
    if (!status.ready) {
      const diagnosis = classifySafariError(undefined, status.message);
      if (diagnosis.kind === 'busy' || diagnosis.kind === 'permission') throw new Error(diagnosis.message);
      // A reachable driver is not a verified Safari connection. When /status
      // gives no specific reason, the new-session request can report one.
    }
    return await run(request);
  } finally {
    if (!stopped) {
      child.kill();
      await Promise.race([ended, delay(1000)]);
      if (!stopped) child.kill('SIGKILL');
    }
  }
}

export const captureSafari: CaptureRunner = (url, size, signal) =>
  withSafariDriver(signal, request => safariSession(request, url, size, signal));

export function verifySafariConnection(signal: AbortSignal) {
  return withSafariDriver(signal, request => checkSafariSession(request, signal));
}

import { spawn } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Readable, Writable } from 'node:stream';
import { pageProbe, readPageProbe, screenshotPNG } from './compare.ts';
import type { CaptureRunner } from './compare.ts';

type Reply = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
export class ChromePipe {
  #id = 0;
  #buffer: Buffer = Buffer.alloc(0);
  #closed = false;
  #pending = new Map<number, { resolve(value: Record<string, unknown>): void; reject(err: Error): void }>();
  constructor(read: Readable, privateWrite: Writable) {
    this.output = privateWrite;
    read.on('data', chunk => this.receive(Buffer.from(chunk)));
    read.on('end', () => this.close());
    read.on('error', () => this.close());
    privateWrite.on('error', () => this.close());
  }
  output: Writable;
  receive(chunk: Buffer) {
    if (this.#closed) return;
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    if (this.#buffer.length > 18_000_000) { this.close(); return; }
    for (let count = 0; count < 10000; count++) {
      const end = this.#buffer.indexOf(0);
      if (end < 0) return;
      const packet = this.#buffer.subarray(0, end);
      this.#buffer = this.#buffer.subarray(end + 1);
      try {
        const message = JSON.parse(packet.toString('utf8')) as Reply;
        const handle = message.id === undefined ? undefined : this.#pending.get(message.id);
        if (!handle || message.id === undefined) continue;
        this.#pending.delete(message.id);
        if (message.error) handle.reject(new Error('Chrome이 검사 명령을 완료하지 못했어요.'));
        else handle.resolve(message.result ?? {});
      } catch { this.close(); return; }
    }
  }
  send(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal, sessionId?: string) {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      if (this.#closed || signal?.aborted) { reject(new Error('Chrome 검사 연결이 종료됐어요.')); return; }
      const id = ++this.#id;
      const abort = () => {
        this.#pending.delete(id);
        reject(new Error('Chrome 응답 시간이 초과되었거나 검사가 취소됐어요.'));
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.#pending.set(id, {
        resolve: value => { signal?.removeEventListener('abort', abort); resolve(value); },
        reject: error => { signal?.removeEventListener('abort', abort); reject(error); }
      });
      this.output.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  close() {
    this.#closed = true;
    for (const request of this.#pending.values()) request.reject(new Error('Chrome 검사 연결이 종료됐어요.'));
    this.#pending.clear();
  }
}

export const captureChrome: CaptureRunner = async (url, size, signal) => {
  const candidates = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
    : [];
  const installed = await Promise.all(candidates.map(async file => { try { await access(file); return file; } catch { return undefined; } }));
  const executable = installed.find(Boolean);
  if (!executable) throw new Error('이 맥에 Google Chrome이 설치되어 있지 않아요.');
  const profile = await mkdtemp(join(tmpdir(), 'pane-workbench-chrome-'));
  try {
    const driver = spawn(executable, [
      '--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--user-data-dir=' + profile
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const pipe = new ChromePipe(driver.stdio[4] as Readable, driver.stdio[3] as Writable);
    let exited = false;
    const exit = new Promise<void>(resolve => {
      driver.once('error', () => { exited = true; pipe.close(); resolve(); });
      driver.once('exit', () => { exited = true; pipe.close(); resolve(); });
    });
    try {
      const version = await pipe.send('Browser.getVersion', {}, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
      if (typeof version.product !== 'string' || !/^(?:Chrome|HeadlessChrome)\//.test(version.product)) throw new Error('실제 Google Chrome 버전을 확인하지 못했어요.');
      const { targetId } = await pipe.send('Target.createTarget', { url: 'about:blank' }, signal);
      const { sessionId } = await pipe.send('Target.attachToTarget', { targetId, flatten: true }, signal);
      if (typeof sessionId !== 'string') throw new Error('Chrome 테스트 탭을 열지 못했어요.');
      const send = (method: string, params?: Record<string, unknown>) => pipe.send(method, params, signal, sessionId);
      await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
      const navigation = await send('Page.navigate', { url });
      if (navigation.errorText) throw new Error('Chrome에서 이 주소를 열지 못했어요.');
      let observed: ReturnType<typeof readPageProbe> | undefined;
      for (let attempt = 0; attempt < 60 && !observed; attempt++) {
        signal.throwIfAborted();
        const { result } = await send('Runtime.evaluate', { expression: pageProbe, returnByValue: true });
        try {
          const measurement = readPageProbe((result as { value?: unknown } | undefined)?.value);
          if (measurement.ready) observed = measurement;
        } catch { /* navigation may still be in the previous context */ }
        if (!observed) await delay(200, undefined, { signal });
      }
      if (!observed) throw new Error('Chrome에서 페이지가 준비되지 않았어요.');
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      return { version: version.product.split('/')[1], size: observed.size, features: observed.features, png: screenshotPNG(shot.data) };
    } finally {
      pipe.close();
      if (!exited) {
        driver.kill();
        await Promise.race([exit, delay(1500)]);
        if (!exited) { driver.kill('SIGKILL'); await Promise.race([exit, delay(1000)]); }
      }
    }
  } finally { await rm(profile, { recursive: true, force: true }).catch(() => {}); }
};

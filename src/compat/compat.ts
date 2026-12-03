import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const choices = ['chromium', 'firefox', 'webkit', 'chrome', 'chrome-binary'] as const;
export type Engine = typeof choices[number];

type Options = {
  engines: Engine[];
  fixture?: string;
  chromeExecutable?: string;
  json: boolean;
  help: boolean;
};

const usage = `Pane Workbench · 브라우저 기능 비교

pnpm compat [--engines chromium,firefox,webkit] [--fixture ./src/compat/probe.html] [--json]
pnpm compat --engines chromium,chrome
pnpm compat --engines chromium,chrome-binary --chrome-executable "/절대/경로/Chrome"

Playwright와 원하는 브라우저를 먼저 설치해야 합니다. 자동으로 다운로드하지 않습니다.
chrome은 설치된 Chrome, chrome-binary는 직접 제공한 Chromium 계열 테스트 바이너리를 실행합니다.
fixture는 신뢰할 수 있는 로컬 HTML 하나와 인라인 스크립트만 사용합니다. 외부 요청은 차단됩니다.
WebKit 결과는 Safari 또는 iOS 실기기 결과가 아닙니다.`;

export function parseOptions(args: string[]): Options {
  const result: Options = { engines: ['chromium', 'firefox', 'webkit'], json: false, help: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') { result.help = true; continue; }
    if (arg === '--json') { result.json = true; continue; }
    if (!['--engines', '--fixture', '--chrome-executable'].includes(arg)) {
      throw new Error('알 수 없는 옵션: ' + arg);
    }
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(arg + ' 값을 입력해 주세요.');
    if (arg === '--fixture') result.fixture = value;
    else if (arg === '--chrome-executable') result.chromeExecutable = value;
    else {
      const engines = [...new Set(value.split(',').map(item => item.trim()))];
      if (!engines.every(engine => choices.includes(engine as Engine))) {
        throw new Error('지원 엔진: ' + choices.join(', '));
      }
      result.engines = engines as Engine[];
    }
  }
  if (!result.help && result.engines.includes('chrome-binary') !== Boolean(result.chromeExecutable)) {
    throw new Error('chrome-binary와 --chrome-executable을 함께 사용해 주세요.');
  }
  if (result.chromeExecutable && !isAbsolute(result.chromeExecutable)) {
    throw new Error('--chrome-executable에는 테스트용 실행 파일의 절대 경로를 입력해 주세요.');
  }
  return result;
}

const probe = `(function () {
  var css = function (a, b) {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
    return b ? CSS.supports(a, b) : CSS.supports(a);
  };
  return {
    'Array.prototype.toSorted': typeof Array.prototype.toSorted === 'function',
    'Array.fromAsync': typeof Array.fromAsync === 'function',
    'Object.groupBy': typeof Object.groupBy === 'function',
    'Promise.withResolvers': typeof Promise.withResolvers === 'function',
    'URL.canParse': typeof URL.canParse === 'function',
    'Temporal': typeof Temporal !== 'undefined',
    'crypto.randomUUID': typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function',
    'Popover API': typeof HTMLElement.prototype.showPopover === 'function',
    'CSS :has()': css('selector(:has(*))'),
    'CSS subgrid': css('grid-template-columns', 'subgrid'),
    'CSS container queries': css('container-type', 'inline-size'),
    'CSS view timelines': css('animation-timeline', 'view()'),
    'CSS view transitions': typeof document.startViewTransition === 'function',
    'CSS @starting-style': typeof CSSStartingStyleRule !== 'undefined'
  };
})()`;

const baseHTML = '<!doctype html><meta charset="utf-8"><title>Pane Workbench Compatibility</title>';
const virtualOrigin = 'http://localhost:49999';
const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

type Capabilities = Record<string, boolean>;
type LaunchOptions = { timeout: number; headless: boolean; channel?: string; executablePath?: string; chromiumSandbox?: boolean };
type Request = { url(): string; isNavigationRequest(): boolean; resourceType(): string; method(): string };
type Route = {
  request(): Request;
  abort(): Promise<void>;
  fulfill(options: { status: number; contentType: string; headers: Record<string, string>; body: string }): Promise<void>;
};
type Page = {
  on(event: 'pageerror', listener: (error: Error) => void): void;
  goto(url: string, options: { waitUntil: 'load'; timeout: number }): Promise<unknown>;
  evaluate<T>(expression: string): Promise<T>;
};
type Browser = {
  newContext(options: { serviceWorkers: 'block' }): Promise<{
    newPage(): Promise<Page>;
    route(pattern: string, handler: (route: Route) => Promise<void>): Promise<void>;
  }>;
  version(): string;
  close(): Promise<void>;
};
type BrowserType = { launch(options: LaunchOptions): Promise<Browser> };
type Playwright = Record<'chromium' | 'firefox' | 'webkit', BrowserType>;

function targetFor(playwright: Playwright, engine: Engine, chromeExecutable?: string) {
  const policy = { timeout: 15000, headless: true };
  if (engine === 'chrome') return { type: playwright.chromium, options: { ...policy, channel: 'chrome', chromiumSandbox: true } };
  if (engine === 'chrome-binary') return { type: playwright.chromium, options: { ...policy, executablePath: chromeExecutable, chromiumSandbox: true } };
  if (engine === 'chromium') return { type: playwright.chromium, options: { ...policy, chromiumSandbox: true } };
  return { type: playwright[engine], options: policy };
}

export async function inspect(type: BrowserType, options: Parameters<BrowserType['launch']>[0], fixture?: string) {
  const browser = await type.launch(options);
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const pages = new Map<string, string>([[virtualOrigin + '/baseline', baseHTML]]);
    if (fixture !== undefined) pages.set(virtualOrigin + '/fixture', fixture);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request();
      const body = pages.get(request.url());
      if (!request.isNavigationRequest() || request.resourceType() !== 'document' || request.method() !== 'GET' || body === undefined) {
        await route.abort();
        return;
      }
      pages.delete(request.url()); // Only the first navigation to each fixture is intended.
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        headers: { 'content-security-policy': csp, 'cache-control': 'no-store' },
        body
      });
    });
    await page.goto(virtualOrigin + '/baseline', { waitUntil: 'load', timeout: 10000 });
    const baseline = await page.evaluate<Capabilities>(probe);
    let withFixture: Capabilities | undefined;
    if (fixture !== undefined) {
      await page.goto(virtualOrigin + '/fixture', { waitUntil: 'load', timeout: 10000 });
      withFixture = await page.evaluate<Capabilities>(probe);
    }
    return { version: browser.version(), baseline, withFixture, pageErrors };
  } finally {
    await browser.close();
  }
}

async function main(args: string[]) {
  const options = parseOptions(args);
  if (options.help) { console.log(usage); return; }
  if (options.chromeExecutable) await access(options.chromeExecutable, constants.X_OK);
  const fixture = options.fixture ? await readFile(options.fixture, 'utf8') : undefined;
  const moduleName = 'playwright'; // Optional; the ordinary Electron app does not need this package.
  const playwright: Playwright = await import(moduleName).catch((error: unknown) => {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND') {
      throw new Error('Playwright가 필요해요. 프로젝트에서 pnpm add -D playwright 후 pnpm exec playwright install chromium firefox webkit을 실행해 주세요.');
    }
    throw error;
  });
  const reports = [];
  for (const engine of options.engines) {
    const target = targetFor(playwright, engine, options.chromeExecutable);
    try {
      const result = await inspect(target.type, target.options, fixture);
      reports.push({ engine, ...result });
      if (result.pageErrors.length) process.exitCode = 1;
    } catch (error) {
      reports.push({ engine, error: error instanceof Error ? error.message : String(error) });
      process.exitCode = 1;
    }
  }
  if (options.json) {
    console.log(JSON.stringify(reports, null, 2));
    return;
  }
  for (const report of reports) {
    if ('error' in report) {
      console.error(report.engine + ': 실행하지 못했어요. ' + report.error);
      continue;
    }
    console.log('\n' + report.engine + ' ' + report.version);
    console.table(Object.fromEntries(Object.entries(report.baseline).map(([feature, baseline]) => [
      feature, report.withFixture ? { baseline, fixture: report.withFixture[feature] } : { baseline }
    ])));
    for (const error of report.pageErrors) console.error('fixture 페이지 오류: ' + error);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}

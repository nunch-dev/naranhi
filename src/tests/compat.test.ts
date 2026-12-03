import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect, parseOptions } from '../compat/compat.ts';

test('compat defaults to real Playwright engines', () => {
  assert.deepEqual(parseOptions([]).engines, ['chromium', 'firefox', 'webkit']);
  assert.deepEqual(parseOptions(['--engines', 'webkit, chromium,webkit', '--json']), {
    engines: ['webkit', 'chromium'], json: true, help: false
  });
});
test('compat only allows opted-in absolute Chrome test binary paths', () => {
  assert.throws(() => parseOptions(['--engines', 'chrome-binary']), /함께/);
  assert.throws(() => parseOptions(['--chrome-executable', '/tmp/chrome']), /함께/);
  assert.throws(() => parseOptions(['--engines', 'chrome-binary', '--chrome-executable', 'relative']), /절대/);
  assert.equal(parseOptions(['--engines', 'chrome-binary', '--chrome-executable', '/tmp/chrome']).chromeExecutable, '/tmp/chrome');
});
test('compat accepts only configured engines and local file option', () => {
  assert.throws(() => parseOptions(['--engines', 'safari17']), /지원 엔진/);
  assert.throws(() => parseOptions(['--url', 'https://example.com']), /알 수 없는/);
  assert.throws(() => parseOptions(['--fixture', '--json']), /값을 입력/);
  assert.equal(parseOptions(['--fixture', './fixture.html']).fixture, './fixture.html');
});

test('compat uses the actual launch version and isolates fixture requests', async () => {
  const accepted: string[] = [];
  const blocked: string[] = [];
  let closeCount = 0;
  let active = '';
  type Route = {
    request(): { url(): string; isNavigationRequest(): boolean; resourceType(): string; method(): string };
    abort(): Promise<void>;
    fulfill(options: { body: string; headers: Record<string, string> }): Promise<void>;
  };
  let handler: (route: Route) => Promise<void>;
  const routeFor = (url: string): Route => ({
    request: () => ({ url: () => url, isNavigationRequest: () => true, resourceType: () => 'document', method: () => 'GET' }),
    async abort() { blocked.push(url); },
    async fulfill(options) {
      accepted.push(options.body);
      assert.match(options.headers['content-security-policy'], /default-src 'none'/);
    }
  });
  const result = await inspect({
    async launch(options) {
      assert.equal(options.chromiumSandbox, true);
      return {
        version: () => '123.4.5.6',
        async close() { closeCount++; },
        async newContext(options) {
          assert.equal(options.serviceWorkers, 'block');
          return {
            async route(_pattern, callback) { handler = callback; },
            async newPage() {
              return {
                on() {},
                async goto(url) { active = url; await handler(routeFor(url)); await handler(routeFor('https://example.com/')); },
                async evaluate<T>() { return { polyfill: active.endsWith('/fixture') } as T; }
              };
            }
          };
        }
      };
    }
  }, { timeout: 15000, headless: true, chromiumSandbox: true }, '<script>/* demo */</script>');
  assert.equal(result.version, '123.4.5.6');
  assert.deepEqual(result.baseline, { polyfill: false });
  assert.deepEqual(result.withFixture, { polyfill: true });
  assert.equal(accepted.length, 2);
  assert.equal(blocked.length, 2);
  assert.equal(closeCount, 1);
});

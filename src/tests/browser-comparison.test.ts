import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { comparisonInput, correctedWindow, readPageProbe, runComparison, screenshotPNG } from '../compat/compare.ts';
import { ChromePipe } from '../compat/chrome.ts';
import { checkSafariSession, classifySafariError, safariSession } from '../compat/safari.ts';

const png = 'iVBORw0KGgoA';
const site = 'https://example.org/';
const mobile = { width: 390, height: 844 };
test('comparison accepts HTTP(S) addresses and only explicit supported viewport presets', () => {
  assert.deepEqual(comparisonInput(site, 'mobile'), { url: site, size: mobile });
  assert.throws(() => comparisonInput(site, 'free-form'));
  assert.throws(() => comparisonInput('file:///tmp/secret', 'mobile'));
  assert.throws(() => readPageProbe({ width: 390, height: 844, href: 'about:blank' }));
  assert.throws(() => screenshotPNG('not-png'));
  assert.deepEqual(correctedWindow({ width: 700, height: 900 }, { width: 700, height: 810 }, mobile), { width: 390, height: 934 });
});
test('Chrome pipe sends NUL-delimited requests and handles split frames and closing', async () => {
  const incoming = new PassThrough(), outgoing = new PassThrough();
  const pipe = new ChromePipe(incoming, outgoing);
  let written = '';
  outgoing.on('data', (data: Buffer) => { written += data.toString(); });
  const task = pipe.send('Browser.getVersion');
  const request = JSON.parse(written.slice(0, -1));
  assert.equal(written.at(-1), '\0');
  assert.equal(request.method, 'Browser.getVersion');
  incoming.write('{"method":"Page.event"}\0{"id":' + request.id);
  incoming.write(',"result":{"product":"Chrome/156.0"}}\0');
  assert.deepEqual(await task, { product: 'Chrome/156.0' });
  const pending = pipe.send('Page.captureScreenshot');
  pipe.close();
  await assert.rejects(pending, /종료/);
});
test('Safari reports actual CSS dimensions when a mobile-size window request is clamped', async () => {
  let resize = 0;
  const calls: Array<[string,string]> = [];
  const result = await safariSession(async (path, method, body) => {
    calls.push([method, path]);
    if (path === '/session') return { sessionId: 'test-id', capabilities: { browserVersion: '27.0' } };
    if (path.endsWith('/execute/sync')) return { width: 550, height: 844, href: site, ready: 'complete', features: { 'CSS :has()': true } };
    if (path.endsWith('/window/rect') && method === 'GET') return { width: 550, height: 920 };
    if (path.endsWith('/window/rect')) { resize++; assert.deepEqual(body, { width: 390, height: 920 }); }
    if (path.endsWith('/screenshot')) return png;
  }, site, mobile, new AbortController().signal);
  assert.equal(resize, 1);
  assert.equal(result.version, '27.0');
  assert.deepEqual(result.size, { width: 550, height: 844 });
  assert.deepEqual(calls.at(-1), ['DELETE', '/session/test-id']);
});
test('a failed Safari navigation still cleans up its automation session', async () => {
  let closed = false;
  await assert.rejects(safariSession(async (path, method) => {
    if (path === '/session') return { sessionId: 'test-id' };
    if (path.endsWith('/url')) throw new Error('failed navigation');
    if (method === 'DELETE') closed = true;
  }, site, mobile, new AbortController().signal), /failed navigation/);
  assert.ok(closed);
});
test('a failed browser does not hide the other result or substitute a different engine', async () => {
  const result = await runComparison(site, mobile, {
    Chrome: async () => ({ version: '156.0', size: mobile, png, features: { example: true } }),
    Safari: async () => { throw new Error('automation off'); },
  }, new AbortController().signal);
  assert.deepEqual(result.map(item => [item.browser, item.ok]), [['Chrome', true], ['Safari', false]]);
  assert.deepEqual(result[1], { browser: 'Safari', ok: false, reason: 'automation off' });
});


test('standalone Safari verification checks a window with no page navigation and cleans up', async () => {
  const calls: Array<[string, string]> = [];
  const result = await checkSafariSession(async (path, method) => {
    calls.push([method, path]);
    if (path === '/session') return { sessionId: 'test-id', capabilities: { browserVersion: '26.6.2' } };
    if (path.endsWith('/window')) return 'safari-window';
  }, new AbortController().signal);
  assert.deepEqual(result, { version: '26.6.2', closed: true });
  assert.deepEqual(calls, [['POST','/session'], ['GET','/session/test-id/window'], ['DELETE','/session/test-id']]);
});

test('Safari startup readiness alone is not a connection, and an absent window still gets cleaned up', async () => {
  let closed = false;
  await assert.rejects(checkSafariSession(async (path, method) => {
    if (path === '/session') return { sessionId: 'test-id' };
    if (method === 'DELETE') closed = true;
  }, new AbortController().signal), /테스트 창을 확인하지 못했어요/);
  assert.ok(closed);
});

test('Safari differentiates permission denial, occupied session, generic startup and missing window', () => {
  assert.equal(classifySafariError('session not created','You must enable Allow Remote Automation.').kind, 'permission');
  assert.equal(classifySafariError('session not created','Another automation session is already in progress.').kind, 'busy');
  assert.equal(classifySafariError('session not created','Could not connect to Safari.').kind, 'session');
  assert.equal(classifySafariError('no such window','Window not found.').kind, 'window');
  assert.doesNotMatch(classifySafariError('session not created','Could not connect to Safari.').message, /승인/);
});

test('an unconfirmed Safari window cleanup is not reported as closed', async () => {
  const result = await checkSafariSession(async (path, method) => {
    if (path === '/session') return { sessionId: 'test-id' };
    if (path.endsWith('/window')) return 'safari-window';
    if (method === 'DELETE') throw new Error('driver already exited');
  }, new AbortController().signal);
  assert.deepEqual(result, { version: undefined, closed: false });
});

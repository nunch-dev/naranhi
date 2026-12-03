import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webURL, partition, layout, responsiveMetrics, safeNavigation } from './model.ts';

test('hostnames, IDNs, custom ports and loopback are accepted', () => {
  assert.equal(webURL('example.com/path'), 'https://example.com/path');
  assert.equal(webURL('http://devbox:8080'), 'http://devbox:8080/');
  assert.equal(webURL('localhost:5173'), 'http://localhost:5173/');
  assert.equal(webURL('[::1]:5173'), 'http://[::1]:5173/');
  assert.equal(webURL('preview.example:8443'), 'https://preview.example:8443/');
  assert.match(webURL('예시.kr'), /^https:\/\/xn--/);
});
test('non-web schemes and URL credentials are rejected', () => {
  for (const value of ['', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,test', '//example.com', 'https://u:p@example.com', 'https://a b.com', 'https:\\example.com']) {
    assert.throws(() => webURL(value), value);
  }
  assert.equal(safeNavigation('https://example.com'), true);
  assert.equal(safeNavigation('example.com'), false);
});
test('profiles isolate named storage; guest has no disk partition', () => {
  assert.notEqual(partition('a'), partition('b'));
  assert.match(partition('shared'), /^persist:/);
  assert.doesNotMatch(partition('guest'), /^persist:/);
});
test('layout is disjoint and retains CSS breakpoint widths', () => {
  for (const size of [900, 1200, 1800]) {
    const panes = layout(size, 780, 'responsive');
    assert.deepEqual(panes.map(p => p.target), [360, 768, 1440]);
    for (let i = 1; i < panes.length; i++) assert.equal(panes[i].bounds.x - panes[i-1].bounds.x - panes[i-1].bounds.width, 12);
    assert.equal(panes[2].bounds.x + panes[2].bounds.width, size - 16);
  }
});

test('loopback fixture serves distinct simulated roles and logout', async () => {
  const { startDemo } = await import('./demo.ts');
  const server = await startDemo();
  try {
    const blank = await fetch(server.url);
    assert.match(await blank.text(), /로그인 안 됨/);
    const login = await fetch(new URL('/staff', server.url), { method: 'POST', redirect: 'manual' });
    assert.equal(login.status, 303);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.equal(cookie, 'pane_role=staff');
    const staff = await fetch(server.url, { headers: { cookie: cookie! } });
    assert.match(await staff.text(), /내가 작성한 문서만 표시/);
    const logout = await fetch(new URL('/logout', server.url), { method: 'POST', redirect: 'manual' });
    assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
  } finally { server.close(); }
});


test('responsive emulation waits for a rendered document and valid bounds', () => {
  const { bounds, target, scale } = layout(1200, 780, 'responsive')[0];
  assert.equal(responsiveMetrics(false, bounds, target, scale), null);
  assert.equal(responsiveMetrics(true, { ...bounds, height: 0 }, target, scale), null);
  assert.equal(responsiveMetrics(true, bounds, target, 0), null);
  const applied = responsiveMetrics(true, bounds, target, scale);
  assert.equal(applied?.params.viewSize.width, 360);
  assert.equal(applied?.params.scale, scale);
});

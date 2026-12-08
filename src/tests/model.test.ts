import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  webURL,
  partition,
  layout,
  paneGrid,
  responsiveMetrics,
  safeNavigation,
} from '../shared/model.ts';

test('hostnames, IDNs, custom ports and loopback are accepted', () => {
  assert.equal(webURL('example.com/path'), 'https://example.com/path');
  assert.equal(webURL('http://devbox:8080'), 'http://devbox:8080/');
  assert.equal(webURL('localhost:5173'), 'http://localhost:5173/');
  assert.equal(webURL('[::1]:5173'), 'http://[::1]:5173/');
  assert.equal(webURL('preview.example:8443'), 'https://preview.example:8443/');
  assert.match(webURL('예시.kr'), /^https:\/\/xn--/);
});
test('non-web schemes and URL credentials are rejected', () => {
  for (const value of [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,test',
    '//example.com',
    'https://u:p@example.com',
    'https://a b.com',
    'https:\\example.com',
  ]) {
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
test('up to eight panes stay inside the window and never overlap', () => {
  for (const [width, height] of [
    [850, 550],
    [1200, 780],
    [1800, 1000],
  ]) {
    for (let count = 1; count <= 8; count++) {
      const panes = layout(width, height, count);
      assert.equal(panes.length, count);
      assert.equal(new Set(panes.map(p => p.y)).size, count <= 4 ? 1 : 2);
      for (let i = 0; i < panes.length; i++) {
        const a = panes[i];
        assert.ok(a.width > 0 && a.height > 0);
        assert.ok(a.x >= paneGrid.edge && a.x + a.width <= width - paneGrid.edge);
        assert.ok(
          a.y >= paneGrid.top + paneGrid.toolsHeight && a.y + a.height <= height - paneGrid.edge,
        );
        for (const b of panes.slice(i + 1)) {
          assert.ok(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              a.y + a.height <= b.y ||
              b.y + b.height <= a.y,
          );
        }
      }
    }
  }
});

test('loopback fixture serves distinct simulated roles and logout', async () => {
  const { startDemo } = await import('../verify/demo.ts');
  const server = await startDemo();
  try {
    const blank = await fetch(server.url);
    assert.match(await blank.text(), /로그인 안 됨/);
    const login = await fetch(new URL('/staff', server.url), {
      method: 'POST',
      redirect: 'manual',
    });
    assert.equal(login.status, 303);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.equal(cookie, 'pane_role=staff');
    const staff = await fetch(server.url, { headers: { cookie } });
    assert.match(await staff.text(), /내가 작성한 문서만 표시/);
    const logout = await fetch(new URL('/logout', server.url), {
      method: 'POST',
      redirect: 'manual',
    });
    assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
  } finally {
    server.close();
  }
});

test('responsive metrics wait for rendering and fit without changing CSS dimensions', () => {
  const pane = layout(1200, 780, 8)[0];
  const phone = { width: 360, height: 800, dpr: 3 };
  assert.equal(responsiveMetrics(false, pane, phone, true), null);
  assert.equal(responsiveMetrics(true, { ...pane, height: 0 }, phone, true), null);
  const applied = responsiveMetrics(true, pane, phone, true)!;
  assert.deepEqual(
    [
      applied.params.width,
      applied.params.height,
      applied.params.screenWidth,
      applied.params.screenHeight,
    ],
    [360, 800, 360, 800],
  );
  assert.equal(applied.params.deviceScaleFactor, 3);
  assert.equal(applied.params.mobile, true);
  assert.ok(
    applied.params.scale * 360 <= pane.width + 1e-9 &&
      applied.params.scale * 800 <= pane.height + 1e-9,
  );
});

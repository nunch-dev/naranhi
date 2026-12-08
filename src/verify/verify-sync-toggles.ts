import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import type { WebContents } from 'electron';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const describePage = (p: WebContents) =>
  p.executeJavaScript(
    `({url:location.href,focus:document.activeElement?.id,clicks:window.qaSyncClicks,value:document.querySelector('#sample-search')?.value,scroll:scrollY})`,
  );

export async function verifySyncToggles(
  shell: WebContents,
  source: WebContents,
  peer: WebContents,
) {
  const until = async (page: WebContents, expression: string, message: string) => {
    for (let i = 0; i < 100; i++) {
      if (await page.executeJavaScript(expression)) return;
      await wait(25);
    }
    assert.fail(
      `${message}: ${JSON.stringify(await Promise.all([describePage(source), describePage(peer)]))}`,
    );
  };
  const toggle = async (kind: string, enabled: boolean) => {
    const el = `document.querySelector('[data-sync-kind="${kind}"]')`;
    await shell.executeJavaScript(`${el}.click()`);
    await until(
      shell,
      `${el}.getAttribute('aria-pressed') === '${enabled}'`,
      `Toggle ${kind} must reflect saved state`,
    );
  };
  await until(
    shell,
    `document.querySelectorAll('[data-sync-kind][aria-pressed="true"]').length === 4`,
    'Default responsive toolbar must select all four actions',
  );
  const field = `document.querySelector('#sample-search')`;
  const button = `document.querySelector('#sample-preview')`;
  const type = async (text: string) => {
    source.focus();
    await source.executeJavaScript(`${field}.focus(); ${field}.select()`);
    await source.insertText(text);
  };
  const press = async () => {
    source.focus();
    for (const eventType of ['mousePressed', 'mouseReleased']) {
      await source.debugger.sendCommand('Input.dispatchMouseEvent', {
        type: eventType,
        x: 12,
        y: 12,
        button: 'left',
        clickCount: 1,
      });
    }
  };
  await Promise.all(
    [source, peer].map(page =>
      page.executeJavaScript(`
    document.body.style.minHeight='6000px'; window.qaSyncClicks=0;
    // 모든 미리보기 배율과 스크롤 오프셋에서 테스트 대상이 포인터 아래에 위치하도록 유지합니다.
    ${button}.style.cssText='position:fixed;top:0;left:0;margin:0;width:96px;height:64px;z-index:100';
    ${button}.addEventListener('click', () => {window.qaSyncClicks++});
  `),
    ),
  );
  await type('shared');
  await until(peer, `${field}.value === 'shared'`, 'Trusted input must replay by default');
  await toggle('input', false);
  await type('private');
  await press();
  await until(peer, `window.qaSyncClicks === 1`, 'Click must still replay when input is off');
  assert.equal(await peer.executeJavaScript(`${field}.value`), 'shared');
  await toggle('click', false);
  await toggle('input', true);
  await press();
  await type('shared again');
  await until(
    peer,
    `${field}.value === 'shared again'`,
    'Input must still replay when click is off',
  );
  assert.equal(await peer.executeJavaScript('window.qaSyncClicks'), 1);
  await toggle('click', true);
  await toggle('scroll', false);
  if (process.env.PANE_QA_SYNC_PNG) {
    const rect = await shell.executeJavaScript(`(() => {
      const {y,height}=document.querySelector('[data-sync-kind]').getBoundingClientRect();
      return {x:0,y:Math.max(0,Math.floor(y-6)),width:innerWidth,height:Math.ceil(height+12)};
    })()`);
    await writeFile(process.env.PANE_QA_SYNC_PNG, (await shell.capturePage(rect)).toPNG());
  }
  const original = await peer.executeJavaScript('scrollY');
  await source.executeJavaScript('scrollTo(0, 2800)');
  await wait(180);
  assert.equal(await peer.executeJavaScript('scrollY'), original);
  await toggle('scroll', true);
  await source.executeJavaScript('scrollTo(0, 1600)');
  await until(
    peer,
    `Math.abs(scrollY-${original}) > 100`,
    'Scroll must resume without reloading the page',
  );
  await toggle('navigation', false);
  const initial = source.getURL();
  await source.executeJavaScript(`history.pushState({},'', '?sync=off')`);
  await wait(500);
  assert.equal(peer.getURL(), initial);
  await toggle('navigation', true);
  await source.executeJavaScript(`history.pushState({},'', '?sync=on')`);
  await until(
    peer,
    `location.search === '?sync=on'`,
    'Navigation must resume for subsequent routes',
  );
}

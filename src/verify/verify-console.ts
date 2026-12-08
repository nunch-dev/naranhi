import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import type { WebContents, WebContentsView, View } from 'electron';
import { paneGrid } from '../shared/model.ts';

type Frame = { id: string; view: WebContentsView; clip: View };

async function until(check: () => Promise<boolean>, description: string) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(description);
}

// 데스크톱 픽스처의 실제 폴더블 프레임 두 개를 인자로 받아 호출됩니다.
export async function verifyConsole(shell: WebContents, folded: Frame, unfolded: Frame) {
  const ui = (js: string) => shell.executeJavaScript(js);
  const click = (id: string) => ui(`document.querySelector(${JSON.stringify(id)}).click()`);
  const select = (id: string, value: string) =>
    ui(`(() => {
    const el = document.querySelector(${JSON.stringify(id)});
    el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  const rows = `Array.from(document.querySelectorAll('[data-console-id]'))`;
  await ui(`window.pane.command('console-clear')`);
  await folded.view.webContents.executeJavaScript(`console.error('QA-fold-only')`);
  await unfolded.view.webContents.executeJavaScript(`console.warn('QA-open-warning')`);
  await until(
    () => ui(`document.querySelector('#console-error-count')?.textContent.trim() === '오류 1'`),
    'Closed console must count the error',
  );
  assert.equal(
    await ui(`document.querySelector('#console-toggle').getAttribute('aria-expanded')`),
    'false',
  );
  const geom = () =>
    ui(`(() => {
    const {top,bottom,height} = document.querySelector('#console-panel').getBoundingClientRect();
    return { top, height, bottomGap:innerHeight-bottom };
  })()`);
  const capture = async (file: string) => {
    const rect = await ui(
      `(() => { const {x,y,width,height} = document.querySelector('#console-panel').getBoundingClientRect(); return {x,y,width,height}; })()`,
    );
    await writeFile(file, (await shell.capturePage(rect)).toPNG());
  };
  const image = process.env.PANE_QA_CONSOLE_PNG;
  assert.equal((await geom()).height, paneGrid.consoleBarHeight);
  assert.equal((await geom()).bottomGap, 0);
  if (image) await capture(image + '.collapsed.png');
  await click('#console-toggle');
  await until(
    () =>
      ui(
        `${rows}.some(r => r.textContent.includes('QA-open-warning') && r.textContent.includes('펼침'))`,
      ),
    'Open fold label missing',
  );
  assert.equal((await geom()).height, paneGrid.consoleDockHeight);
  assert.ok(
    await ui(
      `${rows}.every(row => row.querySelector('button').getBoundingClientRect().right <= document.querySelector('#console-panel').getBoundingClientRect().right - 8)`,
    ),
    'Row action must fit inside the dock with space at the right edge',
  );
  if (image) {
    const theme = await ui(`document.documentElement.dataset.themeMode`);
    for (const choice of ['light', 'dark']) {
      await ui(`window.pane.command('theme', '${choice}')`);
      await until(
        () => ui(`document.documentElement.dataset.theme === '${choice}'`),
        'Requested theme must render',
      );
      await ui(`new Promise(resolve => requestAnimationFrame(() => {
        Promise.allSettled(document.querySelector('#console-panel').getAnimations({subtree:true}).map(a => a.finished)).then(() => requestAnimationFrame(() => resolve(true)));
      }))`);
      await capture(choice === 'light' ? image : image + '.dark.png');
    }
    await ui(`window.pane.command('theme', ${JSON.stringify(theme)})`);
  }
  const search = (text: string) =>
    ui(`(() => {
    const el = document.querySelector('#console-search');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await search('FOLD-ONLY');
  await until(
    () => ui(`${rows}.length === 1 && ${rows}[0].textContent.includes('QA-fold-only')`),
    'Search must filter the retained logs case-insensitively',
  );
  await search('');
  await select('#console-level', 'error');
  await select('#console-frame', folded.id);
  await until(
    () =>
      ui(
        `${rows}.length === 1 && ${rows}[0].textContent.includes('QA-fold-only') && ${rows}[0].textContent.includes('접힘')`,
      ),
    'Intersected filters must show only the folded frame error',
  );
  await select('#console-frame', unfolded.id);
  assert.equal(await ui(`${rows}.length`), 0);
  await select('#console-frame', folded.id);
  await click('[data-console-id] button');
  await until(
    async () => !!folded.view.webContents.devToolsWebContents,
    'Row must bind a frontend to the frame that emitted the error',
  );
  assert.ok(!unfolded.view.webContents.devToolsWebContents);
  await until(
    async () => folded.view.webContents.isDevToolsOpened(),
    'Detached DevTools window must open for the chosen frame',
  );
  assert.equal((await geom()).height, paneGrid.consoleDockHeight);
  assert.equal(await ui(`document.querySelector('#console-level').value`), 'error');
  const frontend = folded.view.webContents.devToolsWebContents;
  assert.ok(frontend);
  await until(
    () => frontend.executeJavaScript(`!!document.querySelector('.inspector-view, .root-view')`),
    'Chromium inspector must render',
  );
  // 호스트의 에뮬레이션 디버거가 아니라 분리된 개발자 도구 프론트엔드의 자체 타깃을 제어합니다.
  // 검증 모드에서는 로컬 데스크톱 픽스처만 로드됩니다.
  const editResult = await frontend.executeJavaScript(`(async () => {
    const SDK = await import(new URL('core/sdk/sdk.js', location.href).href);
    const target = SDK.TargetManager.TargetManager.instance().primaryPageTarget();
    const page = target.pageAgent(), css = target.cssAgent(), dom = target.domAgent();
    const {frameTree} = await page.invoke_getFrameTree();
    const {root} = await dom.invoke_getDocument({});
    const {nodeId} = await dom.invoke_querySelector({nodeId: root.nodeId, selector: '#role'});
    const {styleSheetId} = await css.invoke_createStyleSheet({frameId: frameTree.frame.id});
    const changed = await css.invoke_setStyleSheetText({styleSheetId, text:'#role { --pane-qa-marker: selected; }'});
    const storage = target.domstorageAgent();
    const written = await storage.invoke_setDOMStorageItem({
      storageId:{ securityOrigin:new URL(frameTree.frame.url).origin, isLocalStorage:true },
      key:'inspector-qa', value:'edited'
    });
    return [nodeId > 0, changed.getError() || '', written.getError() || ''];
  })().catch(error => String(error.stack || error))`);
  assert.deepEqual(
    editResult,
    [true, '', ''],
    'Inspector must resolve DOM, CSS and storage on its selected target',
  );
  const marker = `getComputedStyle(document.querySelector('#role')).getPropertyValue('--pane-qa-marker').trim()`;
  assert.equal(await folded.view.webContents.executeJavaScript(marker), 'selected');
  assert.equal(await unfolded.view.webContents.executeJavaScript(marker), '');
  assert.equal(
    await folded.view.webContents.executeJavaScript(`localStorage.getItem('inspector-qa')`),
    'edited',
  );
  if (process.env.PANE_QA_INSPECTOR_PNG) {
    await writeFile(process.env.PANE_QA_INSPECTOR_PNG, (await frontend.capturePage()).toPNG());
  }
  folded.view.webContents.closeDevTools();
  await until(
    async () => !folded.view.webContents.isDevToolsOpened(),
    'Detached inspector must close independently',
  );
  await click('#console-clear');
  await until(() => ui(`${rows}.length === 0`), 'Clearing the console must remove its entries');
  assert.equal(
    await ui(`document.querySelector('#console-frame').value`),
    folded.id,
    'A cleared frame must stay selected',
  );
  assert.equal(
    await ui(`document.querySelector('#console-error-count').textContent.trim()`),
    '오류 0',
  );
}

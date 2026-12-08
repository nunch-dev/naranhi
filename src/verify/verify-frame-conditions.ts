import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import type { WebContents } from 'electron';

async function check(page: WebContents, expression: string, label: string) {
  for (let i = 0; i < 120; i++) {
    if (await page.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  const actual = await page.executeJavaScript(
    `({width: innerWidth, height: innerHeight, dark: matchMedia('(prefers-color-scheme: dark)').matches})`,
  );
  assert.fail(`${label}: ${JSON.stringify(actual)}`);
}

// 셸 컨트롤을 조작한 뒤 실제 문서에서 CSS 미디어 쿼리 결과를 읽습니다.
// 카드 라벨이나 미리보기 배율만 바뀌어서는 통과로 인정하지 않습니다.
export async function verifyFrameConditions(shell: WebContents, pages: WebContents[]) {
  const [phone, tablet, desktop] = pages;
  const ui = (code: string) => shell.executeJavaScript(code);
  const select = async (n: number, value: string) => {
    await ui(`(() => {
      const el = document.querySelectorAll('.pane-card')[${n}].querySelector('[data-page-scheme]');
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change', { bubbles:true }));
    })()`);
  };
  const dark = `matchMedia('(prefers-color-scheme: dark)').matches`;
  const defaultDark = await desktop.executeJavaScript(dark);
  const shellTheme = await ui(`document.documentElement.dataset.theme`);
  await phone.executeJavaScript(`window.frameConditionsMarker = 'same document'`);
  await select(0, 'dark');
  await select(1, 'light');
  await check(
    phone,
    `${dark} && innerWidth === 360 && innerHeight === 780`,
    'Changing page color must preserve the phone preset',
  );
  await check(
    tablet,
    `!${dark} && innerWidth === 834`,
    'iPad must retain its preset width and report light preference',
  );
  await check(
    shell,
    `document.querySelector('[data-page-scheme]').value === 'dark'`,
    'Card must show the selected page color',
  );
  assert.equal(await desktop.executeJavaScript(dark), defaultDark);
  assert.equal(await ui(`document.documentElement.dataset.theme`), shellTheme);
  assert.equal(await phone.executeJavaScript(`window.frameConditionsMarker`), 'same document');
  if (process.env.PANE_QA_CONDITIONS_PNG) {
    await ui(
      `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
    );
    const rect = await ui(`(() => {
      const card=document.querySelector('.pane-card'), b=card.querySelector('[data-page-scheme]').getBoundingClientRect(), x=card.getBoundingClientRect().x;
      return {x:Math.max(0,Math.floor(x)), y:Math.max(0,Math.floor(b.top-6)), width:Math.floor(Math.min(card.clientWidth,innerWidth-x)),height:Math.ceil(b.height+12)};
    })()`);
    await writeFile(process.env.PANE_QA_CONDITIONS_PNG, (await shell.capturePage(rect)).toPNG());
  }
  const loaded = new Promise<void>(resolve => phone.once('did-finish-load', () => resolve()));
  phone.reload();
  await loaded;
  await check(
    phone,
    `${dark} && innerWidth === 360`,
    'Page color and preset width must survive reload',
  );
  await select(0, 'auto');
  await select(1, 'auto');
  await check(
    phone,
    `innerWidth === 360 && (${dark}) === ${defaultDark}`,
    'Reset must restore preset width and browser preference',
  );
  await check(
    tablet,
    `(${dark}) === ${defaultDark}`,
    'Reset must clear the tablet preference override',
  );
}

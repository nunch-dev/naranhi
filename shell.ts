type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  items: Array<{ profile: 'shared' | 'a' | 'b' | 'guest'; status: string }>;
};
interface Window {
  pane: {
    command(action: string, arg?: unknown, extra?: unknown): Promise<unknown>;
    subscribe(handler: (state: PaneState) => void): void;
  };
}
const byId = (id: string) => document.getElementById(id)!;
const url = byId('url') as HTMLInputElement;
const notice = byId('notice');
const panes = byId('panes');
let shownURL = '';
let shownMode = 'sessions';
function message(text: string, error = false) {
  notice.textContent = text;
  notice.dataset.error = String(error);
}
async function command(action: string, arg?: unknown, extra?: unknown) {
  try {
    await window.pane.command(action, arg, extra);
    if (action === 'open' || action === 'demo') message('각 화면의 프로필을 바꿔 로그인 상태를 비교할 수 있어요.');
  } catch (error) {
    message((error instanceof Error ? error.message : '요청을 완료하지 못했어요.').replace(/^.*?Error: /, ''), true);
  }
}
byId('address').addEventListener('submit', (e) => { e.preventDefault(); void command('open', url.value); });
byId('demo').onclick = () => void command('demo');
byId('refresh').onclick = () => void command('refresh');
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.onclick = () => void command('layout', b.dataset.mode);
function render({ mode, url: nextURL, items }: PaneState) {
  if (nextURL !== shownURL) { shownURL = nextURL; url.value = nextURL; }
  if (panes.childElementCount !== items.length || shownMode !== mode) {
    shownMode = mode;
    panes.classList.toggle('responsive', mode === 'responsive');
    panes.replaceChildren();
    for (const [i] of items.entries()) {
      const card = (byId('pane-tools') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLElement;
      card.querySelector('.device')!.textContent = (mode === 'responsive' ? ['360', '768', '1440'] : ['왼쪽', '오른쪽'])[i];
      card.querySelector('select')!.addEventListener('change', (e) => void command('profile', i, (e.currentTarget as HTMLSelectElement).value));
      for (const b of card.querySelectorAll<HTMLButtonElement>('[data-action]')) b.onclick = () => void command(b.dataset.action!, i);
      panes.append(card);
    }
  }
  items.forEach((item, i) => {
    const card = panes.children[i];
    card.querySelector('select')!.value = item.profile;
    const status = card.querySelector<HTMLElement>('.status')!;
    status.textContent = status.title = item.status;
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

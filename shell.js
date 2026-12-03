const byId = (id) => document.getElementById(id);
const url = byId('url');
const notice = byId('notice');
const panes = byId('panes');
let shownURL = '';
let shownMode = 'sessions';
function message(text, error = false) {
  notice.textContent = text;
  notice.dataset.error = String(error);
}
async function command(action, arg, extra) {
  try {
    await window.pane.command(action, arg, extra);
    if (action === 'open' || action === 'demo') message('각 화면의 프로필을 바꿔 로그인 상태를 비교할 수 있어요.');
  } catch (error) {
    message((error.message || '요청을 완료하지 못했어요.').replace(/^.*?Error: /, ''), true);
  }
}
byId('address').addEventListener('submit', (e) => { e.preventDefault(); void command('open', url.value); });
byId('demo').onclick = () => void command('demo');
byId('refresh').onclick = () => void command('refresh');
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => void command('layout', b.dataset.mode);
function render({ mode, url: nextURL, items }) {
  if (nextURL !== shownURL) { shownURL = nextURL; url.value = nextURL; }
  if (panes.childElementCount !== items.length || shownMode !== mode) {
    shownMode = mode;
    panes.classList.toggle('responsive', mode === 'responsive');
    panes.replaceChildren();
    for (const [i] of items.entries()) {
      const card = byId('pane-tools').content.firstElementChild.cloneNode(true);
      card.querySelector('.device').textContent = (mode === 'responsive' ? ['360', '768', '1440'] : ['왼쪽', '오른쪽'])[i];
      card.querySelector('select').addEventListener('change', (e) => void command('profile', i, e.currentTarget.value));
      for (const b of card.querySelectorAll('[data-action]')) b.onclick = () => void command(b.dataset.action, i);
      panes.append(card);
    }
  }
  items.forEach((item, i) => {
    const card = panes.children[i];
    card.querySelector('select').value = item.profile;
    card.querySelector('.status').textContent = item.status;
    card.querySelector('.status').title = item.status;
  });
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

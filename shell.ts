type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  chromium: string;
  maxPanes: number;
  presets: Array<{ id: string; name: string; group: string; foldable: boolean }>;
  items: Array<{
    profile: 'shared' | 'a' | 'b' | 'guest';
    status: string;
    preset?: {
      name: string; foldable: boolean; posture: 'closed' | 'open';
      screen: { width: number; height: number; dpr: number };
    };
  }>;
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
const preset = byId('preset') as HTMLSelectElement;
const add = byId('add-device') as HTMLButtonElement;
const pair = byId('add-pair') as HTMLButtonElement;
let shownURL = '';
let shownState: PaneState | undefined;
function message(text: string, error = false) {
  notice.textContent = text;
  notice.dataset.error = String(error);
}
async function command(action: string, arg?: unknown, extra?: unknown) {
  try {
    await window.pane.command(action, arg, extra);
    if (action === 'open' || action === 'demo') message('각 화면에서 프로필을 골라 로그인 상태를 비교할 수 있어요.');
    else if (action === 'layout') {
      message(arg === 'responsive'
        ? '기기 프리셋을 추가해 화면을 비교해 보세요. 엔진은 Chromium으로 동일해요.'
        : '각 화면에서 프로필을 골라 로그인 상태를 비교할 수 있어요.');
    }
  } catch (error) {
    message((error instanceof Error ? error.message : '요청을 완료하지 못했어요.').replace(/^.*?Error: /, ''), true);
  }
}
function updateTray() {
  if (!shownState) return;
  const { items, mode, maxPanes, presets } = shownState;
  const enabled = mode === 'responsive';
  preset.disabled = !enabled;
  add.disabled = !enabled || items.length >= maxPanes;
  pair.disabled = !enabled || items.length >= maxPanes - 1 || !presets.find(p => p.id === preset.value)?.foldable;
  byId('pane-count').textContent = enabled ? items.length + ' / ' + maxPanes + ' 화면' : '계정 화면 2개';
}
byId('address').addEventListener('submit', e => { e.preventDefault(); void command('open', url.value); });
byId('demo').onclick = () => void command('demo');
byId('refresh').onclick = () => void command('refresh');
add.onclick = () => void command('device-add', preset.value, false);
pair.onclick = () => void command('device-add', preset.value, true);
preset.onchange = updateTray;
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.onclick = () => void command('layout', b.dataset.mode);
function render(state: PaneState) {
  const { mode, url: nextURL, items, presets, chromium } = state;
  const previousMode = shownState?.mode;
  shownState = state;
  if (nextURL !== shownURL) { shownURL = nextURL; url.value = nextURL; }
  byId('engine').textContent = 'Chromium ' + chromium;
  if (!preset.options.length) {
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const model of presets) {
      let group = groups.get(model.group);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = model.group;
        groups.set(model.group, group);
        preset.append(group);
      }
      const option = document.createElement('option');
      option.value = model.id;
      option.textContent = model.name;
      group.append(option);
    }
  }
  if (panes.childElementCount !== items.length || previousMode !== mode) {
    const cols = items.length <= 4 ? items.length : Math.ceil(items.length / 2);
    panes.dataset.cols = String(cols);
    panes.dataset.rows = String(Math.ceil(items.length / Math.max(1, cols)));
    panes.replaceChildren();
    for (const [i] of items.entries()) {
      const card = (byId('pane-tools') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLElement;
      card.querySelector('select')!.addEventListener('change', e => void command('profile', i, (e.currentTarget as HTMLSelectElement).value));
      for (const b of card.querySelectorAll<HTMLButtonElement>('[data-action]')) b.onclick = () => void command(b.dataset.action!, i);
      panes.append(card);
    }
  }
  items.forEach((item, i) => {
    const card = panes.children[i];
    card.querySelector('select')!.value = item.profile;
    const status = card.querySelector<HTMLElement>('.status')!;
    status.textContent = status.title = item.status;
    const name = card.querySelector<HTMLElement>('.device')!;
    name.textContent = name.title = item.preset?.name ?? (i === 0 ? '왼쪽' : '오른쪽');
    const detail = card.querySelector<HTMLElement>('.metrics')!;
    const screen = item.preset?.screen;
    detail.textContent = screen ? screen.width + '×' + screen.height + (item.preset?.foldable ? (item.preset.posture === 'open' ? ' · 펼침' : ' · 접힘') : '') : '';
    const toggle = card.querySelector<HTMLButtonElement>('[data-action="posture"]')!;
    toggle.hidden = !item.preset?.foldable;
    toggle.textContent = item.preset?.posture === 'open' ? '접기' : '펼치기';
    card.querySelector<HTMLButtonElement>('[data-action="device-remove"]')!.hidden = mode !== 'responsive' || items.length <= 1;
  });
  updateTray();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

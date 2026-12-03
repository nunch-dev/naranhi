import { defaultFrameScale, dragFrameScale, fitFrame } from './frames.ts';
import type { FrameSize } from './frames.ts';

type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  chromium: string;
  maxPanes: number;
  presets: Array<{ id: string; name: string; group: string; foldable: boolean }>;
  items: Array<{
    id: string;
    profile: 'shared' | 'a' | 'b' | 'guest';
    status: string;
    preset?: {
      name: string; foldable: boolean; posture: 'closed' | 'open';
      screen: { width: number; height: number; dpr: number };
    };
  }>;
};
declare global { interface Window {
  pane: {
    command(action: string, arg?: unknown, extra?: unknown): Promise<unknown>;
    subscribe(handler: (state: PaneState) => void): void;
  };
}
}
const byId = (id: string) => document.getElementById(id)!;
const url = byId('url') as HTMLInputElement;
const notice = byId('notice');
const panes = byId('panes');
const canvas = byId('canvas');
const scales = new Map<string, number>();
let sceneScheduled = false;
let drag: { id: string; pointer: number; x: number; y: number; start: number; screen: FrameSize } | undefined;

function syncFrames() {
  if (sceneScheduled) return;
  sceneScheduled = true;
  requestAnimationFrame(() => {
    sceneScheduled = false;
    if (shownState?.mode !== 'responsive') return;
    const area = canvas.getBoundingClientRect();
    const frames = Array.from(panes.children).map(node => {
      const card = node as HTMLElement;
      const box = card.querySelector('.frame-preview')!.getBoundingClientRect();
      return { id: card.dataset.pane, rect: { x: box.x - area.x, y: box.y - area.y, width: box.width, height: box.height } };
    });
    void window.pane.command('frame-scene', {
      viewport: { x: area.x, y: area.y, width: canvas.clientWidth, height: canvas.clientHeight },
      frames, dragging: !!drag
    }).catch(() => {});
  });
}
function limit() { return { width: Math.max(0, canvas.clientWidth - 32), height: Math.max(0, canvas.clientHeight - 95) }; }
function updateFrameSizes() {
  if (shownState?.mode !== 'responsive') return;
  const capacity = limit();
  for (const [i, item] of shownState.items.entries()) {
    if (!item.preset?.screen) continue;
    const card = panes.children[i] as HTMLElement | undefined;
    if (!card || card.dataset.pane !== item.id) continue;
    const screen = item.preset.screen;
    const frame = fitFrame(screen, capacity, scales.get(item.id) ?? defaultFrameScale(screen));
    card.style.setProperty('--preview-width', frame.width + 'px');
    card.style.setProperty('--preview-height', frame.height + 'px');
    card.querySelector('.frame-scale')!.textContent = Math.round(frame.scale * 100) + '%';
  }
  syncFrames();
}
function setupGrip(card: HTMLElement) {
  const grip = card.querySelector<HTMLButtonElement>('.frame-grip')!;
  function current() { return shownState?.items.find(p => p.id === card.dataset.pane); }
  grip.addEventListener('pointerdown', e => {
    const item = current();
    const screen = item?.preset?.screen;
    if (!item || !screen || e.button !== 0 || drag) return;
    e.preventDefault();
    grip.focus({ preventScroll: true });
    grip.setPointerCapture(e.pointerId);
    drag = { id: item.id, pointer: e.pointerId, x: e.clientX, y: e.clientY,
      start: fitFrame(screen, limit(), scales.get(item.id) ?? defaultFrameScale(screen)).scale, screen };
    canvas.classList.add('dragging');
    syncFrames();
  });
  grip.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const value = dragFrameScale(drag.start, drag.screen, e.clientX - drag.x, e.clientY - drag.y);
    scales.set(drag.id, fitFrame(drag.screen, limit(), value).scale);
    updateFrameSizes();
  });
  function finish(e: PointerEvent) { if (drag?.pointer === e.pointerId) endDrag(); }
  grip.addEventListener('pointerup', finish);
  grip.addEventListener('pointercancel', finish);
  grip.addEventListener('lostpointercapture', finish);
  grip.addEventListener('dblclick', () => {
    const item = current();
    if (item) { scales.delete(item.id); updateFrameSizes(); }
  });
  grip.addEventListener('keydown', e => {
    const item = current();
    const screen = item?.preset?.screen;
    if (!item || !screen || !['ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'Home'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') scales.delete(item.id);
    else {
      const start = fitFrame(screen, limit(), scales.get(item.id) ?? defaultFrameScale(screen)).scale;
      const step = ['ArrowUp', 'ArrowRight'].includes(e.key) ? 0.05 : -0.05;
      scales.set(item.id, fitFrame(screen, limit(), start + step).scale);
    }
    updateFrameSizes();
  });
}
function endDrag() {
  drag = undefined;
  canvas.classList.remove('dragging');
  syncFrames();
}
canvas.addEventListener('scroll', syncFrames, { passive: true });
window.addEventListener('blur', endDrag);
new ResizeObserver(updateFrameSizes).observe(canvas);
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
        ? '각 프레임 오른쪽 아래를 드래그해 비율을 유지한 채 크기를 바꿀 수 있어요.'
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
  const previousIds = shownState?.items.map(p => p.id).join(',');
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
  if (previousMode !== mode) {
    canvas.classList.toggle('responsive', mode === 'responsive');
    canvas.scrollTop = 0;
  }
  if (previousIds !== items.map(p => p.id).join(',') || previousMode !== mode) {
    const cols = items.length <= 4 ? items.length : Math.ceil(items.length / 2);
    panes.dataset.cols = String(cols);
    panes.dataset.rows = String(Math.ceil(items.length / Math.max(1, cols)));
    panes.replaceChildren();
    for (const [i, item] of items.entries()) {
      const card = (byId('pane-tools') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLElement;
      card.querySelector('select')!.addEventListener('change', e => void command('profile', i, (e.currentTarget as HTMLSelectElement).value));
      for (const b of card.querySelectorAll<HTMLButtonElement>('[data-action]')) b.onclick = () => void command(b.dataset.action!, i);
      card.dataset.pane = item.id;
      setupGrip(card);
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
  if (mode === 'responsive') {
    for (const id of scales.keys()) if (!items.some(p => p.id === id)) scales.delete(id);
  }
  updateFrameSizes();
  updateTray();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

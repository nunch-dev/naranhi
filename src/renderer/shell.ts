import { defaultFrameScale, dragFrameScale, fitFrame, frameDropIndex } from '../shared/frames.ts';
import type { FrameSize } from '../shared/frames.ts';

type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  chromium: string;
  maxPanes: number;
  pickerAvailable: boolean;
  pickerPhase: 'off' | 'picking' | 'active';
  pickerCount: number;
  mirrorAvailable: boolean;
  mirrorEnabled: boolean;
  presets: Array<{ id: string; name: string; group: string; foldable: boolean }>;
  items: Array<{
    id: string;
    pickerMatch: boolean;
    profile: 'shared' | 'a' | 'b' | 'guest';
    status: string;
    preset?: {
      name: string; mobile: boolean; foldable: boolean; posture: 'closed' | 'open';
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
document.body.classList.toggle('macos', navigator.platform.startsWith('Mac'));
const byId = (id: string) => document.getElementById(id)!;
const url = byId('url') as HTMLInputElement;
const notice = byId('notice');
const panes = byId('panes');
const canvas = byId('canvas');
const fill = byId('field-fill') as HTMLButtonElement;
const mirror = byId('mirror-toggle') as HTMLButtonElement;
let draggedFrame: string | undefined;
let dropPlacement: { over: string; side: 'before' | 'after'; index: number } | undefined;
let dragScrollDirection = 0;
let dragScrollFrame = 0;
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
      frames, dragging: !!drag || !!draggedFrame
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
function moveCard(card: HTMLElement, delta: number) {
  const items = shownState?.items ?? [];
  const from = items.findIndex(p => p.id === card.dataset.pane);
  const target = items[from + delta];
  if (from >= 0 && target) void command('frame-move', card.dataset.pane, target.id);
}
function clearDropHint() {
  dropPlacement = undefined;
  for (const node of panes.querySelectorAll<HTMLElement>('[data-drop-side]')) {
    delete node.dataset.dropSide;
    delete node.dataset.dropLabel;
  }
}
function guideDrop(card: HTMLElement, clientX: number) {
  const items = shownState?.items ?? [];
  const from = items.findIndex(p => p.id === draggedFrame);
  const over = items.findIndex(p => p.id === card.dataset.pane);
  const rect = card.getBoundingClientRect();
  const side = clientX < rect.left + rect.width / 2 ? 'before' : 'after';
  const index = frameDropIndex(items.length, from, over, side);
  if (index === undefined || !card.dataset.pane) {
    clearDropHint();
    return;
  }
  if (dropPlacement?.over === card.dataset.pane && dropPlacement.side === side) return;
  clearDropHint();
  dropPlacement = { over: card.dataset.pane, side, index };
  card.dataset.dropSide = side;
  card.dataset.dropLabel = (index + 1) + '번째 자리';
}
function runDragScroll() {
  dragScrollFrame = 0;
  if (!draggedFrame || !dragScrollDirection) return;
  canvas.scrollLeft += dragScrollDirection * 14;
  dragScrollFrame = requestAnimationFrame(runDragScroll);
}
function setupReorder(card: HTMLElement) {
  const handle = card.querySelector<HTMLElement>('.frame-reorder')!;
  handle.addEventListener('dragstart', e => {
    if (shownState?.mode !== 'responsive' || !e.dataTransfer || !card.dataset.pane) return;
    draggedFrame = card.dataset.pane;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'pane-workbench');
    // Let Chromium capture the drag image before dimming the origin card.
    requestAnimationFrame(() => {
      if (draggedFrame !== card.dataset.pane) return;
      card.classList.add('reorder-source');
      canvas.classList.add('reordering');
      message('카드 왼쪽이나 오른쪽으로 옮기면 들어갈 자리가 표시돼요.');
      syncFrames();
    });
  });
  card.addEventListener('dragover', e => {
    if (!draggedFrame) return;
    e.preventDefault();
    guideDrop(card, e.clientX);
    if (e.dataTransfer) e.dataTransfer.dropEffect = dropPlacement ? 'move' : 'none';
  });
  card.addEventListener('dragleave', e => {
    if (dropPlacement?.over === card.dataset.pane && (!(e.relatedTarget instanceof Node) || !card.contains(e.relatedTarget))) clearDropHint();
  });
  card.addEventListener('drop', e => {
    if (!draggedFrame) return;
    e.preventDefault();
    guideDrop(card, e.clientX);
    const from = draggedFrame;
    const index = dropPlacement?.index;
    const target = index === undefined ? undefined : shownState?.items[index];
    finishReorder();
    if (target && from !== target.id) {
      void command('frame-move', from, target.id).then(() => message((index! + 1) + '번째 자리로 옮겼어요.'));
    }
  });
  handle.addEventListener('dragend', finishReorder);
  card.querySelector<HTMLButtonElement>('.move-left')!.onclick = () => moveCard(card, -1);
  card.querySelector<HTMLButtonElement>('.move-right')!.onclick = () => moveCard(card, 1);
}
function finishReorder() {
  if (!draggedFrame) return;
  draggedFrame = undefined;
  dragScrollDirection = 0;
  if (dragScrollFrame) cancelAnimationFrame(dragScrollFrame);
  dragScrollFrame = 0;
  canvas.classList.remove('reordering');
  clearDropHint();
  for (const card of panes.querySelectorAll('.reorder-source')) card.classList.remove('reorder-source');
  message('카드 이름 옆 손잡이로 화면 순서를 바꿀 수 있어요.');
  syncFrames();
}
canvas.addEventListener('dragover', e => {
  if (!draggedFrame) return;
  e.preventDefault();
  const area = canvas.getBoundingClientRect();
  dragScrollDirection = e.clientX - area.left < 42 ? -1 : area.right - e.clientX < 42 ? 1 : 0;
  if (dragScrollDirection && !dragScrollFrame) dragScrollFrame = requestAnimationFrame(runDragScroll);
});
canvas.addEventListener('dragleave', e => {
  if (!(e.relatedTarget instanceof Node) || !canvas.contains(e.relatedTarget)) dragScrollDirection = 0;
});
function endDrag() {
  drag = undefined;
  canvas.classList.remove('dragging');
  syncFrames();
}
canvas.addEventListener('scroll', syncFrames, { passive: true });
window.addEventListener('blur', () => { endDrag(); finishReorder(); });
canvas.addEventListener('wheel', e => {
  if (shownState?.mode !== 'responsive' || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  e.preventDefault();
  const distance = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * canvas.clientWidth : e.deltaY;
  canvas.scrollLeft += distance;
}, { passive: false });
fill.onclick = () => void command('picker-toggle');
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && shownState?.pickerPhase === 'picking') void command('picker-toggle');
});
mirror.onclick = () => void command('mirror-toggle', !shownState?.mirrorEnabled);
byId('mirror-demo').onclick = () => void command('mirror-demo');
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
    if (action === 'mirror-demo') message('오른쪽의 동기화를 켜고 데모의 검색어 입력란이나 미리보기 버튼을 사용해 보세요.');
    else if (action === 'mirror-toggle') message(arg ? '표시된 로컬 테스트 버튼·입력만 따라갑니다.' : '동작 동기화를 껐어요.');
    else if (action === 'open' || action === 'demo') message('각 화면에서 프로필을 골라 로그인 상태를 비교할 수 있어요.');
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
  const previousPicker = shownState?.pickerPhase;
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
    canvas.scrollLeft = 0;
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
      setupReorder(card);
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
    const badge = card.querySelector<HTMLElement>('.picker-match')!;
    badge.hidden = state.pickerPhase !== 'active' || !item.pickerMatch;
    const detail = card.querySelector<HTMLElement>('.metrics')!;
    const screen = item.preset?.screen;
    detail.textContent = screen ? screen.width + '×' + screen.height + (item.preset?.foldable ? (item.preset.posture === 'open' ? ' · 펼침' : ' · 접힘') : '') : '';
    const rotate = card.querySelector<HTMLButtonElement>('[data-action="rotate"]')!;
    rotate.hidden = !item.preset?.mobile;
    rotate.textContent = screen && screen.width > screen.height ? '세로로' : '가로로';
    card.querySelector<HTMLButtonElement>('.move-left')!.disabled = i === 0;
    card.querySelector<HTMLButtonElement>('.move-right')!.disabled = i === items.length - 1;
    const toggle = card.querySelector<HTMLButtonElement>('[data-action="posture"]')!;
    toggle.hidden = !item.preset?.foldable;
    toggle.textContent = item.preset?.posture === 'open' ? '접기' : '펼치기';
    card.querySelector<HTMLButtonElement>('[data-action="device-remove"]')!.hidden = mode !== 'responsive' || items.length <= 1;
  });
  if (mode === 'responsive') {
    for (const id of scales.keys()) if (!items.some(p => p.id === id)) scales.delete(id);
  }
  fill.disabled = !state.pickerAvailable && state.pickerPhase === 'off';
  fill.textContent = state.pickerPhase === 'picking' ? '선택 취소' : state.pickerPhase === 'active' ? '입력 동기화 끄기' : '입력란 고르기';
  fill.setAttribute('aria-pressed', String(state.pickerPhase !== 'off'));
  canvas.classList.toggle('picking', state.pickerPhase === 'picking');
  if (state.pickerPhase === 'picking' && previousPicker !== 'picking') {
    message('동기화할 검색창이나 입력란을 미리보기에서 직접 클릭하세요.');
  } else if (state.pickerPhase === 'active' && !draggedFrame) {
    message(state.pickerCount >= 2
      ? '입력란 ' + state.pickerCount + '개 연결됨. 연결된 입력란에 입력하면 다른 화면도 따라갑니다.'
      : '입력란 선택됨. 다른 화면에서 같은 페이지와 입력란을 열어 주세요.');
  } else if (state.pickerPhase === 'off' && previousPicker && previousPicker !== 'off') {
    message('입력 동기화를 껐어요.');
  }
  mirror.disabled = !state.mirrorAvailable;
  mirror.textContent = state.mirrorEnabled ? '동기화 켜짐' : '동기화 꺼짐';
  mirror.setAttribute('aria-pressed', String(state.mirrorEnabled));
  updateFrameSizes();
  updateTray();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

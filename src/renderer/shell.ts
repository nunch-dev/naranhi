import { defaultFrameScale, dragFrameScale, fitFrame, frameDropIndex } from '../shared/frames.ts';
import type { FrameSize } from '../shared/frames.ts';

type DeviceScreen = { width: number; height: number; dpr: number };
type PaneState = {
  mode: 'sessions' | 'responsive';
  url: string;
  chromium: string;
  maxPanes: number;
  actionEnabled: boolean;
  actionAddress?: string;
  presets: Array<{ id: string; name: string; group: string; mobile: boolean; closed: DeviceScreen; open?: DeviceScreen }>;
  items: Array<{
    id: string;
    navigation?: 'reference' | 'same' | 'moving' | 'different' | 'outside';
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
let draggedFrame: string | undefined;
let dropPlacement: { over: string; side: 'before' | 'after'; index: number } | undefined;
let dragScrollDirection = 0;
let dragScrollFrame = 0;
const scales = new Map<string, number>();
let sceneScheduled = false;
let drag: { id: string; pointer: number; x: number; y: number; start: number; screen: FrameSize } | undefined;
// Native frames are drawn above this page, so they hide while the preset menu is open.
let presetOpen = false;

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
      frames, dragging: !!drag || !!draggedFrame || presetOpen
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
      void command('frame-move', from, target.id);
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
new ResizeObserver(updateFrameSizes).observe(canvas);
type Preset = PaneState['presets'][number];
type DeviceKind = 'phone' | 'tablet' | 'laptop' | 'monitor' | 'fold';
const kindNames: Record<DeviceKind, string> = { phone: '휴대폰', tablet: '태블릿', laptop: '노트북', monitor: '데스크톱 모니터', fold: '폴더블' };
const presetButton = byId('preset') as HTMLButtonElement;
const presetMenu = byId('preset-menu');
const presetList = byId('preset-list');
let presetValue = '';
let presetActive = '';
function deviceKind(model: Preset): DeviceKind {
  if (model.open) return 'fold';
  if (!model.mobile) return model.closed.width <= 1366 ? 'laptop' : 'monitor';
  return Math.min(model.closed.width, model.closed.height) >= 600 ? 'tablet' : 'phone';
}
function sizeText(model: Preset) {
  const size = (s: DeviceScreen) => s.width + '×' + s.height;
  return model.open ? '접힘 ' + size(model.closed) + ' · 펼침 ' + size(model.open) : size(model.closed);
}
// A drawn outline at the preset's proportions, not a product image.
function deviceMock(model: Preset, box: number, posture: 'closed' | 'open' = 'closed') {
  const kind = deviceKind(model);
  const screen = posture === 'open' && model.open ? model.open : model.closed;
  const desk = kind === 'laptop' || kind === 'monitor';
  const scale = Math.min(box / screen.width, box * (desk ? 0.74 : 1) / screen.height);
  const width = screen.width * scale, height = screen.height * scale, short = Math.min(width, height);
  const mock = document.createElement('span');
  mock.className = 'device-mock ' + kind + (posture === 'open' ? ' open' : '');
  mock.style.width = mock.style.height = box + 'px';
  const display = document.createElement('span');
  display.className = 'display';
  display.style.width = width + 'px';
  display.style.height = height + 'px';
  const handheld = kind === 'phone' || kind === 'fold';
  display.style.borderWidth = Math.max(1.5, short * (handheld ? 0.05 : kind === 'tablet' ? 0.045 : 0.025)) + 'px';
  display.style.borderRadius = Math.max(1.5, short * (handheld ? 0.16 : kind === 'tablet' ? 0.07 : 0.015)) + 'px';
  mock.append(display);
  if (desk) {
    const base = document.createElement('span');
    base.className = 'base';
    base.style.width = width * (kind === 'laptop' ? 1.16 : 0.34) + 'px';
    mock.append(base);
  }
  return mock;
}
function postureFigure(mock: HTMLElement, caption: string) {
  const figure = document.createElement('span');
  figure.className = 'preview-posture';
  const label = document.createElement('span');
  label.textContent = caption;
  figure.append(mock, label);
  return figure;
}
function buildPresetList(presets: Preset[]) {
  const groups = new Map<string, HTMLElement>();
  for (const model of presets) {
    let group = groups.get(model.group);
    if (!group) {
      group = document.createElement('div');
      group.setAttribute('role', 'group');
      const label = document.createElement('div');
      label.className = 'preset-group';
      label.id = 'preset-group-' + groups.size;
      label.textContent = model.group;
      group.setAttribute('aria-labelledby', label.id);
      group.append(label);
      groups.set(model.group, group);
      presetList.append(group);
    }
    const option = document.createElement('div');
    option.id = 'preset-option-' + model.id;
    option.setAttribute('role', 'option');
    option.dataset.id = model.id;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = model.name;
    const size = document.createElement('span');
    size.className = 'size';
    size.textContent = sizeText(model);
    option.append(deviceMock(model, 26), name, size);
    group.append(option);
  }
}
function showPreview(model: Preset) {
  const stage = presetMenu.querySelector('.preview-stage')!;
  stage.replaceChildren(...(model.open
    ? [postureFigure(deviceMock(model, 104), '접힘'), postureFigure(deviceMock(model, 104, 'open'), '펼침')]
    : [deviceMock(model, 176)]));
  presetMenu.querySelector('.preview-name')!.textContent = model.name;
  presetMenu.querySelector('.preview-meta')!.textContent =
    kindNames[deviceKind(model)] + ' · ' + sizeText(model) + ' · 배율 ' + model.closed.dpr + 'x';
}
function highlight(id: string) {
  const model = shownState?.presets.find(p => p.id === id);
  if (!model) return;
  presetActive = id;
  for (const option of presetList.querySelectorAll<HTMLElement>('[role="option"]')) {
    option.classList.toggle('active', option.dataset.id === id);
    option.setAttribute('aria-selected', String(option.dataset.id === presetValue));
  }
  presetList.setAttribute('aria-activedescendant', 'preset-option-' + id);
  document.getElementById('preset-option-' + id)?.scrollIntoView({ block: 'nearest' });
  showPreview(model);
}
function selectPreset(id: string) {
  const model = shownState?.presets.find(p => p.id === id);
  if (!model) return;
  presetValue = id;
  presetButton.querySelector('.preset-mock')!.replaceChildren(deviceMock(model, 20));
  byId('preset-current').textContent = model.name;
  presetButton.querySelector('.preset-size')!.textContent = sizeText(model);
  updateTray();
}
function openPresets() {
  if (presetButton.disabled || presetOpen) return;
  presetOpen = true;
  presetMenu.hidden = false;
  presetButton.setAttribute('aria-expanded', 'true');
  highlight(presetValue);
  presetList.focus();
  syncFrames();
}
function closePresets(returnFocus: boolean) {
  if (!presetOpen) return;
  presetOpen = false;
  presetMenu.hidden = true;
  presetButton.setAttribute('aria-expanded', 'false');
  if (returnFocus) presetButton.focus();
  syncFrames();
}
function choosePreset(id: string) {
  selectPreset(id);
  closePresets(true);
}
presetButton.addEventListener('click', () => presetOpen ? closePresets(true) : openPresets());
presetButton.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openPresets(); }
});
presetList.addEventListener('keydown', e => {
  const ids = shownState?.presets.map(p => p.id) ?? [];
  const at = ids.indexOf(presetActive);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    highlight(ids[(at + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length]);
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    highlight(ids[e.key === 'Home' ? 0 : ids.length - 1]);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    choosePreset(presetActive);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closePresets(true);
  } else if (e.key === 'Tab') closePresets(false);
});
const optionId = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>('[role="option"]')?.dataset.id : undefined;
presetList.addEventListener('pointermove', e => {
  const id = optionId(e.target);
  if (id && id !== presetActive) highlight(id);
});
presetList.addEventListener('click', e => {
  const id = optionId(e.target);
  if (id) choosePreset(id);
});
document.addEventListener('pointerdown', e => {
  if (presetOpen && !(e.target instanceof Node && presetButton.parentElement!.contains(e.target))) closePresets(false);
});
window.addEventListener('blur', () => closePresets(false));
const add = byId('add-device') as HTMLButtonElement;
const pair = byId('add-pair') as HTMLButtonElement;
let shownURL = '';
let shownState: PaneState | undefined;
async function command(action: string, arg?: unknown, extra?: unknown) {
  try {
    notice.textContent = '';
    notice.dataset.error = 'false';
    await window.pane.command(action, arg, extra);
  } catch (error) {
    notice.dataset.error = 'true';
    notice.textContent = (error instanceof Error ? error.message : '요청을 완료하지 못했어요.').replace(/^.*?Error: /, '');
  }
}
function updateTray() {
  if (!shownState) return;
  const { items, mode, maxPanes, presets } = shownState;
  const enabled = mode === 'responsive';
  presetButton.disabled = !enabled;
  if (!enabled) closePresets(false);
  add.disabled = !enabled || items.length >= maxPanes;
  pair.disabled = !enabled || items.length >= maxPanes - 1 || !presets.find(p => p.id === presetValue)?.open;
  byId('pane-count').textContent = enabled ? items.length + ' / ' + maxPanes + ' 화면' : '계정 화면 2개';
}
byId('address').addEventListener('submit', e => { e.preventDefault(); void command('open', url.value); });
byId('refresh').onclick = () => void command('refresh');
add.onclick = () => void command('device-add', presetValue, false);
pair.onclick = () => void command('device-add', presetValue, true);
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.onclick = () => void command('layout', b.dataset.mode);
function render(state: PaneState) {
  const { mode, url: nextURL, items, presets, chromium } = state;
  const previousMode = shownState?.mode;
  const previousActionAddress = shownState?.actionAddress;
  const previousIds = shownState?.items.map(p => p.id).join(',');
  shownState = state;
  if (nextURL !== shownURL) {
    shownURL = nextURL;
    url.value = nextURL;
  }
  if (mode === 'responsive' && state.actionAddress && (previousActionAddress !== state.actionAddress || previousMode !== mode) &&
      document.activeElement !== url) url.value = state.actionAddress;
  if (document.activeElement !== url && !state.actionAddress && previousActionAddress && mode === 'responsive') url.value = nextURL;
  byId('engine').textContent = 'Chromium ' + chromium;
  if (!presetList.children.length && presets.length) {
    buildPresetList(presets);
    selectPreset(presets[0].id);
  }
  if (previousMode !== mode) {
    canvas.classList.toggle('responsive', mode === 'responsive');
    canvas.scrollLeft = 0;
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
      setupReorder(card);
      panes.append(card);
    }
  }
  items.forEach((item, i) => {
    const card = panes.children[i];
    const profile = card.querySelector('select')!;
    profile.value = item.profile;
    // Responsive frames are one profile at several sizes; only 계정 비교 picks one per frame.
    profile.hidden = mode === 'responsive';
    const status = card.querySelector<HTMLElement>('.status')!;
    const navigationLabels = { reference: '기준 화면', same: '', different: '따라가는 중', outside: '다른 사이트', moving: '이동 중' };
    status.textContent = status.title = item.status;
    const navigation = card.querySelector<HTMLElement>('.navigation-label')!;
    navigation.textContent = navigation.title = item.navigation ? navigationLabels[item.navigation] : '';
    navigation.dataset.navigation = item.navigation ?? '';
    navigation.hidden = !navigation.textContent;
    const name = card.querySelector<HTMLElement>('.device')!;
    name.textContent = name.title = item.preset?.name ?? (i === 0 ? '왼쪽' : '오른쪽');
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
  updateFrameSizes();
  updateTray();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
window.pane.subscribe(render);

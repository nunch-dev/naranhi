import { fieldAction } from './field-actions.js';

const prefix = 'paneWorkbenchJoinedTab:';
const el = id => document.getElementById(id);
const field = el('field'), value = el('value'), send = el('send');
const join = el('join'), leave = el('leave'), refresh = el('refresh');
let tabId, state, registry = {}, busy = false, live = false;
const liveStart = el('live-start'), liveStop = el('live-stop');

async function registrySnapshot() {
  const data = await chrome.storage.session.get(null);
  return Object.fromEntries(Object.entries(data).filter(([name]) => name.startsWith(prefix))
    .map(([name, digest]) => [name.slice(prefix.length), digest]));
}
async function pageDigest(page) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(page));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}
async function callTab(id, ...args) {
  // Default target is the top-level document. activeTab access is granted by
  // opening the popup in each tab; no global host permissions are requested.
  const [answer] = await chrome.scripting.executeScript({ target: { tabId: id }, func: fieldAction, args });
  return answer?.result;
}
function note(text) { el('status').textContent = text; }
function matchingTabs() {
  if (state?.status !== 'ready' || !state.digest || registry[tabId] !== state.digest) return [];
  return Object.entries(registry).filter(([, page]) => page === state.digest).map(([id]) => Number(id));
}
function render() {
  const ready = state?.status === 'ready';
  const joined = ready && registry[tabId] === state.digest;
  const count = matchingTabs().length;
  el('page').textContent = ready ? new URL(state.page).origin + new URL(state.page).pathname : '이 페이지에는 연결할 수 없어요.';
  el('connected').textContent = joined ? '같은 주소에 연결된 탭 ' + count + '개' : '아직 이 탭을 연결하지 않았어요.';
  liveStart.disabled = busy || !joined || count < 2;
  liveStop.disabled = busy || !live;
  join.disabled = busy || !ready || joined;
  leave.disabled = busy || !joined;
  refresh.disabled = busy || !ready;
  field.disabled = value.disabled = send.disabled = busy || !joined || !state.fields.length;
}
async function inspect() {
  state = await callTab(tabId, 'inspect');
  const previous = field.value;
  field.replaceChildren();
  if (state?.status === 'ready') {
    state.digest = await pageDigest(state.page);
    for (const item of state.fields) {
      const option = document.createElement('option');
      option.value = item.selector;
      option.textContent = item.label;
      field.append(option);
    }
    if (state.fields.some(item => item.selector === previous)) field.value = previous;
    if (!state.fields.length) note('일반 텍스트·검색 입력란 중 고유한 ID·이름·테스트 ID가 있는 필드가 없어요.');
  }
}
async function act(work, errorText = '작업을 완료하지 못했어요. 현재 탭을 다시 열어 연결해 주세요.') {
  if (busy) return;
  busy = true;
  render();
  try { await work(); }
  catch { note(errorText); }
  finally { busy = false; render(); }
}
join.addEventListener('click', () => void act(async () => {
  await inspect();
  if (state?.status !== 'ready') return;
  await chrome.scripting.executeScript({ target: { tabId }, files: ['live-content.js'] });
  await chrome.storage.session.set({ [prefix + tabId]: state.digest });
  registry = await registrySnapshot();
  note('이 탭을 연결했어요.');
}));
leave.addEventListener('click', () => void act(async () => {
  await chrome.runtime.sendMessage({ type: 'picker-stop' });
  live = false;
  await chrome.storage.session.remove(prefix + tabId);
  registry = await registrySnapshot();
  value.value = '';
  note('이 탭 연결을 해제했어요.');
}));
refresh.addEventListener('click', () => void act(async () => {
  registry = await registrySnapshot();
  note('');
  await inspect();
}));
el('apply').addEventListener('submit', event => {
  event.preventDefault();
  void act(async () => {
    registry = await registrySnapshot();
    const item = state?.fields.find(candidate => candidate.selector === field.value);
    const tabs = matchingTabs();
    if (!item || !tabs.length) return;
    const entered = value.value;
    value.value = '';
    const results = await Promise.allSettled(tabs.map(id => callTab(id, 'fill', state.page, item.selector, entered, item.signature)));
    const filled = results.filter(result => result.status === 'fulfilled' && result.value?.status === 'filled').length;
    note(filled + '/' + tabs.length + '개 탭에 입력했어요.' + (filled < tabs.length ? ' 나머지는 페이지·필드가 달라졌거나 접근 권한이 없어요.' : ''));
  });
});
liveStart.onclick = () => void act(async () => {
  if (!state?.page) return;
  const answer = await chrome.runtime.sendMessage({ type: 'picker-start', tabId, page: state.page });
  if (!answer?.ok) { note('같은 페이지의 탭을 두 개 이상 연결해 주세요.'); return; }
  live = true;
  window.close();
});
liveStop.onclick = () => void act(async () => {
  await chrome.runtime.sendMessage({ type: 'picker-stop' });
  live = false;
  note('입력 동기화를 껐어요.');
});
void act(async () => {
  [tabId] = (await chrome.tabs.query({ active: true, currentWindow: true })).map(tab => tab.id);
  if (!Number.isInteger(tabId)) return;
  registry = await registrySnapshot();
  live = Boolean((await chrome.runtime.sendMessage({ type: 'picker-status' }))?.live);
  await inspect();
}, 'Chrome 내부 페이지 등에는 연결할 수 없어요. 일반 웹페이지에서 열어 주세요.');

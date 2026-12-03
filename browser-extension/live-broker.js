const prefix = 'paneWorkbenchJoinedTab:';
const syncKey = 'paneWorkbenchLiveSelection';
const pageURL = raw => {
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return; }
};
const validKey = field => field && ['id','name','label','placeholder'].includes(field.kind) &&
  ['input','textarea'].includes(field.tag) && typeof field.key === 'string' && !!field.key.trim() &&
  field.key.length <= 200 && !/[\x00-\x1F\x7F]/.test(field.key);
async function digest(page) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(page));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}
async function snapshot() { return await chrome.storage.session.get(null); }
async function deliver(tabId, channel, payload) {
  try { await chrome.tabs.sendMessage(tabId, { type: 'picker-delivery', channel, payload }, { frameId: 0 }); }
  catch { /* closed, navigated, or not granted */ }
}
function joined(data, hash) {
  return Object.entries(data).filter(([key, value]) => key.startsWith(prefix) && value === hash)
    .map(([key]) => Number(key.slice(prefix.length))).filter(Number.isInteger);
}
async function stop(data) {
  const current = data[syncKey];
  await chrome.storage.session.remove(syncKey);
  if (current?.digest) await Promise.all(joined(data, current.digest).map(id => deliver(id, 'picker:config', null)));
}
async function processMessage(message, sender) {
  if (!message || sender.id !== chrome.runtime.id) return;
  const data = await snapshot();
  const current = data[syncKey];
  if (sender.url === chrome.runtime.getURL('popup.html')) {
    if (message.type === 'picker-status') return { live: !!current };
    if (message.type === 'picker-stop') { await stop(data); return { ok: true }; }
    if (message.type !== 'picker-start' || !Number.isInteger(message.tabId)) return;
    const url = pageURL(message.page);
    if (!url || pageURL((await chrome.tabs.get(message.tabId)).url) !== url) return { ok: false };
    const hash = await digest(url);
    const tabs = joined(data, hash);
    if (!tabs.includes(message.tabId) || tabs.length < 2) return { ok: false };
    await stop(data);
    await chrome.storage.session.set({ [syncKey]: { digest: hash, source: message.tabId, phase: 'picking' } });
    await deliver(message.tabId, 'picker:config', { url, phase: 'picking' });
    return { ok: true };
  }
  const originTab = sender.tab?.id;
  const url = pageURL(sender.url);
  if (!Number.isInteger(originTab) || sender.frameId !== 0 || !url || !current) return;
  if (data[prefix + originTab] !== current.digest || await digest(url) !== current.digest) return;
  if (message.type === 'picker:picked' && current.phase === 'picking' && originTab === current.source && validKey(message.payload)) {
    const { kind, key, tag } = message.payload;
    const field = { kind, key, tag };
    await chrome.storage.session.set({ [syncKey]: { ...current, phase: 'active', field } });
    await Promise.all(joined(data, current.digest).map(id => deliver(id, 'picker:config', { url, phase: 'active', field })));
  } else if (message.type === 'picker:input' && current.phase === 'active' && validKey(current.field)) {
    const value = message.payload?.value;
    if (typeof value !== 'string' || value.length > 2048 || value.includes('\0')) return;
    await Promise.all(joined(data, current.digest).filter(id => id !== originTab).map(id =>
      deliver(id, 'picker:apply', { url, field: current.field, value })));
  }
}
let queue = Promise.resolve();
function serial(work) {
  const next = queue.then(work);
  queue = next.catch(() => {});
  return next;
}
chrome.runtime.onMessage.addListener((message, sender, resolve) => {
  serial(() => processMessage(message, sender)).then(result => resolve(result ?? {}), () => resolve({ ok: false }));
  return true;
});
async function forgetTab(tabId, address) {
  const data = await snapshot();
  const digestAtJoin = data[prefix + tabId];
  if (!digestAtJoin) return;
  if (address && await digest(address) === digestAtJoin) return;
  if (data[syncKey]?.source === tabId) await stop(data);
  await chrome.storage.session.remove(prefix + tabId);
}
chrome.tabs.onRemoved.addListener(tabId => void serial(() => forgetTab(tabId)));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void serial(() => forgetTab(tabId));
  else if (change.url !== undefined) void serial(() => forgetTab(tabId, pageURL(change.url)));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';

test('live extension pairs only explicitly joined same-page tabs and does not persist input values', async () => {
  const page = 'https://example.test/catalog?q=1';
  const wrong = page.replace('q=1', 'q=2');
  const key = async url => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))).toString('hex');
  const expected = await key(page), another = await key(wrong);
  const stored = { 'paneWorkbenchJoinedTab:1': expected, 'paneWorkbenchJoinedTab:2': expected,
    'paneWorkbenchJoinedTab:3': another };
  const delivered = [];
  let onMessage, onRemoved;
  const chrome = {
    runtime: { id: 'local-extension', getURL: path => 'chrome-extension://local-extension/' + path,
      onMessage: { addListener: listener => { onMessage = listener; } } },
    storage: { session: {
      get: async () => ({ ...stored }), set: async data => Object.assign(stored, data),
      remove: async key => { delete stored[key]; }
    } },
    tabs: {
      get: async id => ({ url: id === 3 ? wrong : page }),
      sendMessage: async (id, msg) => delivered.push([id, msg]),
      onRemoved: { addListener: listener => { onRemoved = listener; } },
      onUpdated: { addListener() {} }
    }
  };
  runInNewContext(readFileSync(new URL('./live-broker.js', import.meta.url), 'utf8'), { chrome, URL, crypto, TextEncoder });
  const popup = { id: chrome.runtime.id, url: chrome.runtime.getURL('popup.html') };
  const sender = (id, url = page) => ({ id: chrome.runtime.id, tab: { id }, url, frameId: 0 });
  const send = (message, source = popup) => new Promise(resolve => onMessage(message, source, resolve));
  assert.equal((await send({ type: 'picker-start', tabId: 1, page })).ok, true);
  assert.deepEqual(delivered.map(([id, message]) => [id, message.payload.phase]), [[1,'picking']]);
  const field = { kind: 'id', key: 'search', tag: 'input' };
  await send({ type: 'picker:picked', payload: field }, sender(2));
  assert.equal(delivered.length, 1);
  await send({ type: 'picker:picked', payload: field }, sender(1));
  assert.deepEqual(delivered.slice(1).map(([id, message]) => [id, message.payload.phase]), [[1,'active'],[2,'active']]);
  await send({ type: 'picker:input', payload: { value: 'secret test value' } }, sender(3, wrong));
  assert.equal(delivered.length, 3);
  await send({ type: 'picker:input', payload: { value: 'secret test value' } }, sender(1));
  assert.equal(delivered.at(-1)[0], 2);
  assert.equal(delivered.at(-1)[1].channel, 'picker:apply');
  assert.ok(!JSON.stringify(stored).includes('secret test value'));
  onRemoved(1);
  assert.equal((await send({ type: 'picker-status' })).live, false);
  assert.equal(stored['paneWorkbenchJoinedTab:1'], undefined);
});

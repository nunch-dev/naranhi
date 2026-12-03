import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { mirrorPageKey, parseMirrorEvent, sameMirrorPage } from '../shared/mirror.ts';

test('mirror routes only within the same loopback document, independent of hash', () => {
  assert.equal(mirrorPageKey('http://localhost:5173/demo?q=1#a'), 'http://localhost:5173/demo?q=1');
  assert.equal(sameMirrorPage('http://localhost:5173/demo#one', 'http://localhost:5173/demo#two'), true);
  assert.equal(sameMirrorPage('http://localhost/demo?a=1', 'http://localhost/demo?a=2'), false);
  assert.equal(sameMirrorPage('http://localhost/demo', 'http://127.0.0.1/demo'), false);
  for (const raw of ['https://example.org/demo', 'https://localhost.example.org/', 'http://localhost:5173/other?q=1']) {
    assert.equal(sameMirrorPage('http://localhost:5173/demo?q=1', raw), false, raw);
  }
  assert.equal(mirrorPageKey('http://[::1]:3000/'), 'http://[::1]:3000/');
  assert.equal(mirrorPageKey('http://user:secret@localhost/'), undefined);
  assert.equal(mirrorPageKey('file:///tmp/page.html'), undefined);
});

test('mirror IPC admits only a bounded selector key and allowlisted event shape', () => {
  assert.deepEqual(parseMirrorEvent({ kind: 'click', key: 'tab-2', value: 'ignored' }), { kind: 'click', key: 'tab-2' });
  assert.deepEqual(parseMirrorEvent({ kind: 'input', key: 'query', value: '' }), { kind: 'input', key: 'query', value: '' });
  for (const invalid of [null, { kind: 'submit', key: 'tab' }, { kind: 'click', key: 'x"]' }, { kind: 'input', key: 'q', value: 42 },
    { kind: 'input', key: 'q', value: 'x'.repeat(2049) }]) assert.equal(parseMirrorEvent(invalid), undefined);
});

function setupPreload() {
  const listeners = new Map<string, (event: any) => void>();
  const ipc = new Map<string, (event: unknown, ...args: any[]) => void>();
  const sent: unknown[][] = [];
  const nodes: TestElement[] = [];
  class TestElement {
    hidden = false;
    disabled = false;
    clicks = 0;
    attrs: Record<string, string>;
    constructor(attrs: Record<string, string> = {}) { this.attrs = attrs; nodes.push(this); }
    matches(selector: string) { return selector === ':disabled' && this.disabled; }
    getAttribute(name: string) { return this.attrs[name] ?? null; }
    closest(selector: string) { return selector.startsWith('button') ? (this instanceof TestButton ? this : null) : this.hidden ? this : null; }
    getClientRects() { return this.hidden ? [] : [{}]; }
    dispatchEvent(event: { type: string }) { emit(event.type, this, false); return true; }
  }
  class TestField extends TestElement {
    type = 'text'; readOnly = false; inputMode = ''; maxLength = -1; labels = [];
    private text = '';
    get value() { return this.text; }
    set value(next) { this.text = next; }
  }
  class TestButton extends TestElement {
    click() { this.clicks++; emit('click', this, false); }
  }
  class TestEvent { readonly type: string; constructor(type: string) { this.type = type; } }
  function emit(kind: string, target: TestElement, isTrusted = true) {
    listeners.get(kind)?.({ target, isTrusted });
  }
  const document = {
    addEventListener: (type: string, callback: (event: any) => void) => listeners.set(type, callback),
    querySelectorAll: (selector: string) => nodes.filter(node => selector === '[data-pane-sync="' + node.getAttribute('data-pane-sync') + '"]')
  };
  const window = {
    location: { href: 'http://localhost:3000/demo' },
    top: null as unknown,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', getPropertyValue: () => 'none' }),
  };
  window.top = window;
  const compiled = stripTypeScriptTypes(readFileSync(new URL('../preload/mirror-preload.cts', import.meta.url), 'utf8'));
  runInNewContext(compiled, { window, document, URL, Event: TestEvent, Element: TestElement,
    HTMLInputElement: TestField, HTMLTextAreaElement: TestField, HTMLButtonElement: TestButton,
    require: () => ({ ipcRenderer: {
      on: (name: string, callback: (event: unknown, ...args: any[]) => void) => ipc.set(name, callback),
      send: (...args: unknown[]) => sent.push(args)
    } })
  });
  return { window, TestField, TestButton, emit, ipc, sent };
}

test('preload mirrors opted-in trusted interactions and never re-emits synthetic apply events', () => {
  const { TestField, TestButton, emit, ipc, sent } = setupPreload();
  const query = new TestField({ 'data-pane-sync': 'query' });
  const button = new TestButton({ 'data-pane-sync': 'tab', type: 'button' });
  query.value = 'hello';
  emit('input', query);
  assert.equal(sent.length, 0);
  ipc.get('mirror:config')?.({}, true);
  emit('input', query);
  emit('click', button);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    ['mirror:event', { kind: 'input', key: 'query', value: 'hello' }],
    ['mirror:event', { kind: 'click', key: 'tab' }],
  ]);
  ipc.get('mirror:apply')?.({}, { kind: 'input', key: 'query', value: 'world' }, 'http://localhost:3000/demo');
  ipc.get('mirror:apply')?.({}, { kind: 'click', key: 'tab' }, 'http://localhost:3000/demo');
  assert.equal(query.value, 'world');
  assert.equal(button.clicks, 1);
  assert.equal(sent.length, 2);
});

test('preload blocks sensitive, hidden, duplicate, submit and mismatched-page controls', () => {
  const { TestField, TestButton, window, emit, ipc, sent } = setupPreload();
  const password = new TestField({ 'data-pane-sync': 'password' }); password.type = 'password'; password.value = 'secret';
  const otp = new TestField({ 'data-pane-sync': 'verify', autocomplete: 'one-time-code' }); otp.value = '000000';
  const hidden = new TestField({ 'data-pane-sync': 'hidden' }); hidden.hidden = true; hidden.value = 'secret';
  const duplicate = new TestField({ 'data-pane-sync': 'duplicate' }); new TestField({ 'data-pane-sync': 'duplicate' });
  const submit = new TestButton({ 'data-pane-sync': 'submit', type: 'submit' });
  const button = new TestButton({ 'data-pane-sync': 'tab', type: 'button' });
  ipc.get('mirror:config')?.({}, true);
  for (const input of [password, otp, hidden, duplicate]) emit('input', input);
  emit('click', submit);
  ipc.get('mirror:apply')?.({}, { kind: 'click', key: 'tab' }, 'http://localhost:3000/other');
  ipc.get('mirror:apply')?.({}, { kind: 'click', key: 'submit' }, 'http://localhost:3000/demo');
  ipc.get('mirror:apply')?.({}, { kind: 'input', key: 'verify', value: '999999' }, 'http://localhost:3000/demo');
  window.location.href = 'https://example.org/demo';
  emit('click', button);
  assert.equal(sent.length, 0);
  assert.equal(otp.value, '000000');
  assert.equal(submit.clicks, 0);
  assert.equal(button.clicks, 0);
});

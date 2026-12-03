import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parsePickField, samePickPage, validPickValue } from '../shared/picker.ts';

const appPage = 'https://example.org/store?q=2';

test('picker validates field descriptions, value size, and an exact HTTP(S) page', () => {
  assert.deepEqual(parsePickField({ kind: 'label', key: '상품 검색', tag: 'input' }), { kind: 'label', key: '상품 검색', tag: 'input' });
  for (const key of ['', ' ', 'a\n', 'a'.repeat(201)]) assert.equal(parsePickField({ kind: 'name', tag: 'input', key }), undefined);
  assert.equal(parsePickField({ kind: 'css', key: 'input', tag: 'input' }), undefined);
  assert.equal(parsePickField({ kind: 'id', key: 'save', tag: 'button' }), undefined);
  assert.equal(validPickValue(''), true);
  assert.equal(validPickValue('x'.repeat(2048)), true);
  assert.equal(validPickValue('x'.repeat(2049)), false);
  assert.equal(validPickValue('a\u0000b'), false);
  assert.equal(samePickPage(appPage, appPage + '#section'), false);
  assert.equal(samePickPage(appPage + '#/search', appPage + '#/search'), true);
  assert.equal(samePickPage(appPage, 'https://example.org/store?q=3'), false);
  assert.equal(samePickPage(appPage, 'https://example.org/other?q=2'), false);
  assert.equal(samePickPage(appPage, 'https://other.example.org/store?q=2'), false);
  assert.equal(samePickPage('https://foo:bar@example.org/', 'https://example.org/'), false);
  assert.equal(samePickPage('file:///tmp/demo', 'file:///tmp/demo'), false);
});

function mock() {
  type Handlers = (...args: any[]) => void;
  const ipc = new Map<string, Handlers>(), listeners = new Map<string, Handlers>(), observed: Handlers[] = [];
  const sent: unknown[][] = [];
  const fields: MockElement[] = [];
  class MockElement {
    attrs: Record<string, string>; type = ''; hidden = false; focused = false; textContent = '';
    children: MockElement[] = [];
    constructor(attrs: Record<string, string> = {}) { this.attrs = attrs; }
    getAttribute(key: string) { return this.attrs[key] ?? null; }
    hasAttribute(key: string) { return key in this.attrs; }
    matches(selector: string) { return selector === ':disabled' && this.hasAttribute('disabled'); }
    closest(selector: string) { return selector.startsWith('[hidden]') && this.hidden ? this : null; }
    getClientRects() { return this.hidden ? [] : [{}]; }
    querySelectorAll() { return this.children; }
    focus() { this.focused = true; }
    dispatchEvent(event: { type: string }) { return emit(event.type, this, false); }
  }
  class MockField extends MockElement {
    inputMode = ''; readOnly = false; maxLength = -1; labels: {textContent:string}[] = [];
    form: MockElement | null = null;
    readCount = 0;
    content = '';
    get value() { this.readCount++; return this.content; }
    set value(next: string) { this.content = next; }
  }
  class MockInput extends MockField { type = 'text'; constructor(attrs?: Record<string, string>) { super(attrs); fields.push(this); } }
  class MockArea extends MockField { constructor(attrs?: Record<string, string>) { super(attrs); fields.push(this); } }
  // Browser HTMLInputElement and HTMLTextAreaElement each own this accessor.
  for (const prototype of [MockInput.prototype, MockArea.prototype]) {
    Object.defineProperty(prototype, 'value', Object.getOwnPropertyDescriptor(MockField.prototype, 'value')!);
  }
  class EventMock { type: string; constructor(type: string) { this.type = type; } }
  class MutationMock {
    fn: Handlers;
    constructor(callback: Handlers) { this.fn = callback; }
    observe() { observed.push(this.fn); }
    disconnect() { const index = observed.indexOf(this.fn); if (index >= 0) observed.splice(index, 1); }
  }
  function emit(kind: string, target: MockElement, isTrusted = true, isComposing = false) {
    const event = {
      type: kind, target, isTrusted, isComposing, prevented: false, stopped: false,
      preventDefault: () => { event.prevented = true; },
      stopImmediatePropagation: () => { event.stopped = true; }
    };
    listeners.get(kind)?.(event);
    return event;
  }
  const document = {
    addEventListener: (type: string, cb: Handlers) => listeners.set(type, cb),
    getElementById: (id: string) => fields.find(field => field.attrs.id === id),
    querySelectorAll: (selector: string) => fields.filter(field => selector === 'input' ? field instanceof MockInput : field instanceof MockArea)
  };
  const window = {
    location: { href: appPage }, top: null as unknown,
    addEventListener: (type: string, cb: Handlers) => listeners.set(type, cb),
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', getPropertyValue: () => 'none' })
  };
  window.top = window;
  runInNewContext(stripTypeScriptTypes(readFileSync(new URL('../preload/picker-preload.cts', import.meta.url), 'utf8')), {
    require: () => ({ ipcRenderer: { on: (name: string, cb: Handlers) => ipc.set(name, cb), send: (...args: unknown[]) => sent.push(args) } }),
    window, document, URL, Element: MockElement, HTMLInputElement: MockInput, HTMLTextAreaElement: MockArea,
    Event: EventMock, MutationObserver: MutationMock, requestAnimationFrame: (cb: Handlers) => cb()
  });
  const received = () => JSON.parse(JSON.stringify(sent)) as unknown[][];
  return { ipc, emit, window, received, MockElement, MockInput, MockArea, mutate: () => observed.forEach(cb => cb()) };
}

test('trusted click picks without reading the initial text, and only the active matching field relays trusted typing', () => {
  const { ipc, received, emit, MockElement, MockInput } = mock();
  const source = new MockInput({ id: 'q' });
  source.value = 'existing';
  const unrelated = new MockInput({ id: 'elsewhere' });
  const link = new MockElement();
  ipc.get('picker:config')?.({}, { url: appPage, phase: 'picking' });
  assert.equal(emit('click', link).prevented, false);
  assert.equal(emit('click', source, false).prevented, false);
  const clicked = emit('click', source);
  assert.equal(clicked.prevented && clicked.stopped && source.focused, true);
  assert.equal(source.readCount, 0);
  const field = { kind: 'id', key: 'q', tag: 'input' };
  assert.deepEqual(received(), [['picker:picked', field]]);
  ipc.get('picker:config')?.({}, { url: appPage, phase: 'active', field });
  assert.deepEqual(received().at(-1), ['picker:match', true]);
  emit('input', unrelated);
  emit('input', source, false);
  assert.equal(source.readCount, 0);
  source.value = 'typed';
  emit('input', source);
  assert.deepEqual(received().at(-1), ['picker:input', { value: 'typed' }]);
  assert.equal(source.readCount, 1);
  ipc.get('picker:apply')?.({}, { url: appPage, field, value: 'copied' });
  assert.equal(source.content, 'copied');
  assert.equal(received().filter(([type]) => type === 'picker:input').length, 1, 'synthetic events cannot loop');
  ipc.get('picker:config')?.({}, null);
  ipc.get('picker:apply')?.({}, { url: appPage, field, value: 'stale' });
  assert.equal(source.content, 'copied');
});

test('label picks are retained across DOM changes, while duplicates and secret fields never synchronize', () => {
  const { ipc, received, emit, window, MockElement, MockInput, MockArea, mutate } = mock();
  const candidate = new MockArea();
  candidate.labels = [{ textContent: '세부 내용' }];
  ipc.get('picker:config')?.({}, { url: appPage, phase: 'picking' });
  emit('click', candidate);
  const field = { kind: 'label', key: '세부 내용', tag: 'textarea' };
  assert.deepEqual(received().at(-1), ['picker:picked', field]);

  ipc.get('picker:config')?.({}, { url: appPage, phase: 'active', field });
  const dupe = new MockArea();
  dupe.labels = [{ textContent: '세부 내용' }];
  dupe.hidden = true;
  mutate();
  assert.deepEqual(received().at(-1), ['picker:match', false]);
  ipc.get('picker:apply')?.({}, { url: appPage, field, value: 'ambiguous' });
  assert.equal(candidate.content, '');

  const login = new MockElement({ action: '/login' });
  const genericText = new MockInput({ id: 'field1' }); genericText.form = login;
  const password = new MockInput({ name: 'pw' }); password.type = 'password';
  const otp = new MockInput({ id: 'verify', autocomplete: 'one-time-code' });
  const credit = new MockInput({ id: 'num', autocomplete: 'cc-number' });
  const disabled = new MockInput({ id: 'off', disabled: '' });
  const size = received().length;
  ipc.get('picker:config')?.({}, { url: appPage, phase: 'picking' });
  for (const blocked of [genericText, password, otp, credit, disabled]) assert.equal(emit('click', blocked).prevented, false);
  assert.equal(received().length, size);
  window.location.href = appPage.replace('store', 'checkout');
  ipc.get('picker:config')?.({}, { url: window.location.href, phase: 'picking' });
  const innocuous = new MockInput({ id: 'normal' });
  assert.equal(emit('click', innocuous).prevented, false);
  assert.equal(received().length, size);
});


test('Hangul composition mirrors only once the input is committed', () => {
  const { ipc, received, emit, MockInput } = mock();
  const input = new MockInput({ id: 'word' });
  ipc.get('picker:config')?.({}, { url: appPage, phase: 'active', field: { kind: 'id', key: 'word', tag: 'input' } });
  input.value = '하';
  emit('input', input, true, true);
  assert.equal(received().filter(([name]) => name === 'picker:input').length, 0);
  input.value = '한글';
  emit('compositionend', input);
  assert.deepEqual(received().at(-1), ['picker:input', { value: '한글' }]);
});


test('matching inputs on separate hash routes neither relay nor receive text', () => {
  const { ipc, received, emit, window, MockInput } = mock();
  const input = new MockInput({ id: 'query' });
  const field = { kind: 'id', key: 'query', tag: 'input' };
  const scope = appPage + '#/search';
  window.location.href = appPage + '#/orders';
  ipc.get('picker:config')?.({}, { url: scope, phase: 'active', field });
  assert.deepEqual(received().at(-1), ['picker:match', false]);
  input.value = 'orders';
  emit('input', input);
  assert.equal(received().filter(([channel]) => channel === 'picker:input').length, 0);
  ipc.get('picker:apply')?.({}, { url: scope, field, value: 'search' });
  assert.equal(input.content, 'orders');
  window.location.href = scope;
  ipc.get('picker:config')?.({}, { url: scope, phase: 'active', field });
  assert.deepEqual(received().at(-1), ['picker:match', true]);
});

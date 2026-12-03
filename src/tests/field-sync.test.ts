import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { validateFieldSync, makeFieldScript } from '../shared/field-sync.ts';

class MockField {
  attrs: Record<string, string> = {};
  valueStored = '';
  events: MockInputEvent[] = [];
  maxLength = -1;
  type = 'text';
  disabled = false;
  readOnly = false;
  ancestorDisabled = false;
  hidden = false;
  loginForm = false;
  parentElement: MockField | null = null;
  get value() { return this.valueStored; }
  set value(value: string) { this.valueStored = value; }
  getAttribute(attribute: string) { return this.attrs[attribute] ?? null; }
  getClientRects() { return this.hidden ? [] : [1]; }
  matches() { return this.ancestorDisabled; }
  closest(selector: string) { return selector === 'form' && this.loginForm ? { querySelector: () => ({}) } : null; }
  dispatchEvent(event: MockInputEvent) { this.events.push(event); }
}
class MockInput extends MockField {
  get value() { return super.value; }
  set value(value: string) {
    super.value = this.type === 'number' && !/^\d+$/.test(value) ? '' : value;
  }
}
class MockTextArea extends MockField {
  get value() { return super.value; }
  set value(value: string) { super.value = value; }
}
class MockInputEvent {
  type: string;
  options: {bubbles: boolean};
  constructor(type: string, options: {bubbles: boolean}) { this.type = type; this.options = options; }
}

const origin = 'https://demo.example';
function fixture(fields: unknown[], options: {origin?: string; invalid?: boolean} = {}) {
  let lastSelector: string | undefined;
  const context = {
    location: { origin: options.origin ?? origin },
    document: { createElement: (tag: string) => tag === 'input' ? new MockInput() : new MockTextArea(), querySelectorAll: (s: string) => {
      lastSelector = s;
      if (options.invalid) throw new Error('Bad selector');
      return fields;
    } },
    HTMLInputElement: MockInput,
    HTMLTextAreaElement: MockTextArea,
    Event: MockInputEvent,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' })
  };
  return {
    run: (selector = '#search', value = 'same test text') => runInNewContext(makeFieldScript(origin, selector, value), context),
    lastSelector: () => lastSelector
  };
}

test('validates selector and value; an empty string is allowed to clear a field', () => {
  assert.deepEqual(validateFieldSync(' #note ', ''), { selector: '#note', value: '' });
  for (const [selector, value] of [['', 'text'], ['x'.repeat(513), ''], ['#input', 'x'.repeat(8193)], ['#input', null]]) {
    assert.throws(() => validateFieldSync(selector, value));
  }
});
test('checks the document origin before touching the DOM, and only fills an exact unique match', () => {
  const redirected = fixture([new MockInput()], { origin: 'https://demo.example:444' });
  assert.equal(redirected.run(), 'origin-mismatch');
  assert.equal(redirected.lastSelector(), undefined);
  assert.equal(fixture([]).run(), 'missing');
  assert.equal(fixture([], { invalid: true }).run(), 'invalid-selector');
  assert.equal(fixture([new MockInput(), new MockInput()]).run(), 'ambiguous');
});
test('uses native setters, treats quotes and newlines as data, and dispatches input only', () => {
  for (const field of [new MockInput(), new MockTextArea()]) {
    const target = fixture([field]);
    const selector = 'x"] ); throw new Error("selector construct"); //';
    const literal = '"); throw new Error("value construct"); //\n ';
    assert.equal(target.run(selector, literal), 'filled');
    assert.equal(target.lastSelector(), selector);
    assert.equal(field.valueStored, literal);
    assert.deepEqual(field.events.map(event => [event.type, event.options.bubbles]), [['input', true]]);
  }
});
test('does not fill unsupported controls, disabled or hidden fields, or credential-like controls', () => {
  for (const type of ['password', 'hidden', 'file', 'checkbox']) {
    const field = new MockInput(); field.type = type;
    assert.equal(fixture([field]).run(), 'unsupported');
    assert.equal(field.events.length, 0);
  }
  assert.equal(fixture([{}]).run(), 'unsupported');
  const number = new MockInput();
  number.type = 'number';
  number.valueStored = '12';
  assert.equal(fixture([number]).run('#search', 'not a number'), 'blocked');
  assert.equal(number.valueStored, '12');
  const hidden = new MockInput(); hidden.hidden = true;
  assert.equal(fixture([hidden]).run(), 'not-visible');
  for (const mutate of [
    (p: MockField) => { p.disabled = true; },
    (p: MockField) => { p.ancestorDisabled = true; },
    (p: MockField) => { p.readOnly = true; },
    (p: MockField) => { p.attrs.autocomplete = 'section-billing cc-number'; },
    (p: MockField) => { p.attrs.autocomplete = 'one-time-code'; },
    (p: MockField) => { p.attrs.id = 'smsVerificationCode'; },
    (p: MockField) => { p.loginForm = true; },
    (p: MockField) => { p.maxLength = 3; }
  ]) {
    const field = new MockInput(); mutate(field);
    assert.equal(fixture([field]).run(), 'blocked');
    assert.equal(field.valueStored, '');
    assert.equal(field.events.length, 0);
  }
});

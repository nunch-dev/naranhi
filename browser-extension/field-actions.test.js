import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import fs from 'node:fs';
import { fieldAction } from './field-actions.js';

class Field {
  attrs = {};
  localName = 'input';
  type = 'text';
  maxLength = -1;
  events = [];
  labels = [];
  getAttribute(key) { return this.attrs[key] ?? null; }
  matches() { return !!this.disabled; }
  closest() { return null; }
  getClientRects() { return this.hidden ? [] : [1]; }
  dispatchEvent(e) { this.events.push(e); }
}
class Input extends Field {
  #value = '';
  get value() { return this.#value; }
  set value(value) { this.#value = value; }
}
class TextArea extends Input {}
const url = 'https://test.example/search?tab=products#keywords';
const SEL = 'input[id=query]';
function fixture(elements, href = url) {
  let queries = 0;
  const context = {
    location: new URL(href),
    document: {
      querySelectorAll(selector) {
        queries++;
        if (selector === 'input,textarea') return elements;
        if (selector === SEL) return elements.filter(field => field.attrs.id === 'query');
        return [];
      },
      createElement(tag) { return tag === 'input' ? new Input() : new TextArea(); }
    },
    getComputedStyle: () => ({ opacity: '1', visibility: 'visible', display: 'block' }),
    HTMLInputElement: Input, HTMLTextAreaElement: TextArea, CSS: { escape: value => value }, Event
  };
  return {
    execute(...args) {
      return runInNewContext('(' + fieldAction.toString() + ')(...args)', { ...context, args });
    },
    count() { return queries; }
  };
}
function queryInput() {
  const el = new Input();
  el.attrs.id = 'query';
  return el;
}

test('manifest asks only for transient active-tab and utility permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});
test('same URL and field signature are required before the only input event', () => {
  const el = queryInput();
  const panel = fixture([el]);
  const inspected = panel.execute('inspect');
  assert.equal(inspected.fields.length, 1);
  assert.equal(inspected.fields[0].selector, SEL);
  const { signature } = inspected.fields[0];
  const value = '"test\'"); [not runnable]';
  assert.equal(panel.execute('fill', url, SEL, value, signature).status, 'filled');
  assert.equal(el.value, value);
  assert.deepEqual(el.events.map(event => [event.type, event.bubbles]), [['input', true]]);
  for (const other of [url.replace('products', 'people'), url.replace('keywords', 'details'), url.replace('https:', 'http:')]) {
    const route = fixture([el], other);
    assert.equal(route.execute('fill', url, SEL, 'skip', signature).status, 'page-mismatch');
    assert.equal(route.count(), 0);
  }
  assert.equal(panel.execute('fill', url, SEL, 'skip', 'different').status, 'blocked-field');
});
test('duplicate selector and password, payments, verification and hidden controls never fill', () => {
  const control = queryInput();
  const original = fixture([control]).execute('inspect').fields[0].signature;
  assert.equal(fixture([control, queryInput()]).execute('fill', url, SEL, 'skip', original).status, 'missing-or-ambiguous');
  for (const change of [
    element => { element.type = 'password'; },
    element => { element.attrs.autocomplete = 'section-a cc-number'; },
    element => { element.attrs.autocomplete = 'one-time-code'; },
    element => { element.attrs.name = 'loginUser'; },
    element => { element.hidden = true; },
  ]) {
    const el = queryInput();
    change(el);
    const panel = fixture([el]);
    assert.equal(panel.execute('inspect').fields.length, 0);
    assert.equal(panel.execute('fill', url, SEL, 'skip', original).status, 'blocked-field');
    assert.equal(el.events.length, 0);
  }
});

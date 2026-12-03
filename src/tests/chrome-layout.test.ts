import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { paneGrid } from '../shared/model.ts';

const css = readFileSync(new URL('../renderer/shell.css', import.meta.url), 'utf8');
function token(name: string) {
  const found = css.match(new RegExp('--' + name + ':\\s*([^;]+);'));
  assert.ok(found, name);
  return found[1].trim();
}
function luminance(hex: string) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const linear = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}
function contrast(first: string, second: string) {
  const values = [luminance(token(first)), luminance(token(second))].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}

test('light theme preserves legibility on chrome, canvas, address field and primary controls', () => {
  assert.match(css, /color-scheme: light/);
  assert.ok(luminance(token('canvas')) > .8);
  for (const [ink, surface] of [['text','surface'], ['muted','canvas'], ['muted','field'], ['muted','tabs'], ['on-accent','accent'], ['accent','accent-soft'], ['error','surface']]) {
    assert.ok(contrast(ink, surface) >= 4.5, ink + '/' + surface);
  }
});
test('browser bars and card toolbar stay aligned with native view bounds', () => {
  const top = ['tabs-height','address-height','notice-height','tray-height'].reduce((sum, key) => sum + parseInt(token(key), 10), 0);
  assert.equal(top, paneGrid.top);
  assert.equal(parseInt(token('pane-tools-height'), 10), paneGrid.toolsHeight);
});

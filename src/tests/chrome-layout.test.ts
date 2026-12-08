import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { paneGrid } from '../shared/model.ts';

const css = readFileSync(new URL('../renderer/styles/shell.css', import.meta.url), 'utf8');
const paneCardTsx = readFileSync(
  new URL('../renderer/features/canvas/PaneCard.tsx', import.meta.url),
  'utf8',
);
const presetTrayTsx = readFileSync(
  new URL('../renderer/features/presets/PresetTray.tsx', import.meta.url),
  'utf8',
);
const optionsTsx = readFileSync(
  new URL('../renderer/features/options/OptionsPage.tsx', import.meta.url),
  'utf8',
);
const customPresetsTsx = readFileSync(
  new URL('../renderer/features/presets/CustomPresetsPanel.tsx', import.meta.url),
  'utf8',
);
const topBarTsx = readFileSync(
  new URL('../renderer/features/toolbar/TopBar.tsx', import.meta.url),
  'utf8',
);

function block(selector: RegExp) {
  const found = css.match(selector);
  assert.ok(found, String(selector));
  return found[1];
}
function token(scope: string, name: string) {
  const found = scope.match(new RegExp('--' + name + ':\\s*([^;]+);'));
  assert.ok(found, name);
  return found[1].trim();
}
function luminance(hex: string) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const linear = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrast(scope: string, first: string, second: string) {
  const values = [luminance(token(scope, first)), luminance(token(scope, second))].toSorted(
    (a, b) => b - a,
  );
  return (values[0] + 0.05) / (values[1] + 0.05);
}

const contrastPairs = [
  ['text', 'surface'],
  ['text', 'chrome'],
  ['muted', 'canvas'],
  ['muted', 'chrome'],
  ['muted', 'field'],
  ['on-accent', 'accent'],
  ['accent-ink', 'accent-soft'],
  ['error', 'surface'],
] as const;

test('dark theme preserves legibility across studio surfaces and controls', () => {
  const dark = block(/:root\s*\{([^}]*)\}/);
  assert.match(dark, /color-scheme:\s*dark/);
  assert.ok(luminance(token(dark, 'canvas')) < 0.1);
  for (const [ink, surface] of contrastPairs) {
    assert.ok(contrast(dark, ink, surface) >= 4.5, 'dark ' + ink + '/' + surface);
  }
});

test('light theme preserves legibility across studio surfaces and controls', () => {
  const light = block(/:root\[data-theme="light"\]\s*\{([^}]*)\}/);
  assert.match(light, /color-scheme:\s*light/);
  assert.ok(luminance(token(light, 'canvas')) > 0.85);
  for (const [ink, surface] of contrastPairs) {
    assert.ok(contrast(light, ink, surface) >= 4.5, 'light ' + ink + '/' + surface);
  }
});

test('browser bars and card toolbar stay aligned with native view bounds', () => {
  const dark = block(/:root\s*\{([^}]*)\}/);
  const top = ['topbar-height', 'tray-height'].reduce(
    (sum, key) => sum + parseInt(token(dark, key), 10),
    0,
  );
  assert.equal(top, paneGrid.top);
  assert.equal(parseInt(token(dark, 'pane-tools-height'), 10), paneGrid.toolsHeight);
});

test('responsive canvas enforces horizontal-only scrolling and 360px minimum frame width', () => {
  const responsiveCanvas = block(/#canvas\.responsive\s*\{([^}]*)\}/);
  assert.match(responsiveCanvas, /overflow-x:\s*auto/);
  assert.match(responsiveCanvas, /overflow-y:\s*hidden/);
  const responsiveCard = block(/\.responsive \.pane-card\s*\{([^}]*)\}/);
  assert.match(responsiveCard, /min-width:\s*360px/);
});

test('shadcn studio components include orientation icons, tooltips, and settings tabs', () => {
  const previewPos = paneCardTsx.indexOf('className="frame-preview"');
  const rotatePos = paneCardTsx.indexOf('data-action="rotate"');
  assert.ok(
    previewPos > 0 && rotatePos > 0 && rotatePos < previewPos,
    'rotate control must stay in top pane-tools',
  );
  assert.match(paneCardTsx, /rotate-icon-landscape/);
  assert.match(paneCardTsx, /rotate-icon-portrait/);
  assert.match(paneCardTsx, /StudioTooltip/);

  assert.match(topBarTsx, /id="options-toggle"/);
  for (const tab of ['general', 'appearance', 'defaults', 'presets', 'about']) {
    assert.match(optionsTsx, new RegExp('data-options-tab="' + tab + '"'));
  }
  assert.match(customPresetsTsx, /id="custom-preset-form"/);
  assert.match(optionsTsx, /id="default-frames-list"/);
  assert.match(presetTrayTsx, /id="preset-search"/);
  assert.match(presetTrayTsx, /grid-cols-2/);
});

test('root keeps 16px rem scale while body sets base studio font size', () => {
  const root = block(/:root\s*\{([^}]*)\}/);
  assert.doesNotMatch(root, /\bfont(?:-size)?\s*:/);
  const html = block(/html\s*\{([^}]*)\}/);
  assert.match(html, /font-size:\s*16px/);
  const body = block(/body\s*\{([^}]*)\}/);
  assert.match(body, /font-size:\s*14px/);
});

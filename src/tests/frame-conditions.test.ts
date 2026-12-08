import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPageScheme, maxUserAgentLength, userAgentInput } from '../shared/frame-conditions.ts';

test('page scheme accepts only the three exact preference values', () => {
  for (const value of ['auto', 'light', 'dark']) assert.equal(isPageScheme(value), true);
  for (const value of ['system', 'Dark', '', null, undefined, 0])
    assert.equal(isPageScheme(value), false);
});

test('custom user agents accept trimmed printable ASCII and reject header-breaking input', () => {
  assert.equal(
    userAgentInput('  Mozilla/5.0 (Test) Custom/1.0  '),
    'Mozilla/5.0 (Test) Custom/1.0',
  );
  assert.equal(userAgentInput('   '), '');
  assert.equal(userAgentInput('x'.repeat(maxUserAgentLength)), 'x'.repeat(maxUserAgentLength));
  for (const value of [
    'x'.repeat(maxUserAgentLength + 1),
    'a\r\nX-Injected: 1',
    '모바일',
    null,
    1,
  ]) {
    assert.equal(userAgentInput(value), undefined);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPageScheme } from '../shared/frame-conditions.ts';

test('page scheme accepts only the three exact preference values', () => {
  for (const value of ['auto', 'light', 'dark']) assert.equal(isPageScheme(value), true);
  for (const value of ['system', 'Dark', '', null, undefined, 0]) assert.equal(isPageScheme(value), false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enableSafariWebDriver, runWithoutTerminal } from '../compat/safari-setup.ts';

test('Safari setup does not run any command without an explicit confirmation', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin', confirm: async () => false,
    run: async () => assert.fail('should not execute')
  }), 'cancelled');
});
test('unsupported platforms never ask for consent or run commands', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'linux', confirm: async () => assert.fail(), run: async () => assert.fail()
  }), 'unsupported');
});
test('consent takes the macOS dialog path only, with a fixed command and no password input', async () => {
  const seen: string[] = [];
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin',
    confirm: async () => { seen.push('confirmed'); return true; },
    run: async (executable, args) => {
      seen.push(executable);
      assert.deepEqual(args, ['-e', 'do shell script "/usr/bin/safaridriver --enable" with administrator privileges']);
    }
  }), 'configured');
  assert.deepEqual(seen, ['confirmed', '/usr/bin/osascript']);
});
test('macOS authentication cancel never falls back to a terminal command', async () => {
  const seen: string[] = [];
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin', confirm: async () => true,
    run: async executable => { seen.push(executable); throw new Error('User canceled. (-128)'); }
  }), 'cancelled');
  assert.deepEqual(seen, ['/usr/bin/osascript']);
});
test('unavailable system authentication falls back to manual Safari settings only', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin', confirm: async () => true,
    run: async () => { throw new Error('Authorization unavailable'); }
  }), 'manual');
});
test('setup helper has no stdin terminal or controlling tty', { skip: process.platform === 'win32' }, async () => {
  await runWithoutTerminal(process.execPath, ['-e', `
    if (process.stdin.isTTY) throw new Error('stdin is a TTY');
    const fs = require('node:fs');
    let fd;
    try { fd = fs.openSync('/dev/tty', 'r'); } catch (error) {
      if (!['ENXIO', 'ENODEV', 'ENOENT'].includes(error.code)) throw error;
    }
    if (fd !== undefined) {
      fs.closeSync(fd);
      throw new Error('controlling terminal is accessible');
    }
  `], 3000);
});

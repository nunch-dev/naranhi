import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enableSafariWebDriver } from '../compat/safari-setup.ts';

test('Safari setup does not run any command without an explicit confirmation', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin',
    confirm: async () => false,
    run: async () => assert.fail('should not execute')
  }), 'cancelled');
});
test('unsupported platforms never ask for consent or run commands', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'linux',
    confirm: async () => assert.fail(),
    run: async () => assert.fail()
  }), 'unsupported');
});
test('ordinary consent executes only Apple’s fixed setup command', async () => {
  const steps: string[] = [];
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin',
    confirm: async step => { steps.push(step); return true; },
    run: async (executable, args) => {
      assert.equal(executable, '/usr/bin/safaridriver');
      assert.deepEqual(args, ['--enable']);
      steps.push('executed');
    }
  }), 'configured');
  assert.deepEqual(steps, ['standard', 'executed']);
});
test('administrator path requires a separate explicit approval', async () => {
  const seen: string[] = [];
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin',
    confirm: async step => { seen.push(step); return step === 'standard'; },
    run: async executable => {
      seen.push(executable);
      throw new Error('Authorization was not granted');
    }
  }), 'cancelled');
  assert.deepEqual(seen, ['standard', '/usr/bin/safaridriver', 'administrator']);
});
test('approved admin fallback uses a fixed system prompt and never supplies a password', async () => {
  const seen: string[] = [];
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin', confirm: async () => true,
    run: async (executable, args) => {
      seen.push(executable);
      if (executable.endsWith('/safaridriver')) throw new Error('authentication required');
      assert.deepEqual(args, ['-e', 'do shell script "/usr/bin/safaridriver --enable" with administrator privileges']);
      throw new Error('User canceled. (-128)');
    }
  }), 'cancelled');
  assert.deepEqual(seen, ['/usr/bin/safaridriver', '/usr/bin/osascript']);
});
test('unrelated failures go to the manual instructions without asking for admin', async () => {
  assert.equal(await enableSafariWebDriver({
    platform: 'darwin', confirm: async step => step === 'standard' || assert.fail('unnecessary prompt'),
    run: async () => { throw new Error('safaridriver unavailable'); }
  }), 'manual');
});

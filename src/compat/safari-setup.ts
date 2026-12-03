import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export type SafariSetupResult = 'configured' | 'cancelled' | 'manual' | 'unsupported';

export type SafariSetupActions = {
  confirm: (step: 'standard' | 'administrator') => Promise<boolean>;
  run?: (executable: string, args: readonly string[], timeout: number) => Promise<void>;
  platform?: string;
};
const direct = '/usr/bin/safaridriver';
const administrator = '/usr/bin/osascript';
// AppleScript is only used after a second explicit confirmation. The command
// is fixed and cannot include a URL, user-provided text, password or shell args.
const adminScript = 'do shell script "/usr/bin/safaridriver --enable" with administrator privileges';
const execAsync = promisify(execFile);
const execCommand = async (executable: string, args: readonly string[], timeout: number) => {
  const child = execAsync(executable, [...args], { timeout, maxBuffer: 16_384 });
  child.child.stdin?.end();
  await child;
};

function errorText(error: unknown) {
  if (!error || typeof error !== 'object') return '';
  const { message, stderr } = error as { message?: unknown; stderr?: unknown };
  return [message, stderr].filter(value => typeof value === 'string').join(' ');
}

export async function enableSafariWebDriver({ confirm, run = execCommand, platform = process.platform }: SafariSetupActions): Promise<SafariSetupResult> {
  if (platform !== 'darwin') return 'unsupported';
  if (!await confirm('standard')) return 'cancelled';
  try {
    await run(direct, ['--enable'], 60_000);
    return 'configured';
  } catch (error) {
    const details = errorText(error);
    if (/cancel(?:led|ed)|취소|\(-128\)/i.test(details)) return 'cancelled';
    if (!/authoriz|authenticat|privileg|administrator|permission|not permitted|sudo|인증|관리자|권한/i.test(details)) return 'manual';
  }
  if (!await confirm('administrator')) return 'cancelled';
  try {
    await run(administrator, ['-e', adminScript], 120_000);
    return 'configured';
  } catch (error) {
    return /cancel(?:led|ed)|취소|\(-128\)/i.test(errorText(error)) ? 'cancelled' : 'manual';
  }
}

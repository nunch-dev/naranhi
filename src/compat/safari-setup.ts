import { spawn } from 'node:child_process';

export type SafariSetupResult = 'configured' | 'cancelled' | 'manual' | 'unsupported';
export type SafariSetupActions = {
  confirm: () => Promise<boolean>;
  run?: (executable: string, args: readonly string[], timeout: number) => Promise<void>;
  platform?: string;
};

// The fixed command runs only through macOS authorization. A direct
// safaridriver --enable can ask the inherited terminal for credentials.
const adminScript = 'do shell script "/usr/bin/safaridriver --enable" with administrator privileges';

export function runWithoutTerminal(executable: string, args: readonly string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // Closing stdin alone is insufficient: a child in the same session may
    // still open /dev/tty. Give the helper its own session, with no tty.
    const child = spawn(executable, [...args], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let details = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Safari 설정 응답 시간이 초과됐어요.'));
    }, timeout);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => { details = (details + text).slice(-16384); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(details.trim() || 'Safari 설정 명령을 완료하지 못했어요.'));
    });
  });
}

export async function enableSafariWebDriver({ confirm, run = runWithoutTerminal, platform = process.platform }: SafariSetupActions): Promise<SafariSetupResult> {
  if (platform !== 'darwin') return 'unsupported';
  if (!await confirm()) return 'cancelled';
  try {
    await run('/usr/bin/osascript', ['-e', adminScript], 120_000);
    return 'configured';
  } catch (error) {
    if (error instanceof Error && /cancel(?:led|ed)|취소|\(-128\)/i.test(error.message)) return 'cancelled';
    return 'manual';
  }
}

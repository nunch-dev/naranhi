import { app } from 'electron';

export function resolveShellURL(): string {
  const devURL = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined;
  if (devURL) return new URL(devURL).href;
  return new URL('../renderer/index.html', import.meta.url).href;
}

export function isTrustedShellURL(candidate: string | undefined): boolean {
  if (!candidate) return false;
  const expected = resolveShellURL();
  if (candidate === expected) return true;
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    try {
      const actual = new URL(candidate);
      const dev = new URL(expected);
      return (
        actual.origin === dev.origin &&
        (actual.pathname === '/' || actual.pathname === '/index.html')
      );
    } catch {
      return false;
    }
  }
  return false;
}

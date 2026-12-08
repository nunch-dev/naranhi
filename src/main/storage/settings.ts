import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultSettings, sanitizeSettings } from '../../shared/settings.ts';
import type { AppSettings } from '../../shared/settings.ts';

const settingsFile = 'settings.json';

export async function loadSettings(userDataDir: string): Promise<AppSettings> {
  try {
    const raw = await readFile(join(userDataDir, settingsFile), 'utf8');
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

export async function saveSettings(userDataDir: string, settings: AppSettings): Promise<void> {
  await mkdir(userDataDir, { recursive: true });
  await writeFile(
    join(userDataDir, settingsFile),
    JSON.stringify(settings, null, 2) + '\n',
    'utf8',
  );
}

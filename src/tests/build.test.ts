import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, copyFile, cp, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const project = new URL('../../', import.meta.url);
const isModule = (path: string) => /\.[cm]?js$/.test(path);

test('a fresh electron-vite build produces runnable main, isolated sandbox preloads, and strict renderer assets', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'pane-workbench-build-'));
  try {
    await cp(new URL('src/', project), join(temp, 'src'), { recursive: true });
    await copyFile(new URL('package.json', project), join(temp, 'package.json'));
    await copyFile(
      new URL('electron.vite.config.ts', project),
      join(temp, 'electron.vite.config.ts'),
    );
    await copyFile(new URL('tsconfig.json', project), join(temp, 'tsconfig.json'));
    await symlink(fileURLToPath(new URL('node_modules', project)), join(temp, 'node_modules'));

    await run(join(temp, 'node_modules/.bin/electron-vite'), ['build'], { cwd: temp });

    const manifest = JSON.parse(await readFile(join(temp, 'package.json'), 'utf8'));
    const appEntry = resolve(temp, manifest.main);
    await access(appEntry);
    await run(process.execPath, ['--check', appEntry]);

    const shellPreload = join(temp, 'out/preload/shell.cjs');
    const guestPreload = join(temp, 'out/preload/guest-actions.cjs');
    for (const preloadFile of [shellPreload, guestPreload]) {
      await access(preloadFile);
      await run(process.execPath, ['--check', preloadFile]);
      const source = await readFile(preloadFile, 'utf8');
      assert.doesNotMatch(
        source,
        /\brequire\(\s*['"]\.\.?\//,
        `${preloadFile} must be self-contained for sandbox mode`,
      );
    }

    const indexPath = join(temp, 'out/renderer/index.html');
    const html = await readFile(indexPath, 'utf8');
    assert.doesNotMatch(html, /id="(?:mirror-)?demo"/);
    assert.match(html, /script-src 'self'/);
    assert.doesNotMatch(html, /'unsafe-inline'/);

    const assets = [...html.matchAll(/(?:src|href)="(\.[^"]+)"/g)].map(([, ref]) =>
      resolve(dirname(indexPath), ref),
    );
    assert.ok(assets.length >= 2);
    await Promise.all(assets.map(path => access(path)));

    const visited = new Set<string>();
    const pending = [appEntry];
    while (pending.length) {
      const file = pending.pop()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const source = await readFile(file, 'utf8');
      const refs = [
        ...source.matchAll(
          /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)['"](\.\.?\/[^'"]+)['"]/g,
        ),
        ...source.matchAll(/new URL\(\s*['"](\.\.?\/[^'"]+)['"],\s*import\.meta\.url\)/g),
      ].map(([, ref]) => resolve(dirname(file), ref));
      for (const ref of refs) {
        await access(ref).catch(() => assert.fail(`${file} references missing ${ref}`));
        if (isModule(ref)) pending.push(ref);
      }
    }
    assert.ok(visited.size >= 1);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

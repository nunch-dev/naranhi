import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, copyFile, cp, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const project = new URL('../../', import.meta.url);

test('a fresh build resolves the app entry, shared modules and UI assets under dist', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'pane-workbench-build-'));
  try {
    await cp(new URL('src/', project), join(temp, 'src'), { recursive: true });
    await copyFile(new URL('package.json', project), join(temp, 'package.json'));
    await symlink(fileURLToPath(new URL('node_modules', project)), join(temp, 'node_modules'));
    await run(process.execPath, [join(temp, 'src/build.mjs')], { cwd: tmpdir() });

    const manifest = JSON.parse(await readFile(join(temp, 'package.json'), 'utf8'));
    const appEntry = join(temp, manifest.main);
    const main = await readFile(appEntry, 'utf8');
    assert.match(main, /from '\.\.\/shared\/model\.js'/);
    const entries = [
      ...main.matchAll(/from '([.][^']+)'/g),
      ...main.matchAll(/new URL\('([.][^']+)', import\.meta\.url\)/g),
    ].map(([, ref]) => resolve(dirname(appEntry), ref));
    assert.ok(entries.length >= 8);
    await Promise.all(entries.map(file => access(file)));

    const shellPath = join(temp, 'dist/renderer/shell.html');
    const shell = await readFile(shellPath, 'utf8');
    assert.doesNotMatch(shell, /id="(?:mirror-)?demo"/);
    const assets = [...shell.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(([, ref]) => resolve(dirname(shellPath), ref));
    assert.equal(assets.length, 2);
    await Promise.all(assets.map(path => access(path)));
    for (const file of [appEntry, ...entries.filter(path => path.endsWith('.cjs')), ...assets.filter(path => path.endsWith('.js'))]) {
      await run(process.execPath, ['--check', file]);
    }

    const isModule = (path: string) => /\.[cm]?js$/.test(path);
    const visited = new Set<string>();
    const pending = [appEntry, ...entries.filter(isModule), ...assets.filter(isModule)];
    while (pending.length) {
      const file = pending.pop()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const source = await readFile(file, 'utf8');
      const refs = [
        ...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)['"](\.\.?\/[^'"]+)['"]/g),
        ...source.matchAll(/new URL\(\s*['"](\.\.?\/[^'"]+)['"],\s*import\.meta\.url\)/g),
      ].map(([, ref]) => resolve(dirname(file), ref));
      for (const ref of refs) {
        await access(ref).catch(() => assert.fail(`${file} references missing ${ref}`));
        if (isModule(ref)) pending.push(ref);
      }
    }
    assert.ok(visited.size > entries.filter(isModule).length, 'The import walk must reach modules beyond the app entry');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

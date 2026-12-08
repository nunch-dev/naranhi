import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as esbuild from 'esbuild';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const source = new URL('./', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const root = fileURLToPath(new URL('../', source));
const read = path => readFile(new URL(path, source), 'utf8');
const write = (path, content) => writeFile(new URL(path, output), content);

await Promise.all(['main', 'shared', 'renderer', 'preload', 'assets'].map(dir =>
  mkdir(new URL(dir + '/', output), { recursive: true })
));
for (const file of ['main/main', 'main/capture-all', 'main/demo', 'main/frame-console', 'main/frame-order', 'main/frame-scene', 'main/settings', 'main/verify-capture-all', 'shared/model', 'shared/devices', 'shared/frames',
  'shared/actions', 'shared/settings', 'shared/grid-layout', 'shared/pane-label', 'shared/frame-conditions', 'main/verify-frame-conditions', 'main/verify-sync-toggles', 'main/verify-console', 'main/verify-desktop']) {
  const compiled = stripTypeScriptTypes(await read(file + '.ts'))
    .replace(/from '(\.\.?\/[\w/-]+)\.ts'/g, "from '$1.js'");
  await write(file + '.js', compiled);
}

await write('preload/preload.cjs', stripTypeScriptTypes(await read('preload/preload.cts')));
const actions = stripTypeScriptTypes(await read('shared/actions.ts')).replace(/^export /gm, '');
const actionPreload = stripTypeScriptTypes(await read('preload/action-preload.cts'))
  .replace(/^import .* from '\.\.\/shared\/actions\.ts';$/gm, '');
await write('preload/action-preload.cjs', '(() => {\n' + actions + '\n' + actionPreload + '\n})();\n');

const tailwindBin = join(dirname(require.resolve('@tailwindcss/cli/package.json')), 'dist/index.mjs');
await Promise.all([
  esbuild.build({
    entryPoints: [fileURLToPath(new URL('./renderer/main.tsx', source))],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome130'],
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    outfile: fileURLToPath(new URL('./renderer/shell.js', output)),
  }),
  exec(process.execPath, [
    tailwindBin,
    '-i', fileURLToPath(new URL('./renderer/shell.css', source)),
    '-o', fileURLToPath(new URL('./renderer/shell.css', output)),
  ], { cwd: root }),
  copyFile(new URL('./renderer/shell.html', source), new URL('./renderer/shell.html', output)),
  copyFile(new URL('./assets/icon.png', source), new URL('./assets/icon.png', output)),
  copyFile(new URL('./assets/icon.icns', source), new URL('./assets/icon.icns', output)),
  copyFile(new URL('./assets/icon.svg', source), new URL('./assets/icon.svg', output)),
]);

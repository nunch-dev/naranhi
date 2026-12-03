import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = new URL('./', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const read = path => readFile(new URL(path, source), 'utf8');
const write = (path, content) => writeFile(new URL(path, output), content);

await Promise.all(['main', 'shared', 'renderer', 'preload'].map(dir =>
  mkdir(new URL(dir + '/', output), { recursive: true })
));
for (const file of ['main/main', 'main/demo', 'main/frame-order', 'shared/model', 'shared/devices', 'shared/frames',
  'shared/actions']) {
  const compiled = stripTypeScriptTypes(await read(file + '.ts'))
    .replace(/from '(\.\.?\/[\w/-]+)\.ts'/g, "from '$1.js'");
  await write(file + '.js', compiled);
}

await write('preload/preload.cjs', stripTypeScriptTypes(await read('preload/preload.cts')));
const actions = stripTypeScriptTypes(await read('shared/actions.ts')).replace(/^export /gm, '');
const actionPreload = stripTypeScriptTypes(await read('preload/action-preload.cts'))
  .replace(/^import .* from '\.\.\/shared\/actions\.ts';$/gm, '');
await write('preload/action-preload.cjs', '(() => {\n' + actions + '\n' + actionPreload + '\n})();\n');

// Bundle the small renderer as a classic script for file:// without module CORS.
const frameBody = stripTypeScriptTypes(await read('shared/frames.ts')).replace(/^export /gm, '');
const shellBody = stripTypeScriptTypes(await read('renderer/shell.ts'))
  .replace(/^import .* from '\.\.\/shared\/frames\.ts';$/gm, '');
await write('renderer/shell.js', '(() => {\n' + frameBody + '\n' + shellBody + '\n})();\n');
await Promise.all(['renderer/shell.html', 'renderer/shell.css'].map(path =>
  copyFile(new URL(path, source), new URL(path, output))
));

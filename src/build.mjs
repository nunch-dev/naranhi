import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = new URL('./', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const read = path => readFile(new URL(path, source), 'utf8');
const write = (path, content) => writeFile(new URL(path, output), content);

await Promise.all(['main', 'shared', 'renderer', 'preload', 'compat'].map(dir =>
  mkdir(new URL(dir + '/', output), { recursive: true })
));
for (const file of ['main/main', 'main/demo', 'shared/model', 'shared/devices', 'shared/frames',
  'shared/field-sync', 'shared/mirror', 'shared/picker', 'compat/probe', 'compat/compare', 'compat/chrome', 'compat/safari', 'compat/safari-setup']) {
  const compiled = stripTypeScriptTypes(await read(file + '.ts'))
    .replace(/from '(\.\.?\/[\w/-]+)\.ts'/g, "from '$1.js'");
  await write(file + '.js', compiled);
}

await write('preload/preload.cjs', stripTypeScriptTypes(await read('preload/preload.cts')));
const panePreloads = await Promise.all(['mirror-preload', 'picker-preload'].map(async name => {
  const body = stripTypeScriptTypes(await read('preload/' + name + '.cts'));
  return '(() => {\n' + body + '\n})();\n';
}));
await write('preload/mirror-preload.cjs', panePreloads.join(''));

// Bundle the small renderer as a classic script for file:// without module CORS.
const frameBody = stripTypeScriptTypes(await read('shared/frames.ts')).replace(/^export /gm, '');
const shellBody = stripTypeScriptTypes(await read('renderer/shell.ts'))
  .replace(/^import .* from '\.\.\/shared\/frames\.ts';$/gm, '');
await write('renderer/shell.js', '(() => {\n' + frameBody + '\n' + shellBody + '\n})();\n');
await Promise.all(['renderer/shell.html', 'renderer/shell.css'].map(path =>
  copyFile(new URL(path, source), new URL(path, output))
));

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
await mkdir('dist', { recursive: true });
for (const file of ['main', 'model', 'demo', 'devices', 'frames', 'field-sync', 'mirror', 'picker']) {
  const source = await readFile(file + '.ts', 'utf8');
  const compiled = stripTypeScriptTypes(source).replace(/from '(\.\/[a-z-]+)\.ts'/g, "from '$1.js'");
  await writeFile('dist/' + file + '.js', compiled);
}

await writeFile('dist/preload.cjs', stripTypeScriptTypes(await readFile('preload.cts', 'utf8')));
const panePreloads = await Promise.all(['mirror-preload', 'picker-preload'].map(async name => {
  const body = stripTypeScriptTypes(await readFile(name + '.cts', 'utf8'));
  return '(() => {\n' + body + '\n})();\n';
}));
await writeFile('dist/mirror-preload.cjs', panePreloads.join(''));

// Bundle the small renderer with shared geometry as a classic script; local
// file:// pages cannot rely on browser ES module requests passing CORS.
const frameSource = await readFile('frames.ts', 'utf8');
const shellSource = await readFile('shell.ts', 'utf8');
const frameBody = stripTypeScriptTypes(frameSource).replace(/^export /gm, '');
const shellBody = stripTypeScriptTypes(shellSource).replace(/^import .* from '\.\/frames\.ts';$/gm, '');
await writeFile('dist/shell.js', '(() => {\n' + frameBody + '\n' + shellBody + '\n})();\n');

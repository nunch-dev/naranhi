import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
await mkdir('dist', { recursive: true });
for (const file of ['main', 'model', 'demo', 'shell', 'devices']) {
  const source = await readFile(file + '.ts', 'utf8');
  const compiled = stripTypeScriptTypes(source).replace(/from '(\.\/[a-z]+)\.ts'/g, "from '$1.js'");
  await writeFile('dist/' + file + '.js', compiled);
}

await writeFile('dist/preload.cjs', stripTypeScriptTypes(await readFile('preload.cts', 'utf8')));

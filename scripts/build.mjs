import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist', 'vault-homepage');

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: ['src/main.ts'],
  outfile: path.join(outDir, 'main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  logLevel: 'info',
  legalComments: 'none',
  charset: 'utf8',
});

for (const file of ['manifest.json', 'versions.json']) {
  await cp(path.join(root, file), path.join(outDir, file));
}
await cp(path.join(root, 'src', 'styles.css'), path.join(outDir, 'styles.css'));
await cp(path.join(root, 'assets'), path.join(outDir, 'assets'), { recursive: true });

const bundle = path.join(outDir, 'main.js');
const info = await stat(bundle);
console.log(`Built ${path.relative(root, bundle)} (${(info.size / 1024).toFixed(1)} kB)`);
const manifest = JSON.parse(await readFile(path.join(outDir, 'manifest.json'), 'utf8'));
console.log(`Plugin: ${manifest.name} v${manifest.version} [${manifest.id}]`);

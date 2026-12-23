import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist', 'vault-homepage');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
};

const vaultOption = option('vault', process.env.OBSIDIAN_VAULT ?? '');
if (!vaultOption) {
  console.error('Usage: node scripts/deploy.mjs --vault="<path to your Obsidian vault>"');
  console.error('You can also set the OBSIDIAN_VAULT environment variable.');
  process.exit(1);
}
const vault = path.resolve(vaultOption);
const pluginId = 'vault-homepage';
const interval = Number(option('interval', '24'));
const mode = option('mode', 'flow');
const obsidianDir = path.join(vault, '.obsidian');
const pluginDir = path.join(obsidianDir, 'plugins', pluginId);

if (!existsSync(obsidianDir)) {
  throw new Error(`Not an Obsidian vault (missing .obsidian): ${vault}`);
}
if (!existsSync(path.join(dist, 'main.js'))) {
  throw new Error('dist/vault-homepage/main.js is missing. Run npm run build first.');
}

await mkdir(pluginDir, { recursive: true });
for (const file of ['main.js', 'styles.css', 'manifest.json']) {
  await cp(path.join(dist, file), path.join(pluginDir, file));
}
await cp(path.join(dist, 'assets'), path.join(pluginDir, 'assets'), { recursive: true });

// A first-run data.json only. Later changes made in the settings tab are preserved.
const dataPath = path.join(pluginDir, 'data.json');
if (!existsSync(dataPath)) {
  const defaults = {
    vaultImage: '',
    titleOverride: '',
    backgroundMode: mode,
    backgroundEnabled: true,
    backgroundInterval: Number.isFinite(interval) ? interval : 24,
    wallpaperFolder: '',
    wallpaperShuffle: true,
    openOnStartup: true,
    focusSearchOnOpen: true,
    showClock: true,
    reduceMotion: false,
  };
  await writeFile(dataPath, `${JSON.stringify(defaults, null, 2)}\n`, 'utf8');
}

const communityPath = path.join(obsidianDir, 'community-plugins.json');
let enabled = [];
try {
  enabled = JSON.parse(await readFile(communityPath, 'utf8'));
  if (!Array.isArray(enabled)) enabled = [];
} catch {
  enabled = [];
}
if (!enabled.includes(pluginId)) {
  enabled.push(pluginId);
  await writeFile(communityPath, `${JSON.stringify(enabled, null, 2)}\n`, 'utf8');
}

const info = await stat(path.join(pluginDir, 'main.js'));
console.log(`Deployed 曜石主页 to ${pluginDir}`);
console.log(`main.js ${(info.size / 1024).toFixed(1)} kB · enabled plugins: ${enabled.join(', ')}`);

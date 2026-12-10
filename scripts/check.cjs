const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateChannelCatalog } = require('../src/shared/channel-catalog.cjs');

const root = path.resolve(__dirname, '..');
const syntaxRoots = ['main.cjs', 'preload.cjs', 'src', 'scripts', 'test', 'renderer/modules'];

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(item => {
    const fullPath = path.join(directory, item.name);
    return item.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

const files = syntaxRoots.flatMap(entry => {
  const absolute = path.join(root, entry);
  return fs.statSync(absolute).isFile() ? [absolute] : walk(absolute);
}).filter(file => /\.(?:cjs|mjs)$/.test(file));
files.push(path.join(root, 'renderer/app.mjs'));

for (const file of new Set(files)) {
  const result = spawnSync(process.execPath, ['--check', file], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout);
    process.exit(result.status || 1);
  }
}

const catalog = JSON.parse(fs.readFileSync(path.join(root, 'src/shared/channels.json'), 'utf8'));
const channels = validateChannelCatalog(catalog);
if (channels.length !== 4) throw new Error(`Expected four configured channels, found ${channels.length}.`);
console.log(`Checked ${new Set(files).size} JavaScript modules and ${channels.length} channel records.`);

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const targetDir = path.join(root, 'renderer', 'vendor');
const hlsDir = path.join(root, 'node_modules', 'hls.js');

if (!fs.existsSync(path.join(hlsDir, 'dist', 'hls.min.js'))) {
  console.error('hls.js is missing. Run npm install first.');
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(path.join(hlsDir, 'dist', 'hls.min.js'), path.join(targetDir, 'hls.min.js'));
fs.copyFileSync(path.join(hlsDir, 'LICENSE'), path.join(targetDir, 'HLS-LICENSE.txt'));
console.log('Bundled hls.js into renderer/vendor.');

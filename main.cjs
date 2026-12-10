const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { createStreamProxy } = require('./stream-proxy.cjs');

const APP_SCHEME = 'northsignal';
const APP_ORIGIN = `${APP_SCHEME}://app`;
const STREAM_SOURCE_URLS = [
  'https://stream.intchoson.com/kctv/index.m3u8',
  'https://stream.intchoson.com/kctv/main_stream.m3u8',
  'https://live.koryocdn.org/kctv/index.m3u8',
  'https://tv.intchoson.com/kctv/main_stream.m3u8',
  'https://live.koryocdn.org/ryongnamsan/index.m3u8',
  'https://live.koryocdn.org/mansudae/index.m3u8',
  'https://live.koryocdn.org/sports/index.m3u8'
];
const streamProxy = createStreamProxy({ appOrigin: APP_ORIGIN, allowedSources: STREAM_SOURCE_URLS });
const assetRoot = path.join(__dirname, 'renderer');
const openRecordings = new Map();
let mainWindow;
let settings = null;

protocol.registerSchemesAsPrivileged([{
  scheme: APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);

function defaults() {
  return {
    screenshotDir: path.join(app.getPath('pictures'), 'North Signal', 'Screenshots'),
    recordingDir: path.join(app.getPath('videos'), 'North Signal', 'Recordings'),
    autoFailover: true,
    recentCaptures: []
  };
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

async function loadSettings() {
  try {
    const parsed = JSON.parse(await fsp.readFile(settingsFile(), 'utf8'));
    settings = { ...defaults(), ...parsed };
  } catch {
    settings = defaults();
  }
}

async function persistSettings() {
  const destination = settingsFile();
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  await fsp.writeFile(destination, JSON.stringify(settings, null, 2), 'utf8');
}

function isTrustedSender(event) {
  try {
    const senderUrl = new URL(event.senderFrame?.url || event.sender.getURL());
    return senderUrl.protocol === `${APP_SCHEME}:` && senderUrl.host === 'app';
  } catch {
    return false;
  }
}

function guardIpc(event) {
  if (!isTrustedSender(event)) throw new Error('Blocked an untrusted IPC sender.');
}

function safeFilename(value, extension) {
  const base = path.basename(String(value || 'capture'))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.+$/g, '')
    .slice(0, 120) || 'capture';
  const suffix = extension.startsWith('.') ? extension : `.${extension}`;
  return base.toLowerCase().endsWith(suffix.toLowerCase()) ? base : `${base}${suffix}`;
}

function directoryFor(kind) {
  if (kind === 'screenshot') return settings.screenshotDir;
  if (kind === 'recording') return settings.recordingDir;
  throw new Error('Unknown capture type.');
}

async function uniquePath(folder, filename) {
  await fsp.mkdir(folder, { recursive: true });
  const ext = path.extname(filename);
  const stem = path.basename(filename, ext);
  let candidate = path.join(folder, filename);
  let suffix = 2;
  while (await fsp.access(candidate).then(() => true).catch(() => false)) {
    candidate = path.join(folder, `${stem} (${suffix++})${ext}`);
  }
  return candidate;
}

function recordFor(pathname, kind, channel, filename, size) {
  return {
    path: pathname,
    filename: path.basename(pathname),
    kind,
    channel: String(channel || 'KCTV').slice(0, 24),
    size: Number(size || 0),
    createdAt: new Date().toISOString()
  };
}

async function addRecent(item) {
  settings.recentCaptures = [item, ...(settings.recentCaptures || []).filter(old => old.path !== item.path)].slice(0, 200);
  await persistSettings();
}

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ({
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.txt': 'text/plain; charset=utf-8'
  })[ext] || 'application/octet-stream';
}

async function serveApp(request) {
  const url = new URL(request.url);
  if (url.host === 'app' && url.pathname.startsWith('/__stream/')) {
    return streamProxy.handle(request, url);
  }
  if (url.host !== 'app' || !['GET', 'HEAD'].includes(request.method)) {
    return new Response('Not found', { status: 404 });
  }

  let requested;
  try { requested = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'; }
  catch { return new Response('Bad path', { status: 400 }); }
  const resolved = path.resolve(assetRoot, requested);
  const relative = path.relative(assetRoot, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    const bytes = await fsp.readFile(resolved);
    const headers = { 'content-type': contentType(resolved), 'x-content-type-options': 'nosniff' };
    if (path.basename(resolved).toLowerCase() === 'index.html') {
      headers['content-security-policy'] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: https:; connect-src 'self' https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'";
      headers['cache-control'] = 'no-store';
    }
    return new Response(request.method === 'HEAD' ? null : bytes, { headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

function isAllowedCapturePath(filePath) {
  const candidate = path.resolve(filePath);
  return (settings.recentCaptures || []).some(item => path.resolve(item.path) === candidate)
    || [settings.screenshotDir, settings.recordingDir].some(folder => {
      const relative = path.relative(path.resolve(folder), candidate);
      return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    });
}

function setupIpc() {
  ipcMain.handle('window:minimize', event => {
    guardIpc(event);
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle('window:toggle-maximize', event => {
    guardIpc(event);
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return false;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return window.isMaximized();
  });

  ipcMain.handle('window:close', event => {
    guardIpc(event);
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle('window:is-maximized', event => {
    guardIpc(event);
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() || false;
  });

  ipcMain.handle('stream:open', (event, sourceUrl) => {
    guardIpc(event);
    return streamProxy.open(sourceUrl);
  });

  ipcMain.handle('stream:close', (event, sessionId) => {
    guardIpc(event);
    return streamProxy.close(sessionId);
  });

  ipcMain.handle('settings:get', async event => {
    guardIpc(event);
    return { ...settings };
  });

  ipcMain.handle('settings:set-auto-failover', async (event, value) => {
    guardIpc(event);
    settings.autoFailover = Boolean(value);
    await persistSettings();
    return settings.autoFailover;
  });

  ipcMain.handle('settings:choose-directory', async (event, kind) => {
    guardIpc(event);
    const key = kind === 'screenshot' ? 'screenshotDir' : kind === 'recording' ? 'recordingDir' : null;
    if (!key) throw new Error('Unknown directory type.');
    const result = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'screenshot' ? '選擇截圖資料夾' : '選擇錄影資料夾',
      defaultPath: settings[key],
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    settings[key] = path.resolve(result.filePaths[0]);
    await persistSettings();
    return { canceled: false, settings: { ...settings } };
  });

  ipcMain.handle('capture:save-screenshot', async (event, payload) => {
    guardIpc(event);
    if (!payload || !(payload.data instanceof ArrayBuffer) || payload.data.byteLength > 80 * 1024 * 1024) {
      throw new Error('Screenshot payload is invalid or too large.');
    }
    const filename = safeFilename(payload.filename, '.png');
    const destination = await uniquePath(directoryFor('screenshot'), filename);
    await fsp.writeFile(destination, Buffer.from(payload.data), { flag: 'wx' });
    const stat = await fsp.stat(destination);
    const item = recordFor(destination, 'screenshot', payload.channel, filename, stat.size);
    await addRecent(item);
    return item;
  });

  ipcMain.handle('capture:start-recording', async (event, payload) => {
    guardIpc(event);
    const filename = safeFilename(payload?.filename, '.webm');
    const destination = await uniquePath(directoryFor('recording'), filename);
    const id = randomUUID();
    const stream = fs.createWriteStream(destination, { flags: 'wx' });
    await new Promise((resolve, reject) => {
      stream.once('open', resolve);
      stream.once('error', reject);
    });
    openRecordings.set(id, { stream, destination, filename, channel: payload?.channel, failed: null });
    stream.on('error', error => { const entry = openRecordings.get(id); if (entry) entry.failed = error; });
    return { id, filename };
  });

  ipcMain.handle('capture:recording-chunk', async (event, payload) => {
    guardIpc(event);
    const entry = openRecordings.get(payload?.id);
    if (!entry || entry.failed) throw new Error('Recording is not writable.');
    if (!(payload.data instanceof ArrayBuffer) || payload.data.byteLength > 20 * 1024 * 1024) throw new Error('Recording chunk is invalid.');
    const chunk = Buffer.from(payload.data);
    await new Promise((resolve, reject) => {
      const onError = error => { cleanup(); reject(error); };
      const onDrain = () => { cleanup(); resolve(); };
      const cleanup = () => {
        entry.stream.off('error', onError);
        entry.stream.off('drain', onDrain);
      };
      entry.stream.once('error', onError);
      if (entry.stream.write(chunk)) { cleanup(); resolve(); }
      else entry.stream.once('drain', onDrain);
    });
    if (entry.failed) throw entry.failed;
    return true;
  });

  ipcMain.handle('capture:finish-recording', async (event, id) => {
    guardIpc(event);
    const entry = openRecordings.get(id);
    if (!entry) throw new Error('Recording session was not found.');
    openRecordings.delete(id);
    await new Promise((resolve, reject) => {
      entry.stream.once('finish', resolve);
      entry.stream.once('error', reject);
      entry.stream.end();
    });
    const stat = await fsp.stat(entry.destination);
    const item = recordFor(entry.destination, 'recording', entry.channel, entry.filename, stat.size);
    await addRecent(item);
    return item;
  });

  ipcMain.handle('capture:abort-recording', async (event, id) => {
    guardIpc(event);
    const entry = openRecordings.get(id);
    if (!entry) return false;
    openRecordings.delete(id);
    entry.stream.destroy();
    await fsp.unlink(entry.destination).catch(() => {});
    return true;
  });

  ipcMain.handle('capture:list', async event => {
    guardIpc(event);
    const recent = settings.recentCaptures || [];
    const alive = await Promise.all(recent.map(async item => {
      try {
        if (!isAllowedCapturePath(item.path)) return null;
        const stat = await fsp.stat(item.path);
        return { ...item, size: stat.size, createdAt: stat.mtime.toISOString() };
      } catch { return null; }
    }));
    settings.recentCaptures = alive.filter(Boolean);
    return settings.recentCaptures;
  });

  ipcMain.handle('folder:open', async (event, kind) => {
    guardIpc(event);
    const folder = directoryFor(kind);
    await fsp.mkdir(folder, { recursive: true });
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
    return true;
  });

  ipcMain.handle('capture:reveal', async (event, filePath) => {
    guardIpc(event);
    if (!isAllowedCapturePath(filePath)) throw new Error('Capture path is outside the configured folders.');
    try { await fsp.access(filePath); } catch { throw new Error('Capture file no longer exists.'); }
    shell.showItemInFolder(path.resolve(filePath));
    return true;
  });

  ipcMain.handle('capture:open', async (event, filePath) => {
    guardIpc(event);
    if (!isAllowedCapturePath(filePath)) throw new Error('Capture path is outside the configured folders.');
    try { await fsp.access(filePath); } catch { throw new Error('Capture file no longer exists.'); }
    const error = await shell.openPath(path.resolve(filePath));
    if (error) throw new Error(error);
    return true;
  });
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(900, Math.min(1440, workArea.width - 40));
  const height = Math.max(620, Math.min(900, workArea.height - 40));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 900,
    minHeight: 620,
    icon: path.join(__dirname, 'assets', 'northsignal.ico'),
    show: false,
    frame: false,
    thickFrame: true,
    title: '北方訊號｜朝鮮 IPTV 播放器',
    backgroundColor: '#11100e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('maximize', () => mainWindow.webContents.send('window:state-changed', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:state-changed', false));
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(`${APP_ORIGIN}/`)) event.preventDefault();
  });
  mainWindow.loadURL(`${APP_ORIGIN}/`);
}

app.setAppUserModelId('org.northsignal.player');
app.whenReady().then(async () => {
  await loadSettings();
  protocol.handle(APP_SCHEME, serveApp);
  setupIpc();
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  for (const entry of openRecordings.values()) entry.stream.end();
  openRecordings.clear();
});

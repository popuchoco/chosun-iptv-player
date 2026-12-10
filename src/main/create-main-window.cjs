const path = require('node:path');

function createMainWindow({ BrowserWindow, screen, appOrigin, projectRoot }) {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(900, Math.min(1440, workArea.width - 40));
  const height = Math.max(620, Math.min(900, workArea.height - 40));
  const window = new BrowserWindow({
    width,
    height,
    minWidth: 900,
    minHeight: 620,
    icon: path.join(projectRoot, 'assets', 'northsignal.ico'),
    show: false,
    frame: false,
    thickFrame: true,
    title: '北方訊號｜朝鮮 IPTV 播放器',
    backgroundColor: '#11100e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(projectRoot, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  window.once('ready-to-show', () => window.show());
  window.on('maximize', () => window.webContents.send('window:state-changed', true));
  window.on('unmaximize', () => window.webContents.send('window:state-changed', false));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(`${appOrigin}/`)) event.preventDefault();
  });
  window.loadURL(`${appOrigin}/`);
  return window;
}

module.exports = { createMainWindow };

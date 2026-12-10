const path = require('node:path');

function isTrustedSender(event, appOrigin) {
  try {
    const url = new URL(event.senderFrame?.url || event.sender.getURL());
    const trusted = new URL(appOrigin);
    return url.protocol === trusted.protocol && url.host === trusted.host;
  } catch {
    return false;
  }
}

function registerIpcHandlers({ app, ipcMain, BrowserWindow, dialog, preferences, captures, streamProxy, channels, appOrigin }) {
  const routes = {
    'app:version': () => app.getVersion(),
    'channels:list': () => channels.map(channel => ({ ...channel, sources: channel.sources.map(source => ({ ...source })) })),

    'window:minimize': event => BrowserWindow.fromWebContents(event.sender)?.minimize(),
    'window:toggle-maximize': event => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) return false;
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
      return window.isMaximized();
    },
    'window:close': event => BrowserWindow.fromWebContents(event.sender)?.close(),
    'window:is-maximized': event => BrowserWindow.fromWebContents(event.sender)?.isMaximized() || false,

    'stream:open': (_event, sourceUrl) => streamProxy.open(sourceUrl),
    'stream:close': (_event, sessionId) => streamProxy.close(sessionId),

    'settings:get': () => preferences.get(),
    'settings:set-auto-failover': (_event, value) => preferences.setAutoFailover(value),
    'settings:set-last-channel': (_event, channelId) => preferences.setLastChannel(channelId),
    'settings:choose-directory': async (event, kind) => {
      const settings = preferences.get();
      const key = kind === 'screenshot' ? 'screenshotDir' : kind === 'recording' ? 'recordingDir' : null;
      if (!key) throw new Error('Unknown directory type.');
      const window = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showOpenDialog(window, {
        title: kind === 'screenshot' ? '選擇截圖資料夾' : '選擇錄影資料夾',
        defaultPath: settings[key],
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || !result.filePaths[0]) return { canceled: true };
      await preferences.setDirectory(kind, result.filePaths[0]);
      return { canceled: false, settings: preferences.get() };
    },

    'capture:save-screenshot': (_event, payload) => captures.saveScreenshot(payload),
    'capture:start-recording': (_event, payload) => captures.startRecording(payload),
    'capture:recording-chunk': (_event, payload) => captures.writeRecordingChunk(payload),
    'capture:finish-recording': (_event, id) => captures.finishRecording(id),
    'capture:abort-recording': (_event, id) => captures.abortRecording(id),
    'capture:list': () => captures.listCaptures(),
    'folder:open': (_event, kind) => captures.openFolder(kind),
    'capture:reveal': (_event, filePath) => captures.revealCapture(path.resolve(String(filePath || ''))),
    'capture:open': (_event, filePath) => captures.openCapture(path.resolve(String(filePath || '')))
  };

  for (const [channel, route] of Object.entries(routes)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrustedSender(event, appOrigin)) throw new Error('Blocked an untrusted IPC sender.');
      return route(event, ...args);
    });
  }

  return () => Object.keys(routes).forEach(channel => ipcMain.removeHandler(channel));
}

module.exports = { isTrustedSender, registerIpcHandlers };

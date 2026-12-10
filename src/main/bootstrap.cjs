const path = require('node:path');
const { createPreferencesStore } = require('./preferences-store.cjs');
const { createCaptureService } = require('./capture-service.cjs');
const { createAppProtocolHandler } = require('./app-protocol.cjs');
const { createMainWindow } = require('./create-main-window.cjs');
const { registerIpcHandlers } = require('./register-ipc-handlers.cjs');
const { createStreamProxy } = require('./stream-proxy.cjs');
const { channels, allowedStreamUrls } = require('../shared/channel-catalog.cjs');

const APP_SCHEME = 'northsignal';
const APP_ORIGIN = `${APP_SCHEME}://app`;

function startDesktopApp(electron, projectRoot = path.resolve(__dirname, '../..')) {
  const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, shell } = electron;
  const appAssets = path.join(projectRoot, 'renderer');
  const streamProxy = createStreamProxy({ appOrigin: APP_ORIGIN, allowedSources: allowedStreamUrls, version: app.getVersion() });
  const preferences = createPreferencesStore({ app, channelIds: channels.map(channel => channel.id) });
  const captures = createCaptureService({ preferences, shell });
  let shutdownPromise = null;
  let allowQuit = false;

  app.setAppUserModelId('org.northsignal.player');
  protocol.registerSchemesAsPrivileged([{
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  }]);

  app.whenReady().then(async () => {
    await preferences.load();
    protocol.handle(APP_SCHEME, createAppProtocolHandler({ assetRoot: appAssets, streamProxy }));
    registerIpcHandlers({ app, ipcMain, BrowserWindow, dialog, preferences, captures, streamProxy, channels, appOrigin: APP_ORIGIN });
    Menu.setApplicationMenu(null);

    const createWindow = () => createMainWindow({ BrowserWindow, screen, appOrigin: APP_ORIGIN, projectRoot });
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch(error => {
    console.error('North Signal startup failed.', error);
    dialog.showErrorBox('北方訊號無法啟動', error.message || '程式初始化失敗。');
    app.quit();
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', event => {
    if (allowQuit) return;
    event.preventDefault();
    if (shutdownPromise) return;
    shutdownPromise = captures.shutdown().catch(error => console.error('Could not finish local recording writes.', error));
    shutdownPromise.finally(() => {
      allowQuit = true;
      app.quit();
    });
  });

  return Object.freeze({ preferences, captures, streamProxy });
}

module.exports = { APP_SCHEME, APP_ORIGIN, startDesktopApp };

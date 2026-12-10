const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('northSignal', Object.freeze({
  apiVersion: 1,
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onWindowStateChange: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, maximized) => callback(Boolean(maximized));
    ipcRenderer.on('window:state-changed', listener);
    return () => ipcRenderer.removeListener('window:state-changed', listener);
  },
  getChannelCatalog: () => ipcRenderer.invoke('channels:list'),
  openStream: sourceUrl => ipcRenderer.invoke('stream:open', String(sourceUrl)),
  closeStream: sessionId => ipcRenderer.invoke('stream:close', String(sessionId)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setAutoFailover: value => ipcRenderer.invoke('settings:set-auto-failover', Boolean(value)),
  setLastChannel: channelId => ipcRenderer.invoke('settings:set-last-channel', String(channelId)),
  chooseDirectory: kind => ipcRenderer.invoke('settings:choose-directory', kind),
  saveScreenshot: payload => ipcRenderer.invoke('capture:save-screenshot', payload),
  startRecording: payload => ipcRenderer.invoke('capture:start-recording', payload),
  writeRecordingChunk: payload => ipcRenderer.invoke('capture:recording-chunk', payload),
  finishRecording: id => ipcRenderer.invoke('capture:finish-recording', id),
  abortRecording: id => ipcRenderer.invoke('capture:abort-recording', id),
  listCaptures: () => ipcRenderer.invoke('capture:list'),
  openFolder: kind => ipcRenderer.invoke('folder:open', kind),
  revealCapture: filePath => ipcRenderer.invoke('capture:reveal', filePath),
  openCapture: filePath => ipcRenderer.invoke('capture:open', filePath)
}));

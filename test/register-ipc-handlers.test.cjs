const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIpcHandlers } = require('../src/main/register-ipc-handlers.cjs');

test('exposes the Electron package version only to the trusted application origin', async () => {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: channel => handlers.delete(channel)
  };
  const unregister = registerIpcHandlers({
    app: { getVersion: () => '0.4.1' },
    ipcMain,
    BrowserWindow: {},
    dialog: {},
    preferences: {},
    captures: {},
    streamProxy: {},
    channels: [],
    appOrigin: 'northsignal://app'
  });
  const handler = handlers.get('app:version');
  const trustedEvent = { senderFrame: { url: 'northsignal://app/index.html' }, sender: { getURL: () => '' } };
  const untrustedEvent = { senderFrame: { url: 'https://example.test' }, sender: { getURL: () => '' } };
  assert.equal(await handler(trustedEvent), '0.4.1');
  assert.throws(() => handler(untrustedEvent), /untrusted IPC sender/);
  unregister();
  assert.equal(handlers.size, 0);
});

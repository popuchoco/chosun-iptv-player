const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPreferencesStore } = require('../src/main/preferences-store.cjs');

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'north-signal-settings-'));
  const userData = path.join(root, 'data');
  const pictures = path.join(root, 'pictures');
  const videos = path.join(root, 'videos');
  const app = { getPath: name => ({ userData, pictures, videos })[name] };
  return { root, userData, store: createPreferencesStore({ app, channelIds: ['kctv', 'sports'] }) };
}

test('creates a normalized first-run preferences document and persists changes atomically', async t => {
  const { root, store } = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const initial = await store.load();
  assert.equal(initial.schemaVersion, 1);
  assert.equal(initial.lastChannel, 'kctv');
  assert.equal(initial.autoFailover, true);
  assert.equal(path.basename(initial.screenshotDir), 'Screenshots');
  await Promise.all([store.setLastChannel('sports'), store.setAutoFailover(false), store.setDirectory('screenshot', path.join(root, 'custom'))]);
  const freshStore = createPreferencesStore({ app: { getPath: name => ({ userData: path.join(root, 'data'), pictures: path.join(root, 'pictures'), videos: path.join(root, 'videos') })[name] }, channelIds: ['kctv', 'sports'] });
  const loaded = await freshStore.load();
  assert.equal(loaded.lastChannel, 'sports');
  assert.equal(loaded.autoFailover, false);
  assert.equal(loaded.screenshotDir, path.join(root, 'custom'));
});

test('migrates older settings and preserves invalid JSON as a recoverable backup', async t => {
  const { root, userData, store } = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(userData, { recursive: true });
  await fs.writeFile(path.join(userData, 'settings.json'), JSON.stringify({ lastChannel: 'unknown', autoFailover: false, screenshotDir: 'relative' }));
  const migrated = await store.load();
  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.lastChannel, 'kctv');
  assert.equal(migrated.autoFailover, false);
  assert.equal(path.isAbsolute(migrated.screenshotDir), true);

  await fs.writeFile(path.join(userData, 'settings.json'), '{broken');
  const recoveredStore = createPreferencesStore({ app: { getPath: name => ({ userData, pictures: path.join(root, 'pictures'), videos: path.join(root, 'videos') })[name] }, channelIds: ['kctv', 'sports'] });
  await recoveredStore.load();
  assert.equal((await fs.readdir(userData)).some(name => name.includes('.corrupt-')), true);
});

test('rejects unknown capture directories and channels', async t => {
  const { root, store } = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await store.load();
  await assert.rejects(store.setLastChannel('outside-catalog'), /Unknown channel/);
  await assert.rejects(store.setDirectory('unknown', path.join(root, 'x')), /Unknown directory/);
});

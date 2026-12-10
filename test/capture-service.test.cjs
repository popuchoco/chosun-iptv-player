const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPreferencesStore } = require('../src/main/preferences-store.cjs');
const { createCaptureService, safeFilename, isInsideFolder } = require('../src/main/capture-service.cjs');

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'north-signal-capture-'));
  const app = { getPath: name => ({ userData: path.join(root, 'data'), pictures: path.join(root, 'pictures'), videos: path.join(root, 'videos') })[name] };
  const preferences = createPreferencesStore({ app, channelIds: ['kctv'] });
  await preferences.load();
  const captures = createCaptureService({ preferences, shell: { openPath: async () => '', showItemInFolder: () => {} } });
  return { root, preferences, captures };
}

test('safe filenames strip path segments and folder checks exclude siblings', () => {
  assert.equal(safeFilename('../CON:bad', '.png'), 'CON_bad.png');
  assert.equal(isInsideFolder('C:\\captures', 'C:\\captures\\sample.png'), true);
  assert.equal(isInsideFolder('C:\\captures', 'C:\\captures-old\\sample.png'), false);
});

test('saves screenshots and streams recording chunks directly to disk', async t => {
  const { root, preferences, captures } = await fixture();
  t.after(async () => { await captures.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const screenshot = await captures.saveScreenshot({ filename: 'frame.png', channel: 'KCTV', data: new Uint8Array([137, 80, 78, 71]).buffer });
  assert.equal((await fs.readFile(screenshot.path)).toString('hex'), '89504e47');
  assert.equal(preferences.get().recentCaptures[0].kind, 'screenshot');

  const recording = await captures.startRecording({ filename: 'show.webm', channel: 'KCTV' });
  await captures.writeRecordingChunk({ id: recording.id, data: new Uint8Array([1, 2, 3]).buffer });
  const completed = await captures.finishRecording(recording.id);
  assert.equal((await fs.readFile(completed.path)).toString('hex'), '010203');
  assert.equal(completed.kind, 'recording');
  assert.equal((await captures.listCaptures()).length, 2);
});

test('aborts a recording without exposing its incomplete output', async t => {
  const { root, captures } = await fixture();
  t.after(async () => { await captures.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const recording = await captures.startRecording({ filename: 'discard.webm', channel: 'KCTV' });
  await captures.writeRecordingChunk({ id: recording.id, data: new Uint8Array([1, 2, 3]).buffer });
  assert.equal(await captures.abortRecording(recording.id), true);
  assert.equal((await fs.readdir(path.join(root, 'videos', 'North Signal', 'Recordings'))).length, 0);
});

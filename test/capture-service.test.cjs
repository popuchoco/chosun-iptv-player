const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPreferencesStore } = require('../src/main/preferences-store.cjs');
const { createCaptureService, safeFilename, isInsideFolder, recordFor } = require('../src/main/capture-service.cjs');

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
  for (const reserved of ['CON', 'NUL', 'AUX', 'PRN', 'COM1', 'LPT9', 'CON.png']) {
    assert.match(safeFilename(reserved, '.png'), /^_/);
  }
  const folder = path.join(os.tmpdir(), 'captures');
  assert.equal(isInsideFolder(folder, path.join(folder, 'sample.png')), true);
  assert.equal(isInsideFolder(folder, path.join(path.dirname(folder), 'captures-old', 'sample.png')), false);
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

test('opens only registered PNG and WebM captures, not arbitrary files in capture folders', async t => {
  const { root, preferences, captures } = await fixture();
  t.after(async () => { await captures.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const screenshot = await captures.saveScreenshot({ filename: 'frame.png', channel: 'KCTV', data: new Uint8Array([1, 2, 3]).buffer });
  const unrelated = path.join(path.dirname(screenshot.path), 'notes.txt');
  const executable = path.join(path.dirname(screenshot.path), 'tool.exe');
  await fs.writeFile(unrelated, 'not a capture');
  await fs.writeFile(executable, 'not actually executable');

  assert.equal(await captures.openCapture(screenshot.path), true);
  await assert.rejects(captures.openCapture(unrelated), /registered image or recording/);
  await assert.rejects(captures.revealCapture(unrelated), /registered image or recording/);
  await preferences.addRecentCapture(recordFor(executable, 'screenshot', 'KCTV', 26));
  await assert.rejects(captures.openCapture(executable), /registered image or recording/);
});

test('keeps registered captures from previous destination folders in the library', async t => {
  const { root, preferences, captures } = await fixture();
  t.after(async () => { await captures.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const screenshot = await captures.saveScreenshot({ filename: 'before.png', channel: 'KCTV', data: new Uint8Array([1, 2, 3]).buffer });
  const recording = await captures.startRecording({ filename: 'before.webm', channel: 'KCTV' });
  await captures.writeRecordingChunk({ id: recording.id, data: new Uint8Array([4, 5, 6]).buffer });
  const completedRecording = await captures.finishRecording(recording.id);
  const previousScreenshotDir = path.dirname(screenshot.path);
  const previousRecordingDir = path.dirname(completedRecording.path);

  await preferences.setDirectory('screenshot', path.join(root, 'new-screenshots'));
  await preferences.setDirectory('recording', path.join(root, 'new-recordings'));

  const items = await captures.listCaptures();
  assert.equal(items.length, 2);
  assert.equal(items.find(item => item.kind === 'screenshot').storageDirectory, previousScreenshotDir);
  assert.equal(items.find(item => item.kind === 'recording').storageDirectory, previousRecordingDir);
  assert.equal(await captures.openCapture(screenshot.path), true);
  assert.equal(await captures.openCapture(completedRecording.path), true);

  const latest = await captures.saveScreenshot({ filename: 'after.png', channel: 'KCTV', data: new Uint8Array([7, 8, 9]).buffer });
  assert.equal(path.dirname(latest.path), path.join(root, 'new-screenshots'));
  assert.equal((await captures.listCaptures()).length, 3);
});

test('rejects registered captures whose symlink target escapes the storage folder', async t => {
  const { root, preferences, captures } = await fixture();
  t.after(async () => { await captures.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const screenshotDir = preferences.get().screenshotDir;
  await fs.mkdir(screenshotDir, { recursive: true });
  const outside = path.join(root, 'outside.png');
  const link = path.join(screenshotDir, 'linked.png');
  await fs.writeFile(outside, 'outside');
  try {
    await fs.symlink(outside, link, 'file');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip(`Symlinks unavailable: ${error.code}`);
    throw error;
  }
  await preferences.addRecentCapture(recordFor(link, 'screenshot', 'KCTV', 7));
  assert.deepEqual(await captures.listCaptures(), []);
  await assert.rejects(captures.openCapture(link), /registered image or recording/);
});

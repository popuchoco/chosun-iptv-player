const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { finished } = require('node:stream/promises');

const MAX_SCREENSHOT_BYTES = 80 * 1024 * 1024;
const MAX_RECORDING_CHUNK_BYTES = 20 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 120;

function safeFilename(value, extension) {
  const base = path.basename(String(value || 'capture'))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.+$/g, '')
    .slice(0, MAX_FILENAME_LENGTH) || 'capture';
  const suffix = extension.startsWith('.') ? extension : `.${extension}`;
  return base.toLowerCase().endsWith(suffix.toLowerCase()) ? base : `${base}${suffix}`;
}

function recordFor(filePath, kind, channel, size, createdAt = new Date()) {
  return {
    path: filePath,
    filename: path.basename(filePath),
    kind,
    channel: String(channel || 'KCTV').slice(0, 24),
    size: Number(size || 0),
    createdAt: createdAt.toISOString()
  };
}

function isInsideFolder(folder, candidate) {
  const relative = path.relative(path.resolve(folder), path.resolve(candidate));
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function createCaptureService({ preferences, shell, fsModule = fs, fsPromises = fsp, id = randomUUID, now = () => new Date() }) {
  const recordings = new Map();

  function directoryFor(kind) {
    const settings = preferences.get();
    if (kind === 'screenshot') return settings.screenshotDir;
    if (kind === 'recording') return settings.recordingDir;
    throw new Error('Unknown capture type.');
  }

  async function createExclusiveFile(folder, filename) {
    await fsPromises.mkdir(folder, { recursive: true });
    const extension = path.extname(filename);
    const stem = path.basename(filename, extension);
    for (let suffix = 1; suffix < 10_000; suffix += 1) {
      const candidateName = suffix === 1 ? filename : `${stem} (${suffix})${extension}`;
      const candidate = path.join(folder, candidateName);
      try {
        const handle = await fsPromises.open(candidate, 'wx');
        return { path: candidate, handle };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw new Error('Could not allocate a unique capture filename.');
  }

  async function saveScreenshot(payload) {
    if (!payload || !(payload.data instanceof ArrayBuffer) || payload.data.byteLength > MAX_SCREENSHOT_BYTES) {
      throw new Error('Screenshot payload is invalid or too large.');
    }
    const filename = safeFilename(payload.filename, '.png');
    const { path: destination, handle } = await createExclusiveFile(directoryFor('screenshot'), filename);
    try {
      await handle.writeFile(Buffer.from(payload.data));
    } finally {
      await handle.close();
    }
    const stat = await fsPromises.stat(destination);
    const item = recordFor(destination, 'screenshot', payload.channel, stat.size, stat.mtime);
    await preferences.addRecentCapture(item);
    return item;
  }

  async function startRecording(payload) {
    const filename = safeFilename(payload?.filename, '.webm');
    const { path: destination, handle } = await createExclusiveFile(directoryFor('recording'), filename);
    const recordingId = id();
    const stream = handle.createWriteStream({ autoClose: true });
    const entry = { stream, destination, filename, channel: payload?.channel, failed: null, writeQueue: Promise.resolve() };
    recordings.set(recordingId, entry);
    stream.on('error', error => { entry.failed = error; });
    return { id: recordingId, filename };
  }

  function normalizeChunk(data) {
    if (data instanceof ArrayBuffer) return Buffer.from(data);
    if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    throw new Error('Recording chunk must be binary data.');
  }

  async function writeRecordingChunk(payload) {
    const entry = recordings.get(payload?.id);
    if (!entry || entry.failed) throw entry?.failed || new Error('Recording session was not found.');
    const chunk = normalizeChunk(payload.data);
    if (chunk.byteLength > MAX_RECORDING_CHUNK_BYTES) throw new Error('Recording chunk is too large.');

    entry.writeQueue = entry.writeQueue.then(() => new Promise((resolve, reject) => {
      const onError = error => { cleanup(); reject(error); };
      const onDrain = () => { cleanup(); resolve(); };
      const cleanup = () => {
        entry.stream.off('error', onError);
        entry.stream.off('drain', onDrain);
      };
      entry.stream.once('error', onError);
      if (entry.stream.write(chunk)) { cleanup(); resolve(); }
      else entry.stream.once('drain', onDrain);
    }));
    await entry.writeQueue;
    if (entry.failed) throw entry.failed;
    return true;
  }

  async function finishRecording(recordingId) {
    const entry = recordings.get(recordingId);
    if (!entry) throw new Error('Recording session was not found.');
    recordings.delete(recordingId);
    try {
      await entry.writeQueue;
      if (entry.failed) throw entry.failed;
      const streamDone = finished(entry.stream);
      entry.stream.end();
      await streamDone;
      const stat = await fsPromises.stat(entry.destination);
      const item = recordFor(entry.destination, 'recording', entry.channel, stat.size, stat.mtime);
      await preferences.addRecentCapture(item);
      return item;
    } catch (error) {
      await fsPromises.unlink(entry.destination).catch(() => {});
      throw error;
    }
  }

  async function abortRecording(recordingId) {
    const entry = recordings.get(recordingId);
    if (!entry) return false;
    recordings.delete(recordingId);
    entry.stream.destroy();
    await finished(entry.stream).catch(() => {});
    await fsPromises.unlink(entry.destination).catch(() => {});
    return true;
  }

  function isAllowedCapturePath(filePath) {
    const candidate = path.resolve(String(filePath || ''));
    const settings = preferences.get();
    return settings.recentCaptures.some(item => path.resolve(item.path) === candidate)
      || [settings.screenshotDir, settings.recordingDir].some(folder => isInsideFolder(folder, candidate));
  }

  async function listCaptures() {
    const settings = preferences.get();
    const alive = await Promise.all(settings.recentCaptures.map(async item => {
      try {
        if (!isAllowedCapturePath(item.path)) return null;
        const stat = await fsPromises.stat(item.path);
        if (!stat.isFile()) return null;
        return { ...item, size: stat.size, createdAt: stat.mtime.toISOString() };
      } catch { return null; }
    }));
    return preferences.replaceRecentCaptures(alive.filter(Boolean));
  }

  async function openFolder(kind) {
    const folder = directoryFor(kind);
    await fsPromises.mkdir(folder, { recursive: true });
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
    return true;
  }

  async function revealCapture(filePath) {
    if (!isAllowedCapturePath(filePath)) throw new Error('Capture path is outside the configured folders.');
    await fsPromises.access(filePath);
    shell.showItemInFolder(path.resolve(filePath));
    return true;
  }

  async function openCapture(filePath) {
    if (!isAllowedCapturePath(filePath)) throw new Error('Capture path is outside the configured folders.');
    await fsPromises.access(filePath);
    const error = await shell.openPath(path.resolve(filePath));
    if (error) throw new Error(error);
    return true;
  }

  async function shutdown() {
    for (const [recordingId, entry] of recordings) {
      recordings.delete(recordingId);
      try {
        await entry.writeQueue;
        const streamDone = finished(entry.stream);
        entry.stream.end();
        await streamDone;
      } catch { entry.stream.destroy(); }
    }
  }

  return Object.freeze({
    saveScreenshot, startRecording, writeRecordingChunk, finishRecording, abortRecording,
    listCaptures, openFolder, revealCapture, openCapture, isAllowedCapturePath,
    hasOpenRecordings: () => recordings.size > 0, shutdown
  });
}

module.exports = { createCaptureService, safeFilename, recordFor, isInsideFolder, MAX_SCREENSHOT_BYTES, MAX_RECORDING_CHUNK_BYTES };

const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const SETTINGS_SCHEMA_VERSION = 1;
const MAX_RECENT_CAPTURES = 200;

function normalizeRecentCaptures(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== 'object' || typeof item.path !== 'string' || !item.path.trim()) return [];
    if (!['screenshot', 'recording'].includes(item.kind)) return [];
    const size = Number(item.size);
    const absolutePath = path.resolve(item.path);
    return [{
      path: absolutePath,
      storageDirectory: path.dirname(absolutePath),
      filename: path.basename(String(item.filename || absolutePath)),
      kind: item.kind,
      channel: String(item.channel || 'KCTV').slice(0, 24),
      size: Number.isFinite(size) && size >= 0 ? size : 0,
      createdAt: Number.isFinite(Date.parse(item.createdAt)) ? new Date(item.createdAt).toISOString() : new Date(0).toISOString()
    }];
  }).slice(0, MAX_RECENT_CAPTURES);
}

function normalizeSettings(value, defaults, channelIds) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const validChannel = channelIds.includes(input.lastChannel) ? input.lastChannel : defaults.lastChannel;
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    screenshotDir: typeof input.screenshotDir === 'string' && input.screenshotDir.trim()
      ? path.resolve(input.screenshotDir) : defaults.screenshotDir,
    recordingDir: typeof input.recordingDir === 'string' && input.recordingDir.trim()
      ? path.resolve(input.recordingDir) : defaults.recordingDir,
    autoFailover: typeof input.autoFailover === 'boolean' ? input.autoFailover : defaults.autoFailover,
    lastChannel: validChannel,
    recentCaptures: normalizeRecentCaptures(input.recentCaptures)
  };
}

function copySettings(settings) {
  return { ...settings, recentCaptures: settings.recentCaptures.map(item => ({ ...item })) };
}

function createPreferencesStore({ app, channelIds = [], fs = fsp, id = randomUUID, logger = console }) {
  const defaults = {
    screenshotDir: path.join(app.getPath('pictures'), 'North Signal', 'Screenshots'),
    recordingDir: path.join(app.getPath('videos'), 'North Signal', 'Recordings'),
    autoFailover: true,
    lastChannel: channelIds[0] || 'kctv',
    recentCaptures: []
  };
  const filePath = path.join(app.getPath('userData'), 'settings.json');
  let settings = null;
  let saveQueue = Promise.resolve();

  function get() {
    if (!settings) throw new Error('Preferences have not been loaded.');
    return copySettings(settings);
  }

  function persist() {
    if (!settings) throw new Error('Preferences have not been loaded.');
    const snapshot = JSON.stringify(settings, null, 2);
    saveQueue = saveQueue.catch(() => {}).then(async () => {
      const folder = path.dirname(filePath);
      await fs.mkdir(folder, { recursive: true });
      const temporary = `${filePath}.${process.pid}.${id()}.tmp`;
      try {
        await fs.writeFile(temporary, snapshot, { encoding: 'utf8', flag: 'wx' });
        await fs.rename(temporary, filePath);
      } catch (error) {
        await fs.unlink(temporary).catch(() => {});
        throw error;
      }
    });
    return saveQueue;
  }

  async function load() {
    let parsed = {};
    try {
      parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (Number(parsed?.schemaVersion || 0) > SETTINGS_SCHEMA_VERSION) {
        throw new Error(`Settings schema ${parsed.schemaVersion} is newer than this app supports.`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      if (error instanceof SyntaxError) {
        const backup = `${filePath}.corrupt-${Date.now()}.json`;
        await fs.rename(filePath, backup).catch(renameError => logger.warn('Could not preserve invalid preferences.', renameError));
      }
      parsed = {};
    }

    settings = normalizeSettings(parsed, defaults, channelIds);
    const schemaWasCurrent = parsed?.schemaVersion === SETTINGS_SCHEMA_VERSION;
    if (!schemaWasCurrent) await persist();
    return get();
  }

  async function setAutoFailover(value) {
    settings.autoFailover = Boolean(value);
    await persist();
    return settings.autoFailover;
  }

  async function setLastChannel(channelId) {
    if (!channelIds.includes(channelId)) throw new Error('Unknown channel id.');
    settings.lastChannel = channelId;
    await persist();
    return settings.lastChannel;
  }

  async function setDirectory(kind, directory) {
    const key = kind === 'screenshot' ? 'screenshotDir' : kind === 'recording' ? 'recordingDir' : null;
    if (!key) throw new Error('Unknown directory type.');
    if (typeof directory !== 'string' || !directory.trim()) throw new Error('Directory path is required.');
    settings[key] = path.resolve(directory);
    await persist();
    return get();
  }

  async function addRecentCapture(item) {
    const normalized = normalizeRecentCaptures([item])[0];
    if (!normalized) throw new Error('Capture metadata is invalid.');
    settings.recentCaptures = [normalized, ...settings.recentCaptures.filter(old => old.path !== normalized.path)]
      .slice(0, MAX_RECENT_CAPTURES);
    await persist();
    return { ...normalized };
  }

  async function replaceRecentCaptures(items) {
    settings.recentCaptures = normalizeRecentCaptures(items);
    await persist();
    return get().recentCaptures;
  }

  return Object.freeze({ load, get, setAutoFailover, setLastChannel, setDirectory, addRecentCapture, replaceRecentCaptures, filePath });
}

module.exports = { SETTINGS_SCHEMA_VERSION, MAX_RECENT_CAPTURES, createPreferencesStore, normalizeRecentCaptures, normalizeSettings };

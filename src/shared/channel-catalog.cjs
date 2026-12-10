const data = require('./channels.json');

const ID_PATTERN = /^[a-z0-9-]{2,32}$/;
const THEME_PATTERN = /^[a-z0-9-]{2,24}$/;

function validateChannelCatalog(catalog) {
  if (!catalog || !Array.isArray(catalog.channels) || catalog.schemaVersion !== 1) {
    throw new Error('Channel catalog must use schema version 1 and include a channel list.');
  }
  const ids = new Set();
  for (const channel of catalog.channels) {
    if (!channel || !ID_PATTERN.test(channel.id) || ids.has(channel.id)) {
      throw new Error(`Channel id is invalid or duplicated: ${channel?.id || '(empty)'}`);
    }
    ids.add(channel.id);
    for (const field of ['short', 'name', 'english', 'quality', 'monogram']) {
      if (typeof channel[field] !== 'string' || !channel[field].trim()) {
        throw new Error(`Channel ${channel.id} is missing ${field}.`);
      }
    }
    if (!THEME_PATTERN.test(channel.theme) || !Array.isArray(channel.sources) || channel.sources.length === 0) {
      throw new Error(`Channel ${channel.id} has an invalid theme or no stream sources.`);
    }
    for (const source of channel.sources) {
      let url;
      try { url = new URL(source.url); }
      catch { throw new Error(`Channel ${channel.id} has an invalid source URL.`); }
      if (url.protocol !== 'https:' || !url.pathname.toLowerCase().endsWith('.m3u8') || !source.label?.trim()) {
        throw new Error(`Channel ${channel.id} sources must be labeled HTTPS HLS playlists.`);
      }
      if (url.username || url.password || (url.port && url.port !== '443')) {
        throw new Error(`Channel ${channel.id} source credentials and custom ports are not allowed.`);
      }
    }
  }
  return catalog.channels;
}

const channels = Object.freeze(validateChannelCatalog(data).map(channel => Object.freeze({
  ...channel,
  sources: Object.freeze(channel.sources.map(source => Object.freeze({ ...source })))
})));
const channelsById = Object.freeze(Object.fromEntries(channels.map(channel => [channel.id, channel])));
const allowedStreamUrls = Object.freeze(channels.flatMap(channel => channel.sources.map(source => source.url)));

module.exports = { channels, channelsById, allowedStreamUrls, validateChannelCatalog };

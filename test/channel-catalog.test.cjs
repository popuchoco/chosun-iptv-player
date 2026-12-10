const test = require('node:test');
const assert = require('node:assert/strict');
const { channels, allowedStreamUrls, validateChannelCatalog } = require('../src/shared/channel-catalog.cjs');

test('catalog contains unique stations and immutable HTTPS HLS sources', () => {
  const requiredChannels = ['kctv', 'ryongnamsan', 'mansudae', 'sports'];
  assert.ok(requiredChannels.every(id => channels.some(channel => channel.id === id)));
  assert.ok(channels.length >= requiredChannels.length);
  assert.equal(new Set(channels.map(channel => channel.id)).size, channels.length);
  assert.equal(allowedStreamUrls.length, channels.reduce((count, channel) => count + channel.sources.length, 0));
  for (const url of allowedStreamUrls) {
    assert.match(url, /^https:\/\/.+\.m3u8$/);
    assert.equal(new URL(url).username, '');
  }
  assert.ok(Object.isFrozen(channels));
  assert.ok(Object.isFrozen(channels[0].sources));
});

test('catalog rejects duplicate ids and non-HTTPS or credentialed playlist URLs', () => {
  const valid = { schemaVersion: 1, channels: [{ id: 'test', short: 'Test', name: 'Test', english: 'Test', quality: 'HD', monogram: 'T', theme: 'news', sources: [{ label: 'source', url: 'https://example.test/live.m3u8' }] }] };
  assert.equal(validateChannelCatalog(valid).length, 1);
  assert.throws(() => validateChannelCatalog({ ...valid, channels: [...valid.channels, ...valid.channels] }), /duplicated/);
  assert.throws(() => validateChannelCatalog({ ...valid, channels: [{ ...valid.channels[0], sources: [{ label: 'bad', url: 'http://example.test/live.m3u8' }] }] }), /HTTPS/);
  assert.throws(() => validateChannelCatalog({ ...valid, channels: [{ ...valid.channels[0], sources: [{ label: 'bad', url: 'https://user:secret@example.test/live.m3u8' }] }] }), /credentials/);
});

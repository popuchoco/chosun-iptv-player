const test = require('node:test');
const assert = require('node:assert/strict');
const { createStreamProxy, isAllowedUrl, rewriteHlsManifest } = require('../src/main/stream-proxy.cjs');

const source = 'https://live.koryocdn.org/ryongnamsan/index.m3u8';
const appOrigin = 'northsignal://app';
const roots = ['https://live.koryocdn.org/ryongnamsan/'];

test('rewrites child playlists and URI attributes to same-origin proxy URLs', () => {
  const input = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",URI="subs/en.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=9000000',
    'video.m3u8'
  ].join('\n');

  const output = rewriteHlsManifest(input, source, 'test-session', appOrigin, roots);
  assert.match(output, /URI="northsignal:\/\/app\/__stream\/test-session\//);
  assert.match(output, /\nnorthsignal:\/\/app\/__stream\/test-session\//);
  assert.doesNotMatch(output, /URI="subs\/en\.m3u8"/);
});

test('rewrites media segment references while preserving query parameters', () => {
  const media = '#EXTM3U\n#EXTINF:2.0,\nsegment.ts?token=abc\n';
  const output = rewriteHlsManifest(media, 'https://live.koryocdn.org/ryongnamsan/video.m3u8', 'id', appOrigin, roots);
  const encoded = output.split('\n')[2].split('/').at(-1);
  const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
  assert.equal(decoded, 'https://live.koryocdn.org/ryongnamsan/segment.ts?token=abc');
});

test('rejects references outside the source directory', () => {
  assert.throws(() => rewriteHlsManifest('#EXTM3U\nhttps://attacker.example/segment.ts', source, 'id', appOrigin, roots), /未允許/);
  assert.equal(isAllowedUrl('https://live.koryocdn.org/ryongnamsan/segment.ts', roots), true);
  assert.equal(isAllowedUrl('https://live.koryocdn.org/kctv/segment.ts', roots), false);
});

test('opens only explicitly listed stream entry points', () => {
  const sportsSource = 'https://live.koryocdn.org/sports/index.m3u8';
  const proxy = createStreamProxy({ appOrigin, allowedSources: [source, sportsSource] });
  const session = proxy.open(source);
  assert.match(session.url, /^northsignal:\/\/app\/__stream\/[0-9a-f-]{36}\//);
  const sports = proxy.open(sportsSource);
  assert.match(sports.url, /^northsignal:\/\/app\/__stream\/[0-9a-f-]{36}\//);
  assert.throws(() => proxy.open('https://attacker.example/playlist.m3u8'), /允許清單/);
  assert.equal(proxy.close(session.id), true);
});

test('rewrites the Sports Television master playlist and accepts its same-directory media paths', () => {
  const sportsSource = 'https://live.koryocdn.org/sports/index.m3u8';
  const sportsRoot = ['https://live.koryocdn.org/sports/'];
  const manifest = '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,URI="subs/en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=9000000\nvideo.m3u8';
  const output = rewriteHlsManifest(manifest, sportsSource, 'sports-session', appOrigin, sportsRoot);
  assert.equal(output.split('\n').length, 4);
  const targets = [...output.matchAll(/__stream\/sports-session\/([A-Za-z0-9_-]+)/g)]
    .map(([, encoded]) => Buffer.from(encoded, 'base64url').toString('utf8'));
  assert.deepEqual(targets, [
    'https://live.koryocdn.org/sports/subs/en.m3u8',
    'https://live.koryocdn.org/sports/video.m3u8'
  ]);
  assert.equal(isAllowedUrl('https://live.koryocdn.org/sports/index1796616317.ts', sportsRoot), true);
});

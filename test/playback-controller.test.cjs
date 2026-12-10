const test = require('node:test');
const assert = require('node:assert/strict');

class FakeHls {
  static Events = { MANIFEST_PARSED: 'parsed', ERROR: 'error' };
  static ErrorTypes = { NETWORK_ERROR: 'network' };
  static instances = [];
  static isSupported() { return true; }

  constructor() {
    this.listeners = new Map();
    FakeHls.instances.push(this);
  }
  loadSource(url) { this.url = url; }
  attachMedia(video) { this.video = video; }
  on(name, listener) { this.listeners.set(name, listener); }
  emit(name, ...args) { this.listeners.get(name)?.(...args); }
  destroy() { this.destroyed = true; }
}

function makeVideo() {
  return {
    currentSrc: '',
    paused: true,
    pause() { this.paused = true; },
    removeAttribute(name) { if (name === 'src') this.currentSrc = ''; },
    load() {},
    play() { this.paused = false; return Promise.resolve(); },
    canPlayType() { return ''; },
    addEventListener() {}
  };
}

async function makeController({ bridge = {}, autoFailover = true, onFallback, onError } = {}) {
  const { createPlaybackController } = await import('../renderer/modules/playback-controller.mjs');
  FakeHls.instances = [];
  const calls = { opened: [], closed: [], resets: 0, connecting: [], ready: [] };
  const sources = [{ label: 'primary', url: 'https://example.test/primary.m3u8' }, { label: 'backup', url: 'https://example.test/backup.m3u8' }];
  const video = makeVideo();
  const controller = createPlaybackController({
    bridge: {
      openStream: async url => { calls.opened.push(url); return { id: `session-${calls.opened.length}`, url: `northsignal://app/proxy/${calls.opened.length}` }; },
      closeStream: async id => { calls.closed.push(id); },
      ...bridge
    },
    video,
    getHlsEngine: () => FakeHls,
    getSources: () => sources,
    isAutoFailover: () => autoFailover,
    onReset: () => { calls.resets += 1; },
    onConnecting: source => calls.connecting.push(source.label),
    onReady: source => calls.ready.push(source.label),
    onFallback,
    onError
  });
  return { controller, calls, video, sources };
}

test('playback controller retries the next source and reports final failure once', async () => {
  const fallbacks = [];
  const errors = [];
  const fixture = await makeController({ onFallback: details => fallbacks.push(details), onError: reason => errors.push(reason) });
  assert.equal(await fixture.controller.loadSource(false), true);
  FakeHls.instances[0].emit('error', 'error', { fatal: true, type: 'network' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.controller.getSourceIndex(), 1);
  assert.equal(fixture.calls.opened.length, 2);
  assert.equal(fallbacks.length, 1);

  FakeHls.instances[1].emit('error', 'error', { fatal: true, type: 'network' });
  assert.deepEqual(errors, ['來源沒有回應或網路受限']);
  assert.equal(fixture.controller.getFallbackCount(), 1);
  assert.deepEqual(fixture.calls.closed, ['session-1', 'session-2']);
  assert.equal(FakeHls.instances[1].destroyed, true);
});

test('playback controller closes a late stale session instead of attaching it', async () => {
  let resolveFirst;
  const opened = [];
  const fixture = await makeController({ bridge: {
    openStream: url => {
      opened.push(url);
      if (opened.length === 1) return new Promise(resolve => { resolveFirst = resolve; });
      return Promise.resolve({ id: 'fresh-session', url: 'northsignal://app/fresh' });
    }
  } });

  const staleLoad = fixture.controller.loadSource(false);
  const currentLoad = fixture.controller.loadSource(false);
  assert.equal(await currentLoad, true);
  resolveFirst({ id: 'stale-session', url: 'northsignal://app/stale' });
  assert.equal(await staleLoad, false);
  assert.deepEqual(fixture.calls.closed, ['stale-session']);
  assert.equal(FakeHls.instances.length, 1);
  assert.equal(FakeHls.instances[0].url, 'northsignal://app/fresh');
});

const test = require('node:test');
const assert = require('node:assert/strict');

class FakeMediaRecorder {
  static isTypeSupported() { return true; }
  static shouldThrowOnStart = false;
  static instances = [];

  constructor(stream, options) {
    this.stream = stream;
    this.options = options;
    this.state = 'inactive';
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    if (FakeMediaRecorder.shouldThrowOnStart) throw new Error('start failed');
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    queueMicrotask(() => this.onstop?.());
  }
}

async function createFixture({ startRecording, throwOnStart = false } = {}) {
  const { createRecordingController } = await import('../renderer/modules/recording-controller.mjs');
  FakeMediaRecorder.instances = [];
  FakeMediaRecorder.shouldThrowOnStart = throwOnStart;
  let trackStops = 0;
  const states = [];
  const notices = [];
  const calls = { starts: 0, writes: 0, finishes: 0, aborts: 0 };
  const stream = { getTracks: () => [{ stop: () => { trackStops += 1; } }] };
  const video = { paused: false, videoWidth: 1280, captureStream: () => stream };
  const controller = createRecordingController({
    bridge: {
      startRecording: payload => {
        calls.starts += 1;
        return startRecording ? startRecording(payload) : Promise.resolve({ id: `recording-${calls.starts}` });
      },
      writeRecordingChunk: async () => { calls.writes += 1; },
      finishRecording: async id => { calls.finishes += 1; return { id, filename: 'show.webm' }; },
      abortRecording: async () => { calls.aborts += 1; }
    },
    getVideo: () => video,
    getFilename: () => 'KCTV-show.webm',
    getChannel: () => 'KCTV',
    getMediaRecorder: () => FakeMediaRecorder,
    onState: state => states.push(state),
    onNotice: (type, payload) => notices.push({ type, payload }),
    setIntervalFn: () => 1,
    clearIntervalFn: () => {}
  });
  return { controller, calls, states, notices, stream, getTrackStops: () => trackStops };
}

test('recording controller prevents overlapping starts and finishes one session', async () => {
  let resolveSession;
  const fixture = await createFixture({ startRecording: () => new Promise(resolve => { resolveSession = resolve; }) });
  const firstStart = fixture.controller.start();
  assert.equal(fixture.controller.isStarting(), true);
  assert.equal(fixture.controller.isPlaybackChangeBlocked(), true);
  assert.equal(await fixture.controller.start(), false);
  assert.equal(fixture.calls.starts, 1);

  resolveSession({ id: 'only-session' });
  assert.equal(await firstStart, true);
  assert.equal(fixture.controller.isRecording(), true);
  assert.equal(fixture.controller.isPlaybackChangeBlocked(), true);
  assert.equal(FakeMediaRecorder.instances.length, 1);

  const idle = new Promise(resolve => {
    const original = fixture.states.push.bind(fixture.states);
    fixture.states.push = (...values) => {
      const result = original(...values);
      if (values.includes('idle')) resolve();
      return result;
    };
  });
  assert.equal(fixture.controller.stop(), true);
  assert.equal(fixture.controller.isBusy(), true);
  assert.equal(fixture.controller.isPlaybackChangeBlocked(), true);
  await idle;
  assert.equal(fixture.calls.finishes, 1);
  assert.equal(fixture.calls.aborts, 0);
  assert.equal(fixture.getTrackStops(), 1);
  assert.equal(fixture.controller.isRecording(), false);
  assert.equal(fixture.controller.isPlaybackChangeBlocked(), false);
});

test('recording controller aborts failed MediaRecorder startup and can retry cleanly', async () => {
  const fixture = await createFixture({ throwOnStart: true });
  assert.equal(await fixture.controller.start(), false);
  assert.equal(fixture.calls.starts, 1);
  assert.equal(fixture.calls.aborts, 1);
  assert.equal(fixture.getTrackStops(), 1);
  assert.equal(fixture.controller.isBusy(), false);
  assert.equal(fixture.controller.isRecording(), false);
  assert.equal(fixture.controller.isPlaybackChangeBlocked(), false);

  FakeMediaRecorder.shouldThrowOnStart = false;
  assert.equal(await fixture.controller.start(), true);
  assert.equal(fixture.calls.starts, 2);
});

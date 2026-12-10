function mediaStreamFor(video) {
  if (typeof video?.captureStream === 'function') return video.captureStream();
  if (typeof video?.mozCaptureStream === 'function') return video.mozCaptureStream();
  return null;
}

export function createRecordingController({
  bridge,
  getVideo,
  getFilename,
  getChannel,
  getMediaRecorder = () => globalThis.MediaRecorder,
  onState = () => {},
  onNotice = () => {},
  onElapsed = () => {},
  now = () => Date.now(),
  setIntervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval
}) {
  let recorder = null;
  let starting = false;
  let finalizing = false;
  let completionStarted = false;
  let failure = null;
  let writeQueue = Promise.resolve();
  let recordingStartedAt = 0;
  let recordingClock = null;

  const notify = async (type, payload) => {
    try { await onNotice(type, payload); }
    catch (error) { console.error('Recording notification callback failed.', error); }
  };

  function setState(value) {
    onState(value);
  }

  async function finalize(mediaRecorder, recordingSession, mediaStream) {
    if (completionStarted) return;
    completionStarted = true;
    finalizing = true;
    setState('finalizing');
    try {
      await writeQueue;
      if (failure) {
        await bridge.abortRecording(recordingSession.id);
        await notify('incomplete');
      } else {
        const item = await bridge.finishRecording(recordingSession.id);
        await notify('saved', item);
      }
    } catch (error) {
      await bridge.abortRecording(recordingSession.id).catch(() => {});
      await notify('finish-error', error);
    } finally {
      clearIntervalFn(recordingClock);
      recordingClock = null;
      mediaStream.getTracks().forEach(track => track.stop());
      if (recorder === mediaRecorder) recorder = null;
      failure = null;
      writeQueue = Promise.resolve();
      completionStarted = false;
      finalizing = false;
      setState('idle');
    }
  }

  function requestStop(mediaRecorder) {
    if (finalizing || mediaRecorder.state !== 'recording') return false;
    finalizing = true;
    setState('finalizing');
    try {
      mediaRecorder.stop();
      return true;
    } catch (error) {
      finalizing = false;
      failure ||= error;
      setState('recording');
      void notify('stop-error', error);
      return false;
    }
  }

  async function start() {
    if (starting || finalizing || recorder) return false;

    const video = getVideo();
    if (!video || video.paused || !video.videoWidth) {
      await notify('not-ready');
      return false;
    }
    const MediaRecorderCtor = getMediaRecorder();
    let mediaStream;
    try { mediaStream = mediaStreamFor(video); }
    catch { mediaStream = null; }
    if (!mediaStream || !MediaRecorderCtor) {
      await notify('unsupported');
      return false;
    }

    starting = true;
    setState('starting');
    let recordingSession = null;
    let mediaRecorder = null;
    let startedSuccessfully = false;
    try {
      recordingSession = await bridge.startRecording({ filename: getFilename(), channel: getChannel() });
      const supportedType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
        .find(type => typeof MediaRecorderCtor.isTypeSupported === 'function' && MediaRecorderCtor.isTypeSupported(type));
      mediaRecorder = new MediaRecorderCtor(mediaStream, supportedType ? { mimeType: supportedType } : undefined);
      failure = null;
      writeQueue = Promise.resolve();

      mediaRecorder.ondataavailable = event => {
        if (!event.data?.size || failure) return;
        writeQueue = writeQueue.then(async () => {
          if (failure) return;
          await bridge.writeRecordingChunk({ id: recordingSession.id, data: await event.data.arrayBuffer() });
        }).catch(error => {
          failure = error;
          void notify('write-error', error);
          requestStop(mediaRecorder);
        });
      };

      mediaRecorder.onerror = () => {
        failure = new Error('MediaRecorder error');
        requestStop(mediaRecorder);
      };

      let stopHandled = false;
      mediaRecorder.onstop = () => {
        if (stopHandled) return;
        stopHandled = true;
        void finalize(mediaRecorder, recordingSession, mediaStream);
      };

      recordingStartedAt = now();
      mediaRecorder.start(1000);
      recorder = mediaRecorder;
      startedSuccessfully = true;
      recordingClock = setIntervalFn(() => onElapsed(Math.floor((now() - recordingStartedAt) / 1000)), 500);
      setState('recording');
      await notify('started');
      return true;
    } catch (error) {
      if (!startedSuccessfully) {
        if (mediaRecorder) {
          mediaRecorder.ondataavailable = null;
          mediaRecorder.onerror = null;
          mediaRecorder.onstop = null;
          try { if (mediaRecorder.state !== 'inactive') mediaRecorder.stop(); } catch { /* Ignore an inactive partial recorder. */ }
        }
        if (recordingSession?.id) await bridge.abortRecording(recordingSession.id).catch(() => {});
        mediaStream.getTracks().forEach(track => track.stop());
        if (recorder === mediaRecorder) recorder = null;
        failure = null;
        writeQueue = Promise.resolve();
        clearIntervalFn(recordingClock);
        recordingClock = null;
        setState('idle');
        await notify('start-error', error);
      }
      return false;
    } finally {
      starting = false;
      if (!startedSuccessfully && !finalizing) setState('idle');
    }
  }

  function stop() {
    if (starting || finalizing || !recorder) return false;
    return requestStop(recorder);
  }

  function toggle() {
    return recorder?.state === 'recording' ? stop() : start();
  }

  return Object.freeze({
    start,
    stop,
    toggle,
    isStarting: () => starting,
    isFinalizing: () => finalizing,
    isRecording: () => recorder?.state === 'recording',
    isBusy: () => starting || finalizing,
    isPlaybackChangeBlocked: () => starting || finalizing || recorder?.state === 'recording'
  });
}

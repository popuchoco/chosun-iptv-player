export function createPlaybackController({
  bridge,
  video,
  getHlsEngine = () => globalThis.Hls,
  getSources,
  isAutoFailover = () => true,
  onReset = () => {},
  onConnecting = () => {},
  onReady = () => {},
  onFallback = () => {},
  onError = () => {},
  onUnsupported = () => {},
  onPlayRejected = () => {}
}) {
  let sourceIndex = 0;
  let fallbackCount = 0;
  let requestToken = 0;
  let hasStarted = false;
  let hls = null;
  let activeSessionId = null;

  function releaseActiveResources() {
    if (hls) {
      try { hls.destroy(); } catch (error) { console.warn(error); }
      hls = null;
    }
    if (activeSessionId) {
      const sessionId = activeSessionId;
      activeSessionId = null;
      bridge.closeStream(sessionId).catch(error => console.warn('Unable to close stream proxy session.', error));
    }
  }

  function stopCurrent() {
    releaseActiveResources();
    video.pause();
    video.removeAttribute('src');
    video.load();
    onReset();
  }

  function fail(reason, token) {
    if (token !== requestToken) return;
    const sources = getSources();
    if (isAutoFailover() && fallbackCount < sources.length - 1) {
      fallbackCount += 1;
      sourceIndex = (sourceIndex + 1) % sources.length;
      onFallback({ count: fallbackCount, total: sources.length - 1, source: sources[sourceIndex] });
      void loadSource(true);
      return;
    }
    releaseActiveResources();
    onError(reason);
  }

  async function loadSource(autoplay = true) {
    const sources = getSources();
    const selected = sources[sourceIndex];
    if (!selected) return false;
    const token = ++requestToken;
    stopCurrent();
    onConnecting(selected);

    let proxySession;
    try {
      proxySession = await bridge.openStream(selected.url);
      if (token !== requestToken) {
        await bridge.closeStream(proxySession.id);
        return false;
      }
      activeSessionId = proxySession.id;
    } catch (error) {
      fail(error.message || '本機串流代理無法啟動', token);
      return false;
    }

    let readyHandled = false;
    const ready = () => {
      if (token !== requestToken || readyHandled) return;
      readyHandled = true;
      onReady(selected);
      if (autoplay) video.play().catch(onPlayRejected);
    };

    const HlsEngine = getHlsEngine();
    if (HlsEngine && HlsEngine.isSupported()) {
      hls = new HlsEngine({ enableWorker: true, lowLatencyMode: true, backBufferLength: 45, maxLiveSyncPlaybackRate: 1.15 });
      hls.loadSource(proxySession.url);
      hls.attachMedia(video);
      hls.on(HlsEngine.Events.MANIFEST_PARSED, ready);
      hls.on(HlsEngine.Events.ERROR, (_event, data) => {
        if (token !== requestToken || !data.fatal) return;
        const reason = data.type === HlsEngine.ErrorTypes.NETWORK_ERROR ? '來源沒有回應或網路受限' : '串流格式或媒體錯誤';
        fail(reason, token);
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.crossOrigin = 'anonymous';
      video.src = proxySession.url;
      video.addEventListener('loadedmetadata', ready, { once: true });
      video.addEventListener('error', () => fail('瀏覽器無法讀取此串流', token), { once: true });
      video.load();
    } else {
      releaseActiveResources();
      onUnsupported();
      return false;
    }
    return true;
  }

  async function start() {
    fallbackCount = 0;
    hasStarted = true;
    if (hls || video.currentSrc) {
      try { await video.play(); return true; } catch { /* Retry source setup below. */ }
    }
    return loadSource(true);
  }

  function setSourceIndex(index) {
    const sources = getSources();
    sourceIndex = Math.max(0, Math.min(Math.floor(Number(index) || 0), Math.max(0, sources.length - 1)));
    fallbackCount = 0;
    return sourceIndex;
  }

  function resetForChannel() {
    sourceIndex = 0;
    fallbackCount = 0;
  }

  function retry() {
    fallbackCount = 0;
    return loadSource(true);
  }

  function dispose() {
    requestToken += 1;
    stopCurrent();
  }

  return Object.freeze({
    start,
    loadSource,
    retry,
    setSourceIndex,
    resetForChannel,
    dispose,
    hasStarted: () => hasStarted,
    getSourceIndex: () => sourceIndex,
    getFallbackCount: () => fallbackCount
  });
}

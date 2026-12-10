import { compactFolder, dateLabel, filenameTime, formatTime, humanSize } from './modules/formatters.mjs';
import { createChannelSelector } from './modules/channel-selector.mjs';
import { renderCaptureLibrary } from './modules/capture-library.mjs';

(() => {
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  let channels = Object.create(null);

  const video = $('#video');
  const videoStage = $('#videoStage');
  const sourceList = $('#sourceList');
  const toast = $('#toast');
  const playerError = $('#playerError');
  let activeChannel = 'kctv';
  let sourceIndex = 0;
  let hls = null;
  let activeStreamSession = null;
  let attemptToken = 0;
  let fallbackCount = 0;
  let hasStarted = false;
  let settings = null;
  let captures = [];
  let filterKind = 'all';
  let hlsError = null;
  let recorder = null;
  let recorderStream = null;
  let recordingId = null;
  let recordingStartedAt = 0;
  let recordingClock = null;
  let recordingWriteQueue = Promise.resolve();
  let recordingFailure = null;
  let toastTimer = null;

  const source = () => channels[activeChannel].sources[sourceIndex];
  const safeChannelId = () => activeChannel.toUpperCase();

  function showToast(message, error = false) {
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function updateStatus(message, mode = 'idle') {
    const active = channels[activeChannel];
    const chip = $('#connectionChip');
    chip.classList.toggle('connected', mode === 'online');
    chip.classList.toggle('connecting', mode === 'connecting');
    chip.classList.toggle('recording', mode === 'recording');
    $('#connectionText').textContent = message;
    $('#railSignalLabel').textContent = mode === 'online' ? '訊號已連線' : mode === 'connecting' ? '正在連線' : mode === 'recording' ? '正在錄影' : message;
    $('#railPip').className = `signal-pip${mode === 'online' ? ' live' : mode === 'recording' ? ' record' : ''}`;
    $('#railChannel').textContent = active?.short || '頻道未載入';
    $('#railHost').textContent = mode === 'online' && active ? source().label : mode === 'connecting' ? '正在嘗試來源' : '尚未播放';
    const health = $('#sourceHealth');
    health.className = `source-health${mode === 'online' ? ' online' : mode === 'connecting' ? ' connecting' : ''}`;
    health.lastElementChild.textContent = mode === 'online' ? '已連線' : mode === 'connecting' ? '連線中' : mode === 'recording' ? '錄影中' : '待命';
    $('#meterHint').textContent = mode === 'online' ? '緩衝' : mode === 'connecting' ? '連線' : '待命';
    if (mode === 'idle') {
      $('#meterFill').style.width = '0%';
      $('#meterValue').textContent = '--';
    }
  }

  function updateBufferMeter() {
    if (!video.buffered.length || !Number.isFinite(video.currentTime)) return;
    const end = video.buffered.end(video.buffered.length - 1);
    const seconds = Math.max(0, end - video.currentTime);
    const ratio = Math.min(100, Math.round(seconds / 18 * 100));
    $('#meterFill').style.width = `${ratio}%`;
    $('#meterValue').textContent = `${seconds.toFixed(1)}s`;
  }

  function renderChannelSelector() {
    const catalog = Object.values(channels);
    const strip = $('#channelStrip');
    strip.replaceChildren(createChannelSelector(catalog, activeChannel));
    strip.setAttribute('aria-busy', 'false');
  }

  function renderChannel() {
    const data = channels[activeChannel];
    if (!data) return;
    $$('.channel-tab').forEach(button => {
      const active = button.dataset.channel === activeChannel;
      button.classList.toggle('selected', active);
      button.setAttribute('aria-pressed', String(active));
    });
    $('#monitorChannelName').textContent = data.name;
    $('#monitorQuality').textContent = data.quality;
    $('#footerFormat').textContent = `HLS / ${data.quality}`;
    $('#railChannel').textContent = data.short;
    $('#settingsSourceSummary').textContent = `目前選取頻道：${data.name}`;
    video.setAttribute('aria-label', `${data.name}直播畫面`);
    renderSourceList();
  }

  function renderSourceList() {
    const sources = channels[activeChannel].sources;
    sourceIndex = Math.max(0, Math.min(sourceIndex, sources.length - 1));
    sourceList.replaceChildren();
    sources.forEach((item, index) => {
      const label = document.createElement('label');
      label.className = `source-option${index === sourceIndex ? ' selected' : ''}`;
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'streamSource';
      radio.value = String(index);
      radio.checked = index === sourceIndex;
      radio.setAttribute('aria-label', item.label);
      const copy = document.createElement('span');
      copy.className = 'source-option-copy';
      const strong = document.createElement('strong');
      strong.textContent = item.label;
      const small = document.createElement('small');
      small.textContent = item.url.replace(/^https:\/\//, '');
      copy.append(strong, small);
      label.append(radio, copy);
      radio.addEventListener('change', () => selectSource(index));
      sourceList.append(label);
    });
    $('#sourceCount').textContent = String(sources.length).padStart(2, '0');
    $('#currentSourceLabel').textContent = sources[sourceIndex].label;
    $('#currentSourceAddress').textContent = sources[sourceIndex].url.replace(/^https:\/\//, '');
    $('#stageSource').textContent = sources[sourceIndex].label;
  }

  function stopHls() {
    if (hls) {
      try { hls.destroy(); } catch (error) { console.warn(error); }
      hls = null;
    }
    if (activeStreamSession) {
      const sessionId = activeStreamSession;
      activeStreamSession = null;
      window.northSignal.closeStream(sessionId).catch(error => console.warn('Unable to close stream proxy session.', error));
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    videoStage.classList.remove('has-video');
    $('#standby').hidden = false;
    playerError.classList.remove('show');
    $('#buffering').classList.remove('show');
    setPlayButton(false);
  }

  function setPlayButton(playing) {
    const button = $('#playButton');
    button.setAttribute('aria-label', playing ? '暫停' : '播放');
    button.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-${playing ? 'pause' : 'play'}"/></svg>`;
  }

  function renderWindowState(maximized) {
    const button = $('#windowMaximize');
    const action = maximized ? '還原視窗' : '最大化';
    button.setAttribute('aria-label', action);
    button.title = action;
    $('use', button).setAttribute('href', `#icon-window-${maximized ? 'restore' : 'maximize'}`);
  }

  async function toggleWindowMaximize() {
    try { renderWindowState(await window.northSignal.toggleMaximizeWindow()); }
    catch (error) { console.error(error); showToast('無法調整視窗大小。', true); }
  }

  async function loadSource(token = ++attemptToken, autoplay = true) {
    const selected = source();
    if (!selected) return;
    stopHls();
    const currentToken = token;
    updateStatus('正在連線', 'connecting');
    $('#playbackHint').textContent = `正在連線：${selected.label}`;
    $('#meterHint').textContent = '連線';
    $('#meterFill').style.width = '8%';
    $('#meterValue').textContent = '…';
    playerError.classList.remove('show');
    hlsError = null;

    let proxySession;
    try {
      proxySession = await window.northSignal.openStream(selected.url);
      if (currentToken !== attemptToken) {
        await window.northSignal.closeStream(proxySession.id);
        return;
      }
      activeStreamSession = proxySession.id;
    } catch (error) {
      if (currentToken === attemptToken) handleStreamError(error.message || '本機串流代理無法啟動', currentToken);
      return;
    }

    const onReady = () => {
      if (currentToken !== attemptToken) return;
      updateStatus('訊號已連線', 'online');
      $('#playbackHint').textContent = `播放來源：${selected.label}`;
      if (autoplay) video.play().catch(() => showToast('瀏覽器未允許播放，請再按一次播放。', true));
    };

    const HlsEngine = window.Hls;
    if (HlsEngine && HlsEngine.isSupported()) {
      hls = new HlsEngine({ enableWorker: true, lowLatencyMode: true, backBufferLength: 45, maxLiveSyncPlaybackRate: 1.15 });
      hls.loadSource(proxySession.url);
      hls.attachMedia(video);
      hls.on(HlsEngine.Events.MANIFEST_PARSED, onReady);
      hls.on(HlsEngine.Events.ERROR, (_event, data) => {
        if (currentToken !== attemptToken || !data.fatal) return;
        const reason = data.type === HlsEngine.ErrorTypes.NETWORK_ERROR ? '來源沒有回應或網路受限' : '串流格式或媒體錯誤';
        handleStreamError(reason, currentToken);
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.crossOrigin = 'anonymous';
      video.src = proxySession.url;
      video.addEventListener('loadedmetadata', onReady, { once: true });
      video.addEventListener('error', () => { if (currentToken === attemptToken) handleStreamError('瀏覽器無法讀取此串流', currentToken); }, { once: true });
      video.load();
    } else {
      showPlayerError('此播放器無法解讀 HLS', '請檢查 hls.js 是否已載入，然後重新啟動程式。');
      updateStatus('不支援 HLS', 'idle');
    }
  }

  function handleStreamError(reason, token) {
    if (token !== attemptToken) return;
    const list = channels[activeChannel].sources;
    const canAdvance = $('#autoFailover').checked && fallbackCount < list.length - 1;
    if (canAdvance) {
      fallbackCount += 1;
      sourceIndex = (sourceIndex + 1) % list.length;
      renderSourceList();
      showToast(`來源無回應，正在嘗試備援 ${fallbackCount}/${list.length - 1}`);
      loadSource(++attemptToken, true);
      return;
    }
    hlsError = reason;
    updateStatus('來源無法連線', 'idle');
    $('#playbackHint').textContent = '無法接收訊號';
    showPlayerError('無法載入此訊號', `${reason}。可切換其他來源，或在訊號恢復後重試。`);
  }

  function showPlayerError(title, message) {
    $('#playerErrorTitle').textContent = title;
    $('#playerErrorMessage').textContent = message;
    playerError.classList.add('show');
  }

  async function startPlayback() {
    fallbackCount = 0;
    hasStarted = true;
    if (hls || video.currentSrc) {
      try { await video.play(); return; } catch { /* Retry source setup below. */ }
    }
    loadSource(++attemptToken, true);
  }

  function selectChannel(channelId) {
    if (!channels[channelId] || recorder?.state === 'recording') {
      if (recorder?.state === 'recording') showToast('請先停止錄影，再切換頻道。', true);
      return;
    }
    activeChannel = channelId;
    sourceIndex = 0;
    fallbackCount = 0;
    window.northSignal.setLastChannel(channelId).catch(error => {
      console.error(error);
      showToast('無法儲存上次使用的頻道。', true);
    });
    renderChannelSelector();
    renderChannel();
    if (hasStarted) loadSource(++attemptToken, true);
    else updateStatus('待命中', 'idle');
  }

  function selectSource(index) {
    if (recorder?.state === 'recording') {
      renderSourceList();
      showToast('請先停止錄影，再切換串流來源。', true);
      return;
    }
    sourceIndex = index;
    fallbackCount = 0;
    renderSourceList();
    if (hasStarted) loadSource(++attemptToken, true);
  }

  async function takeScreenshot() {
    if (!video.videoWidth || !video.videoHeight) {
      showToast('目前沒有可擷取的畫面，請先開始播放。', true);
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d', { alpha: false });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG encoding failed')), 'image/png'));
      const item = await window.northSignal.saveScreenshot({
        filename: `${safeChannelId()}-${filenameTime()}.png`,
        channel: channels[activeChannel].short,
        data: await blob.arrayBuffer()
      });
      await refreshCaptures();
      showToast(`截圖已儲存：${item.filename}`);
    } catch (error) {
      console.error(error);
      showToast('無法截取此畫面。來源可能禁止跨來源擷取（CORS）。', true);
    }
  }

  function mediaCaptureStream() {
    if (typeof video.captureStream === 'function') return video.captureStream();
    if (typeof video.mozCaptureStream === 'function') return video.mozCaptureStream();
    return null;
  }

  async function startRecording() {
    if (video.paused || !video.videoWidth) {
      showToast('請先開始播放並等待畫面載入，再開始錄影。', true);
      return;
    }
    const stream = mediaCaptureStream();
    if (!stream || !window.MediaRecorder) {
      showToast('目前播放器引擎不支援錄製媒體。', true);
      return;
    }
    let session;
    try {
      session = await window.northSignal.startRecording({
        filename: `${safeChannelId()}-${filenameTime()}.webm`,
        channel: channels[activeChannel].short
      });
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder = mediaRecorder;
      recorderStream = stream;
      recordingId = session.id;
      recordingFailure = null;
      recordingWriteQueue = Promise.resolve();

      mediaRecorder.ondataavailable = event => {
        if (!event.data?.size || recordingFailure) return;
        const id = session.id;
        recordingWriteQueue = recordingWriteQueue.then(async () => {
          if (recordingFailure) return;
          await window.northSignal.writeRecordingChunk({ id, data: await event.data.arrayBuffer() });
        }).catch(error => {
          recordingFailure = error;
          console.error(error);
          showToast('錄影寫入失敗，正在安全結束錄影。', true);
          if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
        });
      };

      mediaRecorder.onerror = () => {
        recordingFailure = new Error('MediaRecorder error');
        if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
      };

      mediaRecorder.onstop = async () => {
        try {
          await recordingWriteQueue;
          if (recordingFailure) {
            await window.northSignal.abortRecording(session.id);
            showToast('錄影未能完整寫入，已取消不完整檔案。', true);
          } else {
            const item = await window.northSignal.finishRecording(session.id);
            await refreshCaptures();
            showToast(`錄影已儲存：${item.filename}`);
          }
        } catch (error) {
          console.error(error);
          await window.northSignal.abortRecording(session.id).catch(() => {});
          showToast(`錄影存檔失敗：${error.message}`, true);
        } finally {
          clearInterval(recordingClock);
          stream.getTracks().forEach(track => track.stop());
          recorder = null;
          recorderStream = null;
          recordingId = null;
          recordingFailure = null;
          recordButtonState(false);
          updateStatus(video.paused ? '已暫停' : '訊號已連線', video.paused ? 'idle' : 'online');
        }
      };

      recordingStartedAt = Date.now();
      mediaRecorder.start(1000);
      recordButtonState(true);
      updateStatus('正在錄影', 'recording');
      clearInterval(recordingClock);
      recordingClock = setInterval(updateRecordingClock, 500);
      showToast('錄影已開始。按下停止錄影即可完成存檔。');
    } catch (error) {
      console.error(error);
      stream.getTracks().forEach(track => track.stop());
      if (session?.id) await window.northSignal.abortRecording(session.id).catch(() => {});
      showToast('無法啟動錄影，請確認目的資料夾可寫入。', true);
    }
  }

  function recordButtonState(active) {
    const button = $('#recordButton');
    button.classList.toggle('recording', active);
    button.setAttribute('aria-label', active ? '停止錄影' : '開始錄影');
    $('#recordButtonText').textContent = active ? '停止錄影' : '開始錄影';
    $('.record-core', button).style.borderRadius = active ? '2px' : '50%';
    $('.record-core', button).style.width = active ? '8px' : '8px';
    $('.record-core', button).style.height = active ? '8px' : '8px';
  }

  function updateRecordingClock() {
    const elapsed = Math.floor((Date.now() - recordingStartedAt) / 1000);
    $('#playbackHint').textContent = `錄影中 ${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  }

  function stopRecording() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  function setView(name) {
    if (!$('#view-' + name)) return;
    if (recorder?.state === 'recording' && name !== 'live') {
      showToast('先停止錄影，再離開即時收看。', true);
      return;
    }
    $$('.view').forEach(view => {
      const active = view.id === `view-${name}`;
      view.classList.toggle('active', active);
      view.hidden = !active;
    });
    $$('.nav-button:not(.settings-gear)').forEach(button => {
      const active = button.dataset.view === name;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    const settingsButton = $('.settings-gear');
    settingsButton.classList.toggle('active', name === 'settings');
    settingsButton.setAttribute('aria-pressed', String(name === 'settings'));
    const context = name === 'live' ? ['現場監看', '訊號接收'] : name === 'captures' ? ['本機媒體', '擷取檔案'] : ['個人化', '偏好設定'];
    $('#topbarContext').textContent = context[0];
    $('#topbarSub').textContent = context[1];
    const heading = $(`#${name}Heading`);
    heading?.focus({ preventScroll: true });
    document.title = `${heading?.textContent || '北方訊號'}｜北方訊號`;
    if (name === 'captures') refreshCaptures();
    if (name === 'settings') syncSettingsUI();
  }

  function renderCaptures() {
    renderCaptureLibrary({ captures, filterKind });
  }

  async function refreshCaptures() {
    try {
      captures = await window.northSignal.listCaptures();
      renderCaptures();
    } catch (error) {
      console.error(error);
      showToast('無法讀取本機擷取檔案。', true);
    }
  }

  function syncSettingsUI() {
    if (!settings) return;
    $('#settingsScreenshotPath').textContent = settings.screenshotDir;
    $('#settingsRecordingPath').textContent = settings.recordingDir;
    $('#quickScreenshotPath').textContent = compactFolder(settings.screenshotDir);
    $('#quickRecordingPath').textContent = compactFolder(settings.recordingDir);
    $('#autoFailover').checked = Boolean(settings.autoFailover);
    $('#settingsFailover').checked = Boolean(settings.autoFailover);
    $('#settingsSourceSummary').textContent = `目前選取頻道：${channels[activeChannel].name}`;
  }

  async function chooseDirectory(kind) {
    if (recorder?.state === 'recording') {
      showToast('請先停止錄影，再更改錄影資料夾。', true);
      return;
    }
    try {
      const result = await window.northSignal.chooseDirectory(kind);
      if (!result.canceled) {
        settings = result.settings;
        syncSettingsUI();
        showToast(`已更新${kind === 'screenshot' ? '截圖' : '錄影'}資料夾。`);
      }
    } catch (error) {
      console.error(error);
      showToast(`無法選擇資料夾：${error.message}`, true);
    }
  }

  async function openFolder(kind) {
    try { await window.northSignal.openFolder(kind); }
    catch (error) { console.error(error); showToast(`無法開啟資料夾：${error.message}`, true); }
  }

  async function toggleFailover(value) {
    try {
      const saved = await window.northSignal.setAutoFailover(value);
      settings.autoFailover = saved;
      $('#autoFailover').checked = saved;
      $('#settingsFailover').checked = saved;
    } catch (error) {
      console.error(error);
      showToast('無法儲存備援來源設定。', true);
    }
  }

  function updateClock() {
    const now = new Date();
    $('#clock').textContent = formatTime(now);
    $('#dateText').textContent = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(now);
  }

  function attachEvents() {
    $$('.nav-button').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
    $$('[data-go-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.goView)));
    $('#windowMinimize').addEventListener('click', () => window.northSignal.minimizeWindow());
    $('#windowMaximize').addEventListener('click', toggleWindowMaximize);
    $('#windowClose').addEventListener('click', () => window.northSignal.closeWindow());
    $('#titlebarDragRegion').addEventListener('dblclick', event => {
      if (!event.target.closest('button')) toggleWindowMaximize();
    });
    window.northSignal.onWindowStateChange(renderWindowState);
    $('#channelStrip').addEventListener('click', event => {
      const button = event.target.closest('button[data-channel]');
      if (button) selectChannel(button.dataset.channel);
    });
    $('#startButton').addEventListener('click', startPlayback);
    $('#playButton').addEventListener('click', () => video.paused ? startPlayback() : video.pause());
    $('#retryButton').addEventListener('click', () => { fallbackCount = 0; loadSource(++attemptToken, true); });
    $('#reloadSource').addEventListener('click', () => { fallbackCount = 0; loadSource(++attemptToken, true); });
    $('#autoFailover').addEventListener('change', event => toggleFailover(event.target.checked));
    $('#settingsFailover').addEventListener('change', event => toggleFailover(event.target.checked));
    $('#screenshotButton').addEventListener('click', takeScreenshot);
    $('#recordButton').addEventListener('click', () => recorder?.state === 'recording' ? stopRecording() : startRecording());
    $('#previousChannel').addEventListener('click', () => moveChannel(-1));
    $('#nextChannel').addEventListener('click', () => moveChannel(1));
    $('#volume').addEventListener('input', event => { video.volume = Number(event.target.value); });
    $('#fullscreenButton').addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) await videoStage.requestFullscreen();
        else await document.exitFullscreen();
      } catch (error) { showToast('無法切換全螢幕。', true); }
    });

    $$('[data-choose-directory]').forEach(button => button.addEventListener('click', () => chooseDirectory(button.dataset.chooseDirectory)));
    $$('[data-open-folder]').forEach(button => button.addEventListener('click', () => openFolder(button.dataset.openFolder)));

    $('#captureSearch').addEventListener('input', renderCaptures);
    $$('.filter-button').forEach(button => button.addEventListener('click', () => {
      filterKind = button.dataset.filter;
      $$('.filter-button').forEach(item => item.classList.toggle('active', item === button));
      renderCaptures();
    }));
    $('#captureGrid').addEventListener('click', async event => {
      const actionButton = event.target.closest('button[data-action]');
      if (!actionButton) return;
      const card = actionButton.closest('.capture-card');
      try {
        if (actionButton.dataset.action === 'reveal') await window.northSignal.revealCapture(card.dataset.path);
        else await window.northSignal.openCapture(card.dataset.path);
      } catch (error) {
        console.error(error);
        showToast(`無法開啟檔案：${error.message}`, true);
      }
    });

    video.addEventListener('playing', () => {
      videoStage.classList.add('has-video');
      $('#standby').hidden = true;
      $('#buffering').classList.remove('show');
      playerError.classList.remove('show');
      setPlayButton(true);
      $('#playbackHint').textContent = `播放來源：${source().label}`;
      if (recorder?.state !== 'recording') updateStatus('訊號已連線', 'online');
      updateBufferMeter();
    });
    video.addEventListener('loadeddata', () => {
      videoStage.classList.add('has-video');
      $('#standby').hidden = true;
    });
    video.addEventListener('pause', () => {
      setPlayButton(false);
      if (recorder?.state !== 'recording') {
        updateStatus('已暫停', 'idle');
        $('#playbackHint').textContent = '已暫停';
      }
    });
    video.addEventListener('waiting', () => {
      if (hasStarted) {
        $('#buffering').classList.add('show');
        if (recorder?.state !== 'recording') updateStatus('緩衝中', 'connecting');
      }
    });
    video.addEventListener('canplay', () => $('#buffering').classList.remove('show'));
    video.addEventListener('timeupdate', updateBufferMeter);
    video.addEventListener('progress', updateBufferMeter);

    document.addEventListener('keydown', event => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Space' && !$('#view-live').hidden) {
        event.preventDefault();
        video.paused ? startPlayback() : video.pause();
      } else if (event.key.toLowerCase() === 's' && !$('#view-live').hidden) {
        takeScreenshot();
      } else if (event.key.toLowerCase() === 'r' && !$('#view-live').hidden) {
        recorder?.state === 'recording' ? stopRecording() : startRecording();
      }
    });
  }

  function moveChannel(delta) {
    if (recorder?.state === 'recording') {
      showToast('錄影期間無法切換頻道。', true);
      return;
    }
    const ids = Object.keys(channels);
    const index = (ids.indexOf(activeChannel) + delta + ids.length) % ids.length;
    selectChannel(ids[index]);
  }

  async function initialize() {
    attachEvents();
    renderWindowState(await window.northSignal.isWindowMaximized());
    video.volume = 0.8;
    updateClock();
    setInterval(updateClock, 1000);
    try {
      const catalog = await window.northSignal.getChannelCatalog();
      if (!Array.isArray(catalog) || catalog.length === 0) throw new Error('頻道目錄是空的。');
      channels = Object.fromEntries(catalog.map(channel => [channel.id, channel]));
      activeChannel = catalog[0].id;
      renderChannelSelector();
      settings = await window.northSignal.getSettings();
      if (channels[settings.lastChannel]) activeChannel = settings.lastChannel;
      renderChannelSelector();
      renderChannel();
      syncSettingsUI();
      await refreshCaptures();
    } catch (error) {
      console.error(error);
      showToast('播放器資料無法載入，請重新啟動程式。', true);
    }
    updateStatus('待命中', 'idle');
  }

  initialize();
})();

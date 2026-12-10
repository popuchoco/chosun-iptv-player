import { compactFolder, filenameTime, formatTime } from './modules/formatters.mjs';
import { createChannelSelector } from './modules/channel-selector.mjs';
import { renderCaptureLibrary } from './modules/capture-library.mjs';
import { createRecordingController } from './modules/recording-controller.mjs';
import { createPlaybackController } from './modules/playback-controller.mjs';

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
  let settings = null;
  let captures = [];
  let filterKind = 'all';
  let recordingController;
  let playbackController;
  let toastTimer = null;

  const source = () => channels[activeChannel]?.sources[playbackController?.getSourceIndex() || 0];
  const safeChannelId = () => activeChannel.toUpperCase();

  function showToast(message, error = false) {
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  recordingController = createRecordingController({
    bridge: window.northSignal,
    getVideo: () => video,
    getFilename: () => `${safeChannelId()}-${filenameTime()}.webm`,
    getChannel: () => channels[activeChannel]?.short || activeChannel.toUpperCase(),
    getMediaRecorder: () => window.MediaRecorder,
    onState: state => {
      if (state === 'starting') {
        recordButtonPending('準備錄影…', '正在準備錄影');
      } else if (state === 'recording') {
        recordButtonState(true);
        updateStatus('正在錄影', 'recording');
      } else if (state === 'finalizing') {
        recordButtonPending('正在存檔…', '正在完成錄影');
      } else if (state === 'idle') {
        recordButtonState(false);
        updateStatus(video.paused ? '已暫停' : '訊號已連線', video.paused ? 'idle' : 'online');
      }
    },
    onNotice: async (type, payload) => {
      if (type === 'not-ready') showToast('請先開始播放並等待畫面載入，再開始錄影。', true);
      else if (type === 'unsupported') showToast('目前播放器引擎不支援錄製媒體。', true);
      else if (type === 'start-error') {
        console.error(payload);
        showToast('無法啟動錄影，請確認目的資料夾可寫入。', true);
      } else if (type === 'started') showToast('錄影已開始。按下停止錄影即可完成存檔。');
      else if (type === 'write-error') {
        console.error(payload);
        showToast('錄影寫入失敗，正在安全結束錄影。', true);
      } else if (type === 'stop-error') {
        console.error(payload);
        showToast('錄影無法正常停止，請稍後再試。', true);
      } else if (type === 'incomplete') showToast('錄影未能完整寫入，已取消不完整檔案。', true);
      else if (type === 'saved') {
        await refreshCaptures();
        showToast(`錄影已儲存：${payload.filename}`);
      } else if (type === 'finish-error') {
        console.error(payload);
        showToast(`錄影存檔失敗：${payload.message}`, true);
      }
    },
    onElapsed: elapsed => {
      $('#playbackHint').textContent = `錄影中 ${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
    }
  });

  playbackController = createPlaybackController({
    bridge: window.northSignal,
    video,
    getHlsEngine: () => window.Hls,
    getSources: () => channels[activeChannel]?.sources || [],
    isAutoFailover: () => $('#autoFailover').checked,
    onReset: () => {
      videoStage.classList.remove('has-video');
      $('#standby').hidden = false;
      playerError.classList.remove('show');
      $('#buffering').classList.remove('show');
      setPlayButton(false);
    },
    onConnecting: selected => {
      updateStatus('正在連線', 'connecting');
      $('#playbackHint').textContent = `正在連線：${selected.label}`;
      $('#meterHint').textContent = '連線';
      $('#meterFill').style.width = '8%';
      $('#meterValue').textContent = '…';
      playerError.classList.remove('show');
    },
    onReady: selected => {
      updateStatus('訊號已連線', 'online');
      $('#playbackHint').textContent = `播放來源：${selected.label}`;
    },
    onFallback: ({ count, total }) => {
      renderSourceList();
      showToast(`來源無回應，正在嘗試備援 ${count}/${total}`);
    },
    onError: reason => {
      updateStatus('來源無法連線', 'idle');
      $('#playbackHint').textContent = '無法接收訊號';
      showPlayerError('無法載入此訊號', `${reason}。可切換其他來源，或在訊號恢復後重試。`);
    },
    onUnsupported: () => {
      showPlayerError('此播放器無法解讀 HLS', '請檢查 hls.js 是否已載入，然後重新啟動程式。');
      updateStatus('不支援 HLS', 'idle');
    },
    onPlayRejected: () => showToast('瀏覽器未允許播放，請再按一次播放。', true)
  });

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
    const sourceIndex = playbackController.getSourceIndex();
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

  function showPlayerError(title, message) {
    $('#playerErrorTitle').textContent = title;
    $('#playerErrorMessage').textContent = message;
    playerError.classList.add('show');
  }

  function startPlayback() { return playbackController.start(); }

  function retryPlayback() {
    if (recordingController.isPlaybackChangeBlocked()) {
      showToast('請先停止或完成錄影，再重新載入來源。', true);
      return;
    }
    playbackController.retry();
  }

  function selectChannel(channelId) {
    if (!channels[channelId] || recordingController.isPlaybackChangeBlocked()) {
      if (recordingController.isPlaybackChangeBlocked()) showToast('請先停止或完成錄影，再切換頻道。', true);
      return;
    }
    activeChannel = channelId;
    playbackController.resetForChannel();
    window.northSignal.setLastChannel(channelId).catch(error => {
      console.error(error);
      showToast('無法儲存上次使用的頻道。', true);
    });
    renderChannelSelector();
    renderChannel();
    if (playbackController.hasStarted()) playbackController.loadSource(true);
    else updateStatus('待命中', 'idle');
  }

  function selectSource(index) {
    if (recordingController.isPlaybackChangeBlocked()) {
      renderSourceList();
      showToast('請先停止錄影，再切換串流來源。', true);
      return;
    }
    playbackController.setSourceIndex(index);
    renderSourceList();
    if (playbackController.hasStarted()) playbackController.loadSource(true);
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

  function recordButtonState(active) {
    const button = $('#recordButton');
    button.classList.toggle('recording', active);
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.setAttribute('aria-label', active ? '停止錄影' : '開始錄影');
    button.title = active ? '停止錄影（R）' : '錄影（R）';
    $('#recordButtonText').textContent = active ? '停止錄影' : '開始錄影';
    $('.record-core', button).style.borderRadius = active ? '2px' : '50%';
  }

  function recordButtonPending(label, accessibleLabel) {
    const button = $('#recordButton');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-label', accessibleLabel);
    button.title = accessibleLabel;
    button.classList.remove('recording');
    $('#recordButtonText').textContent = label;
  }

  function setView(name) {
    if (!$('#view-' + name)) return;
    if (recordingController.isPlaybackChangeBlocked() && name !== 'live') {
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
    if (recordingController.isPlaybackChangeBlocked()) {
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
      if (settings) settings.autoFailover = saved;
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
    $('#dateText').textContent = new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(now);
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
    $('#retryButton').addEventListener('click', retryPlayback);
    $('#reloadSource').addEventListener('click', retryPlayback);
    $('#autoFailover').addEventListener('change', event => toggleFailover(event.target.checked));
    $('#settingsFailover').addEventListener('change', event => toggleFailover(event.target.checked));
    $('#screenshotButton').addEventListener('click', takeScreenshot);
    $('#recordButton').addEventListener('click', () => recordingController.toggle());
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
      if (!recordingController.isBusy() && !recordingController.isRecording()) updateStatus('訊號已連線', 'online');
      updateBufferMeter();
    });
    video.addEventListener('loadeddata', () => {
      videoStage.classList.add('has-video');
      $('#standby').hidden = true;
    });
    video.addEventListener('pause', () => {
      setPlayButton(false);
      if (!recordingController.isBusy() && !recordingController.isRecording()) {
        updateStatus('已暫停', 'idle');
        $('#playbackHint').textContent = '已暫停';
      }
    });
    video.addEventListener('waiting', () => {
      if (playbackController.hasStarted()) {
        $('#buffering').classList.add('show');
        if (!recordingController.isBusy() && !recordingController.isRecording()) updateStatus('緩衝中', 'connecting');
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
        recordingController.toggle();
      }
    });
  }

  function moveChannel(delta) {
    if (recordingController.isPlaybackChangeBlocked()) {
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
      const [catalog, version] = await Promise.all([
        window.northSignal.getChannelCatalog(),
        window.northSignal.getAppVersion()
      ]);
      if (!Array.isArray(catalog) || catalog.length === 0) throw new Error('頻道目錄是空的。');
      $('#versionTag').textContent = version;
      $('#aboutVersion').textContent = `${version} / Electron`;
      $('#aboutChannelCount').textContent = `${catalog.length} 組預設`;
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

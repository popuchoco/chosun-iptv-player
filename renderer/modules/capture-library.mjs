import { dateLabel, humanSize } from './formatters.mjs';

function icon(symbol) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${symbol}`);
  svg.append(use);
  return svg;
}

function captureIcon(kind) {
  return icon(kind === 'recording' ? 'icon-film' : 'icon-photo');
}

function actionButton(action, iconSymbol, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.action = action;
  button.append(icon(iconSymbol), document.createTextNode(label));
  return button;
}

export function renderCaptureLibrary({ captures, filterKind }) {
  const search = document.querySelector('#captureSearch').value.trim().toLowerCase();
  const filtered = captures.filter(item => {
    const typeMatches = filterKind === 'all' || item.kind === filterKind;
    const searchMatches = !search || `${item.filename} ${item.channel}`.toLowerCase().includes(search);
    return typeMatches && searchMatches;
  });

  document.querySelector('#captureTotal').textContent = String(captures.length);
  document.querySelector('#navCaptureCount').textContent = String(captures.length);
  const screenshotCount = captures.filter(item => item.kind === 'screenshot').length;
  document.querySelector('#captureSummary').textContent = captures.length
    ? `${screenshotCount} 張截圖，${captures.length - screenshotCount} 段錄影`
    : '尚未擷取任何內容';

  const grid = document.querySelector('#captureGrid');
  grid.replaceChildren();
  for (const item of filtered) {
    const card = document.createElement('article');
    card.className = 'capture-card';
    card.dataset.path = item.path;

    const visual = document.createElement('div');
    visual.className = `capture-visual${item.kind === 'screenshot' ? ' screenshot' : ''}`;
    visual.append(captureIcon(item.kind));
    const tag = document.createElement('span');
    tag.className = 'capture-type-tag';
    tag.textContent = item.kind === 'recording' ? '錄影' : '截圖';
    visual.append(tag);

    const body = document.createElement('div');
    body.className = 'capture-card-body';
    const title = document.createElement('div');
    title.className = 'capture-card-title';
    title.textContent = item.filename;
    title.title = item.path;
    const meta = document.createElement('div');
    meta.className = 'capture-card-meta';
    const channel = document.createElement('span');
    channel.textContent = item.channel || '頻道未知';
    const details = document.createElement('span');
    details.textContent = `${dateLabel(item.createdAt)} / ${humanSize(item.size)}`;
    meta.append(channel, details);

    const actions = document.createElement('div');
    actions.className = 'capture-card-actions';
    actions.append(
      actionButton('open', item.kind === 'recording' ? 'icon-play' : 'icon-photo', item.kind === 'recording' ? '播放錄影' : '開啟圖片'),
      actionButton('reveal', 'icon-open', '顯示位置')
    );
    body.append(title, meta, actions);
    card.append(visual, body);
    grid.append(card);
  }

  const empty = document.querySelector('#libraryEmpty');
  empty.hidden = filtered.length > 0;
  grid.hidden = filtered.length === 0;
  if (captures.length === 0) {
    empty.querySelector('h2').textContent = '檔案庫還是空的';
    empty.querySelector('p').textContent = '回到即時收看，播放任一頻道後就能截圖或錄影。檔案會直接存入你設定的本機資料夾。';
    empty.querySelector('.solid-action').hidden = false;
  } else if (!filtered.length) {
    empty.querySelector('h2').textContent = '沒有符合的檔案';
    empty.querySelector('p').textContent = '試試其他關鍵字，或清除目前的檔案類型篩選。';
    empty.querySelector('.solid-action').hidden = true;
  }
}

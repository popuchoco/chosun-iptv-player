export function createChannelSelector(catalog, selectedId) {
  const fragment = document.createDocumentFragment();
  for (const channel of catalog) {
    const button = document.createElement('button');
    const selected = channel.id === selectedId;
    button.type = 'button';
    button.className = `channel-tab${selected ? ' selected' : ''}`;
    button.dataset.channel = channel.id;
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', channel.name);

    const monogram = document.createElement('span');
    monogram.className = `channel-monogram ${channel.theme}`;
    monogram.setAttribute('aria-hidden', 'true');
    monogram.textContent = channel.monogram;

    const copy = document.createElement('span');
    copy.className = 'channel-tab-copy';
    const name = document.createElement('strong');
    name.textContent = channel.name;
    const english = document.createElement('small');
    english.textContent = channel.english;
    copy.append(name, english);

    const check = document.createElement('span');
    check.className = 'channel-check';
    check.setAttribute('aria-hidden', 'true');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.classList.add('icon');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-check');
    icon.append(use);
    check.append(icon);
    button.append(monogram, copy, check);
    fragment.append(button);
  }
  return fragment;
}

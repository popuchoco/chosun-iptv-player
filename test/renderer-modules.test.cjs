const test = require('node:test');
const assert = require('node:assert/strict');

test('formatters cover duration-independent storage and invalid metadata cases', async () => {
  const { humanSize, dateLabel, compactFolder, filenameTime } = await import('../renderer/modules/formatters.mjs');
  assert.equal(humanSize(0), '0 B');
  assert.equal(humanSize(1024 * 1024), '1.0 MB');
  assert.equal(humanSize(1024 ** 3), '1.0 GB');
  assert.equal(dateLabel('not-a-date'), '時間未知');
  assert.equal(compactFolder('C:\\Users\\Demo\\Pictures\\North Signal\\Screenshots'), '…/North Signal/Screenshots');
  assert.match(filenameTime(new Date(2026, 11, 10, 12, 34, 56)), /^20261210-123456$/);
});

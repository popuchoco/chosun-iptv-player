const test = require('node:test');
const assert = require('node:assert/strict');
const { isTrustedSender } = require('../src/main/register-ipc-handlers.cjs');

test('trusts only the registered app origin protocol and host', () => {
  const sender = url => ({ senderFrame: { url }, sender: { getURL: () => url } });
  assert.equal(isTrustedSender(sender('northsignal://app/index.html'), 'northsignal://app'), true);
  assert.equal(isTrustedSender(sender('https://app/index.html'), 'northsignal://app'), false);
  assert.equal(isTrustedSender(sender('northsignal://elsewhere/index.html'), 'northsignal://app'), false);
  assert.equal(isTrustedSender(sender('not a url'), 'northsignal://app'), false);
});

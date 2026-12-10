const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createAppProtocolHandler, CONTENT_SECURITY_POLICY } = require('../src/main/app-protocol.cjs');

test('serves app assets with MIME, CSP and HEAD support while rejecting traversal', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'north-signal-protocol-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'index.html'), '<h1>app</h1>');
  await fs.writeFile(path.join(root, 'app.mjs'), 'export {};');
  await fs.mkdir(path.join(root, 'nested'));
  await fs.writeFile(path.join(root, 'nested', 'main.css'), 'body{}');
  const handler = createAppProtocolHandler({ assetRoot: root, streamProxy: { handle: async () => new Response('stream') } });

  const index = await handler(new Request('northsignal://app/'));
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /object-src 'none'/);
  assert.equal(await index.text(), '<h1>app</h1>');
  assert.equal(CONTENT_SECURITY_POLICY.includes("script-src 'self'"), true);
  assert.equal(CONTENT_SECURITY_POLICY.includes('https:'), false);
  const css = await handler(new Request('northsignal://app/nested/main.css', { method: 'HEAD' }));
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal(await css.text(), '');
  const module = await handler(new Request('northsignal://app/app.mjs'));
  assert.equal(module.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await handler(new Request('northsignal://other/index.html'))).status, 404);
  assert.equal((await handler(new Request('northsignal://app/%2e%2e%2fsecret'))).status, 403);
});

test('keeps the protocol response header as the sole CSP source', async () => {
  const index = await fs.readFile(path.resolve(__dirname, '../renderer/index.html'), 'utf8');
  assert.doesNotMatch(index, /http-equiv=["']Content-Security-Policy/i);
});

test('dispatches only the local stream route to the proxy handler', async () => {
  const handler = createAppProtocolHandler({ assetRoot: 'unused', streamProxy: { handle: async () => new Response('proxied') } });
  const response = await handler(new Request('northsignal://app/__stream/id/target'));
  assert.equal(await response.text(), 'proxied');
});

test('serves the canonical transparent signal-star logo from the same origin', async () => {
  const rendererRoot = path.resolve(__dirname, '../renderer');
  const handler = createAppProtocolHandler({ assetRoot: rendererRoot, streamProxy: { handle: async () => new Response('stream') } });
  const response = await handler(new Request('northsignal://app/assets/northsignal-logo.svg'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/svg+xml');
  const svg = await response.text();
  assert.match(svg, /viewBox="0 0 128 112"/);
  assert.match(svg, /fill="#c9362c"/);
  assert.match(svg, /stroke="#d9b75f"/);
});

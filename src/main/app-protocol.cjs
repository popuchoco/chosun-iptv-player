const fsp = require('node:fs/promises');
const path = require('node:path');

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'"
].join('; ');

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
});

function contentType(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function createAppProtocolHandler({ assetRoot, streamProxy, fsPromises = fsp }) {
  const root = path.resolve(assetRoot);

  return async function handleAppRequest(request) {
    let url;
    try { url = new URL(request.url); }
    catch { return new Response('Bad request', { status: 400 }); }

    if (url.host === 'app' && url.pathname.startsWith('/__stream/')) {
      return streamProxy.handle(request, url);
    }
    if (url.host !== 'app') return new Response('Not found', { status: 404 });
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });

    let requested;
    try { requested = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'; }
    catch { return new Response('Bad path', { status: 400 }); }

    const resolved = path.resolve(root, requested);
    const relative = path.relative(root, resolved);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const realRoot = await fsPromises.realpath(root);
      const realFile = await fsPromises.realpath(resolved);
      const realRelative = path.relative(realRoot, realFile);
      if (realRelative === '..' || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
        return new Response('Forbidden', { status: 403 });
      }
      const bytes = await fsPromises.readFile(realFile);
      const headers = {
        'content-type': contentType(realFile),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store'
      };
      if (path.basename(realFile).toLowerCase() === 'index.html') {
        headers['content-security-policy'] = CONTENT_SECURITY_POLICY;
      }
      return new Response(request.method === 'HEAD' ? null : bytes, { headers });
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return new Response('Not found', { status: 404 });
      return new Response('Unable to read app asset', { status: 500 });
    }
  };
}

module.exports = { CONTENT_SECURITY_POLICY, CONTENT_TYPES, contentType, createAppProtocolHandler };

const https = require('node:https');
const { randomUUID } = require('node:crypto');

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const SESSION_IDLE_MS = 6 * 60 * 60 * 1000;
const CLOSING_SESSION_MS = 2 * 60 * 1000;
const MAX_STREAM_SESSIONS = 64;
const MAX_REDIRECTS = 5;

function normalizeUrl(value) {
  let url;
  try { url = new URL(String(value)); }
  catch { throw new Error('串流網址格式無效。'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw new Error('串流來源只允許 HTTPS 網址。');
  }
  url.hash = '';
  return url;
}

function rootForSource(source) {
  const url = normalizeUrl(source);
  return `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1)}`;
}

function isAllowedUrl(value, roots) {
  try {
    const url = normalizeUrl(value);
    return roots.some(root => url.href.startsWith(root));
  } catch {
    return false;
  }
}

function encodeTarget(url) {
  return Buffer.from(url, 'utf8').toString('base64url');
}

function decodeTarget(encoded) {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('串流資源網址無效。');
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.toString('base64url') !== encoded) throw new Error('串流資源網址編碼無效。');
  return bytes.toString('utf8');
}

function createProxyUrl(appOrigin, sessionId, upstreamUrl) {
  return `${appOrigin}/__stream/${sessionId}/${encodeTarget(upstreamUrl)}`;
}

function rewriteHlsManifest(manifest, upstreamUrl, sessionId, appOrigin, roots) {
  const rewrite = reference => {
    const target = new URL(reference, upstreamUrl).href;
    if (!isAllowedUrl(target, roots)) throw new Error(`HLS 清單包含未允許的外部資源：${new URL(target).host}`);
    return createProxyUrl(appOrigin, sessionId, target);
  };

  return manifest.split(/\r?\n/).map(line => {
    if (!line.trim()) return line;
    if (line.startsWith('#')) {
      return line.replace(/URI=(['"])(.*?)\1/g, (_match, quote, uri) => `URI=${quote}${rewrite(uri)}${quote}`);
    }
    return rewrite(line.trim());
  }).join('\n');
}

function requestUpstream(value, request, roots, redirects = 0, version = 'development') {
  const url = normalizeUrl(value);
  if (!isAllowedUrl(url.href, roots)) return Promise.reject(new Error('串流資源超出允許的來源路徑。'));
  const headers = {
    'user-agent': `NorthSignal/${version}`,
    accept: request.headers.get('accept') || '*/*',
    'accept-encoding': 'identity'
  };
  for (const name of ['range', 'if-range', 'if-none-match', 'if-modified-since']) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }

  return new Promise((resolve, reject) => {
    const upstream = https.request(url, { method: request.method, headers, timeout: 30000 }, response => {
      request.signal?.removeEventListener('abort', abort);
      const status = response.statusCode || 502;
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.resume();
        if (redirects >= MAX_REDIRECTS) return reject(new Error('串流來源重新導向次數過多。'));
        let next;
        try { next = new URL(location, url).href; }
        catch { return reject(new Error('串流來源重新導向網址無效。')); }
        if (!isAllowedUrl(next, roots)) return reject(new Error('串流來源重新導向至未允許的主機或路徑。'));
        requestUpstream(next, request, roots, redirects + 1, version).then(resolve, reject);
        return;
      }
      const abortResponse = () => response.destroy(new Error('串流請求已取消。'));
      request.signal?.addEventListener('abort', abortResponse, { once: true });
      response.once('close', () => request.signal?.removeEventListener('abort', abortResponse));
      resolve({ response, request: upstream, url: url.href, status });
    });
    upstream.setTimeout(30000, () => upstream.destroy(new Error('串流來源逾時。')));
    const abort = () => upstream.destroy(new Error('串流請求已取消。'));
    upstream.once('error', error => {
      request.signal?.removeEventListener('abort', abort);
      reject(error);
    });
    if (request.signal?.aborted) abort();
    else request.signal?.addEventListener('abort', abort, { once: true });
    upstream.end();
  });
}

function selectedResponseHeaders(upstreamHeaders, { cors = true } = {}) {
  const headers = new Headers();
  for (const name of [
    'content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control'
  ]) {
    const value = upstreamHeaders[name];
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  headers.set('x-content-type-options', 'nosniff');
  if (cors) {
    headers.set('access-control-allow-origin', '*');
    headers.set('access-control-allow-methods', 'GET, HEAD, OPTIONS');
    headers.set('access-control-allow-headers', 'Range, If-Range, If-None-Match, If-Modified-Since');
    headers.set('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges, ETag');
  }
  return headers;
}

function nodeResponseBody(response) {
  let controllerRef = null;
  let settled = false;

  const detachData = () => response.off('data', onData);
  const settle = (error = null) => {
    if (settled) return;
    settled = true;
    detachData();
    try {
      if (error) controllerRef.error(error);
      else controllerRef.close();
    } catch { /* The consumer may have canceled between an event and this callback. */ }
  };
  const onData = chunk => {
    if (settled) return;
    try {
      controllerRef.enqueue(new Uint8Array(chunk));
      if (controllerRef.desiredSize !== null && controllerRef.desiredSize <= 0) response.pause();
    } catch (error) {
      settle(error);
      response.destroy();
    }
  };
  const onEnd = () => settle();
  const onError = error => settle(error);
  const onAborted = () => settle(new Error('串流連線中斷。'));
  const onClose = () => {
    if (response.complete === false && !settled) onAborted();
    response.off('aborted', onAborted);
    response.off('close', onClose);
    response.off('end', onEnd);
  };

  return new ReadableStream({
    start(controller) {
      controllerRef = controller;
      response.on('data', onData);
      response.once('end', onEnd);
      response.on('error', onError);
      response.once('aborted', onAborted);
      response.once('close', onClose);
    },
    pull() { if (!settled) response.resume(); },
    cancel() {
      if (settled) return;
      settled = true;
      detachData();
      response.destroy();
    }
  });
}

async function readSmallBody(response, limit = MAX_PLAYLIST_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > limit) throw new Error('HLS 播放清單超過允許大小。');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function createStreamProxy({ appOrigin, allowedSources, version = 'development' }) {
  const sourceSet = new Set(allowedSources.map(source => normalizeUrl(source).href));
  const sourceRoots = new Map([...sourceSet].map(source => [source, rootForSource(source)]));
  const userAgentVersion = String(version).replace(/[^\w.+-]/g, '').slice(0, 40) || 'development';
  const sessions = new Map();

  function pruneSessions() {
    const now = Date.now();
    for (const [id, session] of sessions) if (session.expiresAt <= now) sessions.delete(id);
  }

  function evictSessionAtCapacity() {
    let earliestId = null;
    let earliestExpiry = Infinity;
    let earliestClosedId = null;
    let earliestClosedExpiry = Infinity;
    for (const [id, session] of sessions) {
      if (session.expiresAt < earliestExpiry) {
        earliestId = id;
        earliestExpiry = session.expiresAt;
      }
      if (session.closed && session.expiresAt < earliestClosedExpiry) {
        earliestClosedId = id;
        earliestClosedExpiry = session.expiresAt;
      }
    }
    const id = earliestClosedId || earliestId;
    if (id !== null) sessions.delete(id);
  }

  function open(source) {
    pruneSessions();
    const url = normalizeUrl(source).href;
    if (!sourceSet.has(url)) throw new Error('此串流來源未列入播放器允許清單。');
    while (sessions.size >= MAX_STREAM_SESSIONS) {
      const sizeBeforeEviction = sessions.size;
      evictSessionAtCapacity();
      if (sessions.size === sizeBeforeEviction) break;
    }
    const id = randomUUID();
    sessions.set(id, { root: sourceRoots.get(url), closed: false, expiresAt: Date.now() + SESSION_IDLE_MS });
    return { id, url: createProxyUrl(appOrigin, id, url) };
  }

  function close(id) {
    const session = sessions.get(String(id));
    if (!session) return false;
    session.closed = true;
    session.expiresAt = Date.now() + CLOSING_SESSION_MS;
    return true;
  }

  async function handle(request, requestUrl) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: selectedResponseHeaders({}, { cors: true })
      });
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const match = requestUrl.pathname.match(/^\/__stream\/([0-9a-f-]{36})\/([A-Za-z0-9_-]+)$/i);
    if (!match) return new Response('Not found', { status: 404 });
    const [, sessionId, encoded] = match;
    const session = sessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      sessions.delete(sessionId);
      return new Response('Stream session expired', { status: 410 });
    }

    let upstreamUrl;
    try { upstreamUrl = normalizeUrl(decodeTarget(encoded)).href; }
    catch { return new Response('Invalid stream resource', { status: 400 }); }
    const roots = [session.root];
    if (!isAllowedUrl(upstreamUrl, roots)) return new Response('Forbidden stream resource', { status: 403 });
    if (!session.closed) session.expiresAt = Date.now() + SESSION_IDLE_MS;

    try {
      const result = await requestUpstream(upstreamUrl, request, roots, 0, userAgentVersion);
      const contentType = String(result.response.headers['content-type'] || '').toLowerCase();
      const isManifest = /mpegurl|vnd\.apple\.mpegurl/.test(contentType) || /\.m3u8$/i.test(new URL(result.url).pathname);
      if (isManifest && result.status >= 200 && result.status < 300 && request.method === 'GET') {
        const original = await readSmallBody(result.response);
        const manifest = rewriteHlsManifest(original.toString('utf8'), result.url, sessionId, appOrigin, roots);
        const body = Buffer.from(manifest, 'utf8');
        const headers = selectedResponseHeaders(result.response.headers);
        headers.set('content-type', 'application/vnd.apple.mpegurl; charset=utf-8');
        headers.set('content-length', String(body.length));
        return new Response(body, { status: result.status, headers });
      }

      const headers = selectedResponseHeaders(result.response.headers);
      const hasBody = request.method !== 'HEAD' && result.status !== 204 && result.status !== 304;
      return new Response(hasBody ? nodeResponseBody(result.response) : null, {
        status: result.status,
        statusText: result.response.statusMessage,
        headers
      });
    } catch (error) {
      return new Response(`Stream proxy error: ${String(error?.message || error).slice(0, 240)}`, {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
      });
    }
  }

  return Object.freeze({ open, close, handle, rewriteHlsManifest });
}

module.exports = { createStreamProxy, isAllowedUrl, rewriteHlsManifest, nodeResponseBody, MAX_STREAM_SESSIONS };

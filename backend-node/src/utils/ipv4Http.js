const http = require('http');
const https = require('https');

function formatNetError(err) {
  const code = err && (err.code || (err.cause && err.cause.code));
  const msg = (err && err.message) || 'Network request failed';
  if (code && !String(msg).includes(code)) return `${msg} (${code})`;
  return msg;
}

/**
 * Send requests with Node http(s), family: 4 pins the connection to IPv4.
 * On Windows the global fetch (undici) prefers IPv6; when Cloudflare's AAAA record hangs it throws fetch failed after about 10s and does not retry over IPv4 for that request.
 * @returns {Promise<{ status: number, ok: boolean, text: () => string, buffer: () => Buffer }>}
 */
function ipv4Request(url, options = {}) {
  const method = options.method || 'GET';
  const headers = { ...(options.headers || {}) };
  const timeoutMs = options.timeoutMs == null ? 120000 : options.timeoutMs;
  let payload = null;
  if (options.body != null) {
    payload = Buffer.isBuffer(options.body) ? options.body : Buffer.from(String(options.body));
    if (headers['Content-Length'] == null && headers['content-length'] == null) {
      headers['Content-Length'] = payload.length;
    }
  }
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      reject(e);
      return;
    }
    const mod = parsed.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers,
      family: 4,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        const raw = Buffer.concat(chunks);
        const status = res.statusCode || 0;
        resolve({
          status,
          ok: status >= 200 && status < 300,
          text: () => raw.toString('utf8'),
          buffer: () => raw,
        });
      });
      res.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    const timer = setTimeout(() => {
      req.destroy();
      const err = new Error(`IPv4 connection timed out after ${timeoutMs}ms`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

module.exports = { ipv4Request, formatNetError };

/**
 * Kling official OpenAPI JWT (matches the docs' commonInfo and the official example)
 * @see https://klingai.com/document-api/apiReference/commonInfo
 * @see https://app.klingai.com/cn/dev/document-api/apiReference/commonInfo
 *
 * Header: alg=HS256, typ=JWT
 * Payload: iss=AccessKey, exp, nbf (nbf defaults to now-300s to tolerate a local clock ahead of the server and avoid 1003; override with KLING_JWT_NBF_SKEW_SECONDS)
 */
const jwt = require('jsonwebtoken');

/** When the client clock is ahead of the server, a too-"new" nbf triggers 1003 Authorization is not active; relaxed to 5 minutes by default */
const DEFAULT_NBF_SKEW_SEC = (() => {
  const n = parseInt(process.env.KLING_JWT_NBF_SKEW_SECONDS || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : 300;
})();

/** Strip leading/trailing whitespace and common zero-width characters (so a copied key does not fail signature checks) */
function normalizeKlingCredential(s) {
  return String(s || '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

/**
 * @param {string} accessKey
 * @param {string} secretKey
 * @param {{ ttlSeconds?: number, secretEncoding?: 'utf8'|'base64' } | number} [opts] compatible with the legacy call signKlingOfficialJwt(ak, sk, 1800)
 */
function signKlingOfficialJwt(accessKey, secretKey, opts = {}) {
  const options =
    typeof opts === 'number' ? { ttlSeconds: opts } : opts && typeof opts === 'object' ? opts : {};
  const ttlSeconds = options.ttlSeconds ?? 1800;
  const secretEncoding = options.secretEncoding === 'base64' ? 'base64' : 'utf8';

  const ak = normalizeKlingCredential(accessKey);
  const sk = normalizeKlingCredential(secretKey);
  if (!ak || !sk) throw new Error('AccessKey and SecretKey must not be empty');

  let signingSecret = sk;
  if (secretEncoding === 'base64') {
    const buf = Buffer.from(sk, 'base64');
    if (!buf.length) throw new Error('SecretKey is empty after Base64 decoding; please check the selected option or the pasted content');
    signingSecret = buf;
  }

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: ak,
    exp: now + ttlSeconds,
    nbf: now - DEFAULT_NBF_SKEW_SEC,
  };

  return jwt.sign(payload, signingSecret, {
    algorithm: 'HS256',
    header: { alg: 'HS256', typ: 'JWT' },
    noTimestamp: true,
  });
}

/** Debug: decode the payload without verifying the signature (never log the full token) */
function unsafeDecodeKlingJwtPayload(token) {
  try {
    return jwt.decode(token, { complete: false });
  } catch (_) {
    return null;
  }
}

/** Lengths of the three JWT base64url segments, for checking truncation */
function jwtPartLengths(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return { invalid: true, part_count: parts.length };
  return { header: parts[0].length, payload: parts[1].length, signature: parts[2].length };
}

module.exports = {
  signKlingOfficialJwt,
  normalizeKlingCredential,
  unsafeDecodeKlingJwtPayload,
  jwtPartLengths,
};

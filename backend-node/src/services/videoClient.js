// ? Go pkg/video + VideoGenerationService ????????? API??????(????)
const fs = require('fs');
const path = require('path');
const { ipv4Request, formatNetError } = require('../utils/ipv4Http');
const aiConfigService = require('./aiConfigService');
const { flattenModelIds, pickModelId, ARK_RETIRED_VIDEO_MODELS } = require('./modelId');
let sharp; try { sharp = require('sharp'); } catch (_) { sharp = null; }
const { uploadLocalImageToProxy, uploadToImageProxy } = require('./uploadService');
const imageClient = require('./imageClient');
const {
  clampToGeminiImageAspectRatio,
  clampToViduAspectRatio,
  pickViduResolutionParam,
  isGeminiOfficialHost,
} = require('./mediaAspectRatioSpec');
const {
  signKlingOfficialJwt,
  normalizeKlingCredential,
  unsafeDecodeKlingJwtPayload,
  jwtPartLengths,
} = require('./klingJwt');

/**
 * ?? provider ??????????api_protocol ??????????
 */
function inferVideoProtocol(provider) {
  const p = String(provider || '').toLowerCase();
  if (p === 'dashscope') return 'dashscope';
  if (p === 'gemini' || p === 'google') return 'gemini';
  if (p === 'volces' || p === 'volcengine' || p === 'volc') return 'volcengine';
  if (p === 'vidu') return 'vidu';
  if (p === 'ffir') return 'kling_omni';
  if (p === 'kling' || p === 'klingai') return 'kling';
  if (p === 'jimeng_ai_api') return 'jimeng_ai_api';
  if (p === 'cheap_seedance2') return 'sora';
  if (p === 'xai' || p === 'grok') return 'xai';
  if (p === 'agnes') return 'agnes';
  if (p === 'minimax_h3') return 'minimax_h3';
  return 'openai';
}

function isCheapSeedance2Provider(provider) {
  return String(provider || '').trim().toLowerCase() === 'cheap_seedance2';
}

function isWorkbenchOhmybbHost(baseUrl) {
  return String(baseUrl || '').toLowerCase().includes('workbench.ohmybb.xyz');
}

/** The finished video URL needs an API Key to download (budget Seedance2 / ohmybb content addresses) */
function needsAuthenticatedVideoDownload(config, provider, videoUrl) {
  if (isCheapSeedance2Provider(config?.provider || provider)) return true;
  if (isWorkbenchOhmybbHost(config?.base_url)) return true;
  const url = String(videoUrl || '');
  if (/workbench\.ohmybb\.xyz/i.test(url)) return true;
  if (/\/v1\/videos\/[^/]+\/content(?:\?|$)/i.test(url)) return true;
  return false;
}

/** Model IDs retired from the console → currently available replacement models */
const CHEAP_SEEDANCE2_RETIRED_MODELS = {
  'wb-seedance-2.5': 'wb-seedance-2-fast',
  'wb-seedance-2.5-30s': 'wb-seedance-2-fast',
  'minimax-h3-1080p-15s': 'mb-minimax-h3-f-fast-480p',
};

function remapRetiredCheapSeedance2Model(model) {
  const raw = String(model || '').trim();
  if (!raw) return raw;
  return CHEAP_SEEDANCE2_RETIRED_MODELS[raw.toLowerCase()] || raw;
}

/** AI config settings.supports_universal_omni or budget Seedance2 */
function configSupportsUniversalOmni(config) {
  if (isCheapSeedance2Provider(config?.provider)) return true;
  let s = {};
  try {
    if (typeof config?.settings === 'string') s = JSON.parse(config.settings || '{}') || {};
    else if (config?.settings && typeof config.settings === 'object') s = config.settings;
  } catch (_) {
    s = {};
  }
  return s.supports_universal_omni === true || s.supports_universal_omni === 1 || s.supports_universal_omni === 'true';
}

/**
 * ohmybb current model duration tiers (consistent with /docs/api section 6).
 * wb-seedance-2-fast: 4–10, default 10;
 * mb-minimax-h3-f-fast-480p / doubao-seedance-2-0-mini-480p: 4–15, default 5;
 * seedance2.5-full-480p: 4–30, default 4; mb-seedance2.5-480p: 4–30, default 5.
 */
function cheapSeedance2DurationSpec(model) {
  const m = String(remapRetiredCheapSeedance2Model(model) || '').toLowerCase();
  if (m === 'wb-seedance-2-15s') return { min: 15, max: 15, fallback: 15 };
  if (m === 'wb-seedance-2-fast') return { min: 4, max: 10, fallback: 10 };
  if (/seedance2\.5/.test(m)) {
    return { min: 4, max: 30, fallback: m === 'seedance2.5-full-480p' ? 4 : 5 };
  }
  return { min: 4, max: 15, fallback: 5 };
}

/**
 * @returns {string} seconds string
 */
function normalizeCheapSeedance2Duration(duration, model) {
  const spec = cheapSeedance2DurationSpec(model);
  const raw = duration == null || duration === '' ? NaN : Number(duration);
  if (!Number.isFinite(raw) || raw <= 0) return String(spec.fallback);
  const n = Math.round(raw);
  if (n < spec.min) return String(spec.min);
  if (n > spec.max) return String(spec.max);
  return String(n);
}

/** ohmybb reference image limit. Seedance 2.5 480p allows at most 30 images; other current presets at most 9. */
function cheapSeedance2MaxImages(model) {
  const m = String(remapRetiredCheapSeedance2Model(model) || '').toLowerCase();
  if (/seedance2\.5/.test(m)) return 30;
  return 9;
}

const CHEAP_SEEDANCE2_720_SIZES = {
  '16:9': '1280x720',
  '9:16': '720x1280',
  '1:1': '1024x1024',
  '4:3': '960x720',
  '3:4': '720x960',
  '21:9': '1680x720',
};
const CHEAP_SEEDANCE2_480_SIZES = {
  '16:9': '854x480',
  '9:16': '480x854',
  '1:1': '480x480',
  '4:3': '640x480',
  '3:4': '480x640',
  '21:9': '1120x480',
};

/**
 * ohmybb size. 480p models use the 480 tier; mb-minimax-h3-f-fast-480p only supports 16:9 / 9:16.
 */
function normalizeCheapSeedance2Size(aspectRatio, model) {
  const ratio = String(aspectRatio || '').trim();
  const m = String(remapRetiredCheapSeedance2Model(model) || '').toLowerCase();
  if (/^mb-minimax[-_]?h3/.test(m)) {
    return ratio === '9:16' ? '480x854' : '854x480';
  }
  const use480 = /480p/.test(m);
  const yk = m === 'yk-seedance-mini' || m === 'yk-seedance2.0-fast' || m === 'yk-seedance2.0';
  if (!use480 && yk && ratio === '1:1') return '720x720';
  const sizeMap = use480 ? CHEAP_SEEDANCE2_480_SIZES : CHEAP_SEEDANCE2_720_SIZES;
  return sizeMap[ratio] || (use480 ? '854x480' : '1280x720');
}

/** When the completed state has no direct link, assemble a Sora-compatible content download address */
function buildCheapSeedance2ContentUrl(config, taskId) {
  const id = String(taskId || '').trim();
  if (!id) return null;
  const base = String(config?.base_url || '').replace(/\/$/, '');
  if (!base) return null;
  return `${base}/v1/videos/${encodeURIComponent(id)}/content`;
}

/**
 * Official model ID: MiniMax-H3 (Video Generation V2).
 * Console aliases (mb-minimax-h3-*, minimax-h3-480p, etc.) are not official endpoints and must not be rewritten to MiniMax-H3.
 */
function isMinimaxH3Model(name) {
  const m = String(name || '').trim().toLowerCase();
  return m === 'minimax-h3' || m === 'minimax_h3';
}

/**
 * Explicit api_protocol takes priority; infer when unconfigured.
 * Official Grok / xAI uses prompt + aspect_ratio + GET /v1/videos/{request_id}, unlike the ratio + content used by relays.
 * MiniMax-H3 uses V2 (/v2/video_generation), unlike the old Hailuo V1.
 */
function resolveVideoProtocol(config, modelHint) {
  const provider = (config.provider || '').toLowerCase();
  const explicit = String(config.api_protocol || '').trim();
  let protocol = explicit.toLowerCase() || inferVideoProtocol(provider);
  const baseLower = String(config.base_url || '').toLowerCase();
  const modelCand =
    modelHint ||
    config.default_model ||
    (Array.isArray(config.model) ? config.model[0] : config.model) ||
    '';
  const modelLower = String(modelCand || '').toLowerCase();
  if (!explicit && protocol === 'openai') {
    if (/api\.x\.ai(\/|$)/.test(baseLower)) protocol = 'xai';
    else if (/grok-imagine|grok.*video/.test(modelLower)) protocol = 'xai';
    else if (provider === 'agnes' || /agnes-video|apihub\.agnes-ai\.com/i.test(baseLower)) protocol = 'agnes';
  }
  // Budget Seedance2 / ohmybb: always use the Sora-compatible path. The minimax in the model name is not the official MiniMax-H3,
  // mistakenly choosing minimax_h3 sends the console key to the official endpoint and returns 401 (error code 1004).
  if (isCheapSeedance2Provider(provider) || isWorkbenchOhmybbHost(config?.base_url)) {
    const ex = explicit.toLowerCase();
    if (!ex || ex === 'openai' || ex === 'minimax_h3' || protocol === 'minimax_h3') return 'sora';
    return protocol;
  }
  if ((!explicit || protocol === 'openai') && (provider === 'minimax_h3' || isMinimaxH3Model(modelCand))) {
    protocol = 'minimax_h3';
  }
  return protocol;
}

/** Kling Omni / multi-image video generation (relays like Feier ffir.cn): config can be temporarily overridden with env vars */
function applyKlingOmniEnvOverrides(config) {
  const c = { ...config };
  if (process.env.KLING_FFIR_BASE_URL) {
    c.base_url = String(process.env.KLING_FFIR_BASE_URL).replace(/\/$/, '');
  }
  if (process.env.KLING_FFIR_API_KEY) {
    c.api_key = process.env.KLING_FFIR_API_KEY;
  }
  if (process.env.KLING_FFIR_CREATE_PATH) {
    c.endpoint = process.env.KLING_FFIR_CREATE_PATH.startsWith('/')
      ? process.env.KLING_FFIR_CREATE_PATH
      : '/' + process.env.KLING_FFIR_CREATE_PATH;
  }
  if (process.env.KLING_FFIR_QUERY_PATH) {
    c.query_endpoint = process.env.KLING_FFIR_QUERY_PATH;
  }
  if (process.env.KLING_OFFICIAL_ACCESS_KEY) {
    c._kling_official_access_key = process.env.KLING_OFFICIAL_ACCESS_KEY;
  }
  if (process.env.KLING_OFFICIAL_SECRET_KEY) {
    c._kling_official_secret_key = process.env.KLING_OFFICIAL_SECRET_KEY;
  }
  if (process.env.KLING_OFFICIAL_BASE_URL) {
    c.base_url = String(process.env.KLING_OFFICIAL_BASE_URL).replace(/\/$/, '');
  }
  return c;
}

function parseConfigSettingsJson(config) {
  if (!config) return {};
  const raw = config.settings;
  if (raw == null || raw === '') return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
}

/** Whether SecretKey is Base64-decoded before taking part in HS256 (some consoles provide the Secret as a Base64 string) */
function resolveKlingSecretKeyBase64Flag(cfg) {
  const s = parseConfigSettingsJson(cfg);
  if (s.kling_secret_key_base64 === true || s.kling_secret_key_base64 === 1) return true;
  if (String(s.kling_secret_key_base64 || '').toLowerCase() === 'true') return true;
  const env = String(process.env.KLING_SECRET_KEY_BASE64 || '').toLowerCase();
  if (env === '1' || env === 'true' || env === 'yes') return true;
  return false;
}

/**
 * Official AccessKey+SecretKey → JWT; otherwise api_key is treated as a Bearer Token (relay)
 */
function resolveKlingOmniBearerToken(cfg, log) {
  const s = parseConfigSettingsJson(cfg);
  const ak = normalizeKlingCredential(
    s.kling_access_key || s.access_key || cfg._kling_official_access_key || ''
  );
  const sk = normalizeKlingCredential(
    s.kling_secret_key || s.secret_key || cfg._kling_official_secret_key || ''
  );
  if (ak && sk) {
    try {
      const useB64 = resolveKlingSecretKeyBase64Flag(cfg);
      const token = signKlingOfficialJwt(ak, sk, {
        secretEncoding: useB64 ? 'base64' : 'utf8',
      });
      log.info('[KlingOmni] Auth: official AK/SK → JWT (HS256, payload: iss+exp+nbf)', {
        secret_key_hmac_input: useB64 ? 'base64_decoded_bytes' : 'utf8_string',
      });
      return token;
    } catch (e) {
      log.warn('[KlingOmni] JWT generation failed', { message: e.message });
      return null;
    }
  }
  let bearer = normalizeKlingCredential(cfg.api_key || '');
  if (/^bearer\s+/i.test(bearer)) bearer = bearer.replace(/^bearer\s+/i, '');
  if (bearer) log.info('[KlingOmni] Auth: Bearer Token (api_key, pre-signed JWT or relay key)');
  return bearer || null;
}

/** To help debug 401s: never print the Secret or the full JWT */
function logKlingOmniAuthDebug(cfg, bearerToken, log) {
  if (!bearerToken || !log?.info) return;
  const s = parseConfigSettingsJson(cfg);
  const ak = normalizeKlingCredential(
    s.kling_access_key || s.access_key || cfg._kling_official_access_key || ''
  );
  const sk = normalizeKlingCredential(
    s.kling_secret_key || s.secret_key || cfg._kling_official_secret_key || ''
  );
  const now = Math.floor(Date.now() / 1000);
  if (ak && sk) {
    const payload = unsafeDecodeKlingJwtPayload(bearerToken);
    const lens = jwtPartLengths(bearerToken);
    log.info('[KlingOmni] Auth debug (no key / no complete token)', {
      mode: 'official_jwt',
      secret_key_hmac_input: resolveKlingSecretKeyBase64Flag(cfg) ? 'base64_decoded_bytes' : 'utf8_string',
      access_key_len: ak.length,
      access_key_hint: ak.length <= 8 ? '****' : `${ak.slice(0, 4)}...${ak.slice(-4)}`,
      secret_key_len: sk.length,
      jwt_parts_b64url_len: lens,
      jwt_payload_decoded: payload
        ? { iss: payload.iss, exp: payload.exp, nbf: payload.nbf, iat: payload.iat }
        : null,
      server_time_unix: now,
      nbf_ok: payload && typeof payload.nbf === 'number' ? now >= payload.nbf : null,
      exp_ok: payload && typeof payload.exp === 'number' ? now < payload.exp : null,
    });
    return;
  }
  log.info('[KlingOmni] Auth debug (no key / no complete token)', {
    mode: 'bearer_api_key',
    token_len: bearerToken.length,
    looks_like_jwt: /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearerToken),
  });
}

/** When base_url is empty: official credentials → api-beijing.klingai.com; otherwise the ffir relay default */
function resolveKlingOmniBaseUrl(cfg) {
  const b = (cfg.base_url || '').toString().replace(/\/$/, '').trim();
  if (b) return b;
  const s = parseConfigSettingsJson(cfg);
  const hasOfficial =
    ((s.kling_access_key || s.access_key) && (s.kling_secret_key || s.secret_key)) ||
    (cfg._kling_official_access_key && cfg._kling_official_secret_key);
  return hasOfficial ? 'https://api-beijing.klingai.com' : 'https://ffir.cn';
}

const KLING_OMNI_PROXY_CREATE = '/kling/v1/videos/omni-video';
const KLING_OMNI_PROXY_QUERY = '/kling/v1/images/omni-image/{taskId}';
const KLING_OMNI_OFFICIAL_CREATE = '/v1/videos/omni-video';
const KLING_OMNI_OFFICIAL_QUERY = '/v1/videos/omni-video/{taskId}';

/** aspect_ratio values supported by the Omni-Video docs; must also be passed when there are reference images, otherwise the API tends to default to 16:9 */
const KLING_OMNI_ASPECT_RATIOS = new Set(['9:16', '16:9', '1:1', '4:3', '3:4', '3:2', '2:3']);

/**
 * Normalize aspect-ratio strings from the frontend/metadata to hit Kling's enum (full-width colons, aliases, etc.)
 * @returns {string|null} a Kling-supported ratio, or null when unrecognized
 */
function normalizeAspectRatioForApi(raw) {
  if (raw == null) return null;
  let s = String(raw)
    .trim()
    .replace(/\uFF1A/g, ':')
    .replace(/[×xX＊*]/g, ':')
    .replace(/\s+/g, '');
  if (!s) return null;
  const lower = s.toLowerCase();
  const aliases = {
    portrait: '9:16',
    landscape: '16:9',
    square: '1:1',
    vertical: '9:16',
    horizontal: '16:9',
  };
  if (aliases[lower]) s = aliases[lower];
  return KLING_OMNI_ASPECT_RATIOS.has(s) ? s : null;
}

function resolveKlingOmniAspectRatio(aspect_ratio, log, video_gen_id) {
  const normalized = normalizeAspectRatioForApi(aspect_ratio);
  if (normalized) return normalized;
  const raw = aspect_ratio != null ? String(aspect_ratio).trim() : '';
  if (raw) {
    log.warn('[KlingOmni] aspect_ratio is not in the Kling supported list, falling back to 16:9', {
      raw: aspect_ratio,
      video_gen_id,
      supported: [...KLING_OMNI_ASPECT_RATIOS].join(', '),
    });
  }
  return '16:9';
}

/** Kling official OpenAPI domain (different from relay paths like ffir's /kling/v1/...) */
function isKlingOfficialOmniHost(baseUrl) {
  const raw = (baseUrl || '').toString().trim();
  if (!raw) return false;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    const h = u.hostname.toLowerCase();
    return (
      h === 'api.klingai.com' ||
      h === 'api-beijing.klingai.com' ||
      h === 'api-singapore.klingai.com'
    );
  } catch (_) {
    return /api(-beijing|-singapore)?\.klingai\.com/i.test(raw);
  }
}

function resolveKlingOmniCreatePath(cfg, base) {
  const official = isKlingOfficialOmniHost(base);
  const ep = (cfg.endpoint || '').toString().trim();
  if (ep) {
    const norm = ep.startsWith('/') ? ep : '/' + ep;
    if (official && norm === KLING_OMNI_PROXY_CREATE) return KLING_OMNI_OFFICIAL_CREATE;
    return norm;
  }
  return official ? KLING_OMNI_OFFICIAL_CREATE : KLING_OMNI_PROXY_CREATE;
}

function resolveKlingOmniQueryPathTemplate(cfg, base) {
  const official = isKlingOfficialOmniHost(base);
  const q = (cfg.query_endpoint || '').toString().trim();
  if (q) {
    if (official && q === KLING_OMNI_PROXY_QUERY) return KLING_OMNI_OFFICIAL_QUERY;
    return q;
  }
  return official ? KLING_OMNI_OFFICIAL_QUERY : KLING_OMNI_PROXY_QUERY;
}

function omniDurationString(modelName, durationNum) {
  const m = (modelName || '').toLowerCase();
  const d = Number(durationNum);
  const safe = Number.isFinite(d) && d > 0 ? d : 5;
  if (m.includes('v3-omni') || m.includes('kling-v3')) {
    const allowed = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    let best = 5;
    let bestDiff = 999;
    for (const a of allowed) {
      const diff = Math.abs(a - safe);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = a;
      }
    }
    return String(best);
  }
  return safe <= 7 ? '5' : '10';
}

/**
 * Local/intranet images → base64 (fallback when image-host upload fails, same as Kling I2V)
 */
async function resolveImageInputForOmniLocalBase64(rawUrl, files_base_url, storage_local_path, log, video_gen_id) {
  const raw = (rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;
  if (/localhost|127\.0\.0\.1/i.test(raw) && storage_local_path) {
    const baseUrl = (files_base_url || '').replace(/\/$/, '');
    const afterStatic = raw.split('/static/')[1] || (baseUrl ? raw.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
    const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
    if (relPath) {
      const filePath = path.join(storage_local_path, relPath);
      try {
        const buf = await fs.promises.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext] || 'image/jpeg';
        log.info('[KlingOmni] Image-host failure fallback → base64', { file: filePath, video_gen_id });
        return 'data:' + mime + ';base64,' + buf.toString('base64');
      } catch (e) {
        if (e && e.code !== 'ENOENT') {
          log.warn('[KlingOmni] Failed to read the local image', { error: e.message, video_gen_id });
        }
      }
    }
  }
  return raw;
}

/**
 * Omni reference images: if already a public http(s) URL, pass directly; otherwise prefer the uploadService image host (relays can fetch it), and fall back to base64 on failure
 */
async function resolveImageInputForOmniAsync(rawUrl, files_base_url, storage_local_path, log, video_gen_id, index) {
  const raw = (rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;

  const isPublicHttp = /^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw);
  if (isPublicHttp) return raw;

  if (storage_local_path) {
    const tag = `kling_omni_vg${video_gen_id}_${index}`;
    const proxyUrl = await uploadLocalImageToProxy(storage_local_path, raw, log, tag);
    if (proxyUrl) {
      log.info('[KlingOmni] Uploaded to the image host', { video_gen_id, index, url_head: proxyUrl.slice(0, 64) });
      return proxyUrl;
    }
    log.warn('[KlingOmni] Image-host upload returned no URL, trying base64', { video_gen_id, index });
  }

  return resolveImageInputForOmniLocalBase64(raw, files_base_url, storage_local_path, log, video_gen_id);
}

/** config.yaml: only when image_proxy.use_for_video=true does video omni mode use the relay image host (default false, to avoid private gateways being unable to fetch the image host) */
function useImageProxyForVideo() {
  try {
    const { loadConfig } = require('../config');
    return !!(loadConfig()?.image_proxy?.use_for_video);
  } catch (_) {
    return false;
  }
}

/**
 * Volcano Ark Seedance omni/multi-image reference: public URLs are passed directly; local images default to base64; image host is optional (use_for_video)
 */
async function resolveVolcOmniImageAsync(rawUrl, files_base_url, storage_local_path, log, video_gen_id, index) {
  const raw = (rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;

  const isPublicHttp = /^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw);
  if (isPublicHttp) return raw;

  if (storage_local_path && !useImageProxyForVideo()) {
    const b64 = await resolveVolcClassicImage(raw, files_base_url, storage_local_path, log, video_gen_id, `ref_${index}`);
    if (b64 && String(b64).startsWith('data:')) {
      log.info('[VolcOmni] Local reference image → base64 (image_proxy.use_for_video is not enabled)', { video_gen_id, index });
      return b64;
    }
  }

  if (storage_local_path && useImageProxyForVideo()) {
    const tag = `volc_omni_vg${video_gen_id}_${index}`;
    const proxyUrl = await uploadLocalImageToProxy(storage_local_path, raw, log, tag);
    if (proxyUrl) {
      log.info('[VolcOmni] Uploaded to the image host', { video_gen_id, index, url_head: proxyUrl.slice(0, 64) });
      return proxyUrl;
    }
    log.warn('[VolcOmni] Image-host upload returned no URL, trying base64', { video_gen_id, index });
  }

  return resolveImageInputForOmniLocalBase64(raw, files_base_url, storage_local_path, log, video_gen_id);
}

/**
 * Agnes Video: only accepts public http(s) image URLs; local/localhost images must be uploaded to the image host first; base64 is forbidden.
 */
function isPublicHttpUrl(url) {
  return /^https?:\/\//i.test(url) && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(url);
}

function isPublicFilesBaseUrl(files_base_url) {
  const fb = (files_base_url || '').trim();
  if (!fb || !/^https?:\/\//i.test(fb)) return false;
  return !/localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\./i.test(fb);
}

function localRefKeyFromRaw(raw) {
  const s = (raw || '').trim();
  if (!s || s.startsWith('data:')) return null;
  if (s.includes('/static/')) {
    return (s.split('/static/')[1] || '').split(/[?#]/)[0].replace(/^\/+/, '') || null;
  }
  if (/^https?:\/\//i.test(s)) return null;
  return s.replace(/^\/+/, '') || null;
}

function publicUrlFromLocalRef(raw, files_base_url) {
  const rel = localRefKeyFromRaw(raw);
  if (!rel || !isPublicFilesBaseUrl(files_base_url)) return null;
  return `${String(files_base_url).replace(/\/$/, '')}/${rel}`;
}

async function resolveImageInputForAgnesAsync(db, rawUrl, files_base_url, storage_local_path, log, video_gen_id, index) {
  const raw = (rawUrl || '').trim();
  if (!raw) return null;

  if (isPublicHttpUrl(raw)) return raw;

  const publicFromBase = publicUrlFromLocalRef(raw, files_base_url);
  if (publicFromBase) {
    log.info('[Agnes] Using the public static URL (skipping the image host)', { video_gen_id, index, url_head: publicFromBase.slice(0, 64) });
    return publicFromBase;
  }

  const cacheKey = localRefKeyFromRaw(raw);
  if (db && cacheKey) {
    const cached = await imageClient.getProxyCacheValidated(db, cacheKey, log, `agnes_vg${video_gen_id}_${index}`);
    if (cached) {
      log.info('[Agnes] Using the image-host cached URL', { video_gen_id, index, cache_key: cacheKey });
      return cached;
    }
  }

  if (raw.startsWith('data:')) {
    const m = /^data:([^;]+);base64,([\s\S]+)$/i.exec(raw);
    if (m) {
      const mime = (m[1] || 'image/jpeg').trim();
      const b64 = String(m[2] || '').replace(/\s/g, '');
      try {
        const buf = Buffer.from(b64, 'base64');
        if (buf.length > 0) {
          const tag = `agnes_vg${video_gen_id}_${index}`;
          const proxyUrl = await uploadToImageProxy(buf, mime, log, tag);
          if (proxyUrl) {
            log.info('[Agnes] base64 reference image uploaded to the image host', { video_gen_id, index, url_head: proxyUrl.slice(0, 64) });
            if (db && cacheKey) imageClient.setProxyCache(db, cacheKey, proxyUrl);
            return proxyUrl;
          }
        }
      } catch (e) {
        log.warn('[Agnes] base64 decode or upload failed', { video_gen_id, index, error: e.message });
      }
    }
    return null;
  }

  if (storage_local_path) {
    const tag = `agnes_vg${video_gen_id}_${index}`;
    const proxyUrl = await uploadLocalImageToProxy(storage_local_path, raw, log, tag);
    if (proxyUrl) {
      log.info('[Agnes] Local reference image uploaded to the image host', { video_gen_id, index, url_head: proxyUrl.slice(0, 64) });
      if (db && cacheKey) imageClient.setProxyCache(db, cacheKey, proxyUrl);
      return proxyUrl;
    }
  }

  log.warn('[Agnes] Reference image cannot be converted to a public URL', { video_gen_id, index, raw_head: raw.slice(0, 80) });
  return null;
}

/**
 * Seedance 2.x family: official doubao/jimeng names + relay aliases (e.g. mingiz-sd2).
 * Used for duration normalization, voice reference injection, and whether content carries reference_audio.
 */
function isSeedance2FamilyModel(modelName) {
  const m = String(modelName || '').toLowerCase().trim();
  if (!m) return false;
  if (/seedance[-_]?2|seedance2/.test(m)) return true;
  if (/2[-_]0[-_]/.test(m)) return true;
  // Gateway aliases: mingiz-sd2, foo_sd2, sd2-bar
  if (/(^|[-_./])sd2($|[-_./])/.test(m)) return true;
  return false;
}

/**
 * Whether to switch to the "omni/multi-image reference" implementation under the classic "Volcano Engine" protocol:
 * Ark Seedance 2.x (including new versions like doubao-seedance-2.5-260628) natively supports multi-image references,
 * but configs often select the standard volcengine protocol; in that case the extra reference images must not be dropped by the classic first/last frame logic.
 */
function shouldUseVolcOmniMultiReference(protocol, modelName, referenceUrls) {
  if (String(protocol || '').toLowerCase() !== 'volcengine') return false;
  if (!isSeedance2FamilyModel(modelName)) return false;
  const refs = Array.isArray(referenceUrls) ? referenceUrls.filter(Boolean) : [];
  return refs.length > 0;
}

/**
 * Volcano Seedance series: normalize duration (seconds) by model version.
 * - 2.x: 4-15
 * - 1.5 Pro/Lite: 5–12 (official docs)
 * - 1.0 Pro/Lite: only 5 or 10
 */
function normalizeVolcengineDuration(modelName, durationNum) {
  const m = String(modelName || '').toLowerCase();
  const d = Number(durationNum);
  const safe = Number.isFinite(d) && d > 0 ? Math.round(d) : 5;

  if (isSeedance2FamilyModel(m)) {
    return Math.min(15, Math.max(4, safe));
  }

  if (/seedance[-_]?1[-_.]?5|1-5-pro|1-5-lite|251215/.test(m)) {
    return Math.min(12, Math.max(5, safe));
  }

  if (/seedance|doubao-seedance/.test(m)) {
    return safe <= 7 ? 5 : 10;
  }

  return Math.min(12, Math.max(5, safe));
}

/** @deprecated Name kept; implementation matches normalizeVolcengineDuration */
function normalizeVolcOmniDuration(modelName, durationNum) {
  return normalizeVolcengineDuration(modelName, durationNum);
}

/**
 * Volcano Engine Ark — Seedance 2.0 and other "omni/multi-reference-image" videos
 * Shared with standard volcengine: POST {base}/contents/generations/tasks, GET {base}/contents/generations/tasks/{id}
 * content: first item is text; in omni mode every image is a reference image (scene/character/prop...), each must carry a role: always reference_image
 */
async function callVolcengineOmniVideoApi(config, log, opts) {
  const {
    prompt,
    model: preferredModel,
    duration,
    aspect_ratio,
    resolution,
    seed,
    camera_fixed,
    watermark,
    image_url,
    reference_urls,
    files_base_url,
    storage_local_path,
    video_gen_id,
    voice_reference_url,   // Seedance 2.0 voice reference (omni mode only)
  } = opts;

  const url = buildVideoUrl(config);
  const model = getModelFromConfig(config, preferredModel);
  const finalModel = normalizeVolcModel(model, config);
  const ratio = aspect_ratio || '16:9';
  const effectiveDuration = normalizeVolcOmniDuration(finalModel, duration);

  const refList = Array.isArray(reference_urls) ? reference_urls.filter(Boolean) : [];
  const primary = (image_url || '').trim();
  const orderedUrls = [...(primary ? [primary] : []), ...refList.filter((u) => u !== primary)];
  const maxRef = 9;
  const urls = orderedUrls.slice(0, maxRef);

  const body = {
    model: finalModel,
    content: [{ type: 'text', text: (prompt || '').trim() }],
    ratio,
    duration: effectiveDuration,
    watermark: watermark != null ? Boolean(watermark) : false,
  };
  if (resolution) body.resolution = resolution;
  if (seed != null) body.seed = Number(seed);
  if (camera_fixed != null) body.camera_fixed = Boolean(camera_fixed);

  if (urls.length) {
    for (let i = 0; i < urls.length; i++) {
      let u = await resolveVolcOmniImageAsync(
        urls[i],
        files_base_url,
        storage_local_path,
        log,
        video_gen_id,
        i
      );
      if (!u) continue;
      if (/localhost|127\.0\.0\.1/i.test(u) && storage_local_path && (files_base_url || '').match(/localhost|127\.0\.0\.1/i)) {
        const baseUrl = (files_base_url || '').replace(/\/$/, '');
        const afterStatic = u.split('/static/')[1] || (baseUrl ? u.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
        const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
        if (relPath) {
          const filePath = path.join(storage_local_path, relPath);
          try {
            const buf = await fs.promises.readFile(filePath);
            const ext = path.extname(filePath).toLowerCase();
            const mime =
              { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' }[
                ext
              ] || 'image/png';
            u = 'data:' + mime + ';base64,' + buf.toString('base64');
          } catch (_) {}
        }
      }
      const part = {
        type: 'image_url',
        image_url: { url: u },
        role: 'reference_image',
      };
      body.content.push(part);
    }
    if (body.content.length > 1) body.task_type = 'i2v';
  }

  // Seedance 2.0 voice reference: this path is only called by volcengine_omni; inject whenever a URL exists (gateway aliases like mingiz-sd2 must also apply)
  if (opts.voice_reference_url) {
    let voiceUrl = String(opts.voice_reference_url).trim();
    if (voiceUrl) {
      // Reuse the image local-file-to-base64 logic
      if (/localhost|127\.0\.0\.1/i.test(voiceUrl) && storage_local_path && (files_base_url || '').match(/localhost|127\.0\.0\.1/i)) {
        const baseUrl = (files_base_url || '').replace(/\/$/, '');
        const afterStatic = voiceUrl.split('/static/')[1] || (baseUrl ? voiceUrl.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
        const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
        if (relPath) {
          const filePath = path.join(storage_local_path, relPath);
          try {
            const buf = await fs.promises.readFile(filePath);
            const ext = path.extname(filePath).toLowerCase();
            const mime =
              { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg' }[ext] || 'audio/mpeg';
            voiceUrl = 'data:' + mime + ';base64,' + buf.toString('base64');
          } catch (_) {}
        }
      }
      body.content.push({
        type: 'audio_url',
        audio_url: { url: voiceUrl },
        role: 'reference_audio',
      });
      log.info('[VolcOmni] Injected the Seedance 2.0 voice reference audio', { video_gen_id, voice_ref: String(opts.voice_reference_url).slice(0, 80) });
    }
  }

  // ===== Omni mode (Seedance 2.0 / Omni) final request structure log =====
  // For debugging: confirm whether the image references + voice reference were actually added to the content array
  try {
    const contentSummary = body.content.map((part, idx) => {
      const t = part.type || 'unknown';
      const role = part.role || null;
      let preview = '';
      if (t === 'text' && part.text) {
        preview = String(part.text).slice(0, 80);
      } else if (part.image_url?.url) {
        preview = String(part.image_url.url).slice(0, 80);
      } else if (part.audio_url?.url) {
        preview = String(part.audio_url.url).slice(0, 80);
      }
      return { idx, type: t, role, preview };
    });

    const hasAudioRef = body.content.some(p => p.role === 'reference_audio' || p.type === 'audio_url');

    log.info('[VolcOmni][omni structure] Final content overview sent to Volcano (including voice reference verification)', {
      video_gen_id,
      model: finalModel,
      content_length: body.content.length,
      has_reference_audio: hasAudioRef,
      voice_reference_url_from_opts: voice_reference_url ? String(voice_reference_url).slice(0, 100) : null,
      content_summary: contentSummary
    });
  } catch (e) {
    log.warn('[VolcOmni] Structure log serialization failed', { error: e.message });
  }

  log.info('[VolcOmni] Creating task', {
    url,
    model: finalModel,
    ratio,
    duration: effectiveDuration,
    image_count: urls.length,
    has_voice_ref: !!voice_reference_url,
    video_gen_id,
  });
  logVideoPostRequest(log, 'VolcOmni', url, body, video_gen_id, {
    model: finalModel,
    ratio,
    duration: effectiveDuration,
    image_count: urls.length,
    has_voice_ref: !!voice_reference_url,
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('[VolcOmni] Creation response', { video_gen_id, status: res.status, raw: raw.slice(0, 1000) });

  if (!res.ok) {
    let errMsg = 'Volcano Seedance omni creation failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 300);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'Volcano Seedance omni response is not JSON: ' + raw.slice(0, 200) };
  }

  const taskId = data.id || data.task_id || (data.data && data.data.id);
  const status = data.status || (data.data && data.data.status);
  const videoUrl = pickProxyVideoUrl(data);
  if (videoUrl) {
    log.info('[VolcOmni] video_url returned directly', { video_gen_id });
    return { video_url: videoUrl };
  }
  if (taskId) {
    log.info('[VolcOmni] task_id returned', { video_gen_id, task_id: taskId, status });
    return { task_id: taskId, status: status || 'processing' };
  }
  return { error: 'Volcano Seedance omni did not return a task_id or video_url: ' + JSON.stringify(data).slice(0, 300) };
}

/**
 * Kling Omni-Video
 * - Official (api.klingai.com / api-beijing.klingai.com): POST {base}/v1/videos/omni-video, poll GET {base}/v1/videos/omni-video/{taskId}
 * - Relays like ffir: POST {base}/kling/v1/videos/omni-video, query GET {base}/kling/v1/images/omni-image/{taskId}
 * model_name: kling-video-o1 / kling-v3-omni
 */
async function callKlingOmniVideoApi(config, log, opts) {
  const cfg = applyKlingOmniEnvOverrides(config);
  const {
    prompt,
    model,
    duration,
    aspect_ratio,
    image_url,
    reference_urls,
    files_base_url,
    storage_local_path,
    video_gen_id,
  } = opts;

  const base = resolveKlingOmniBaseUrl(cfg);
  const bearerToken = resolveKlingOmniBearerToken(cfg, log);
  if (!bearerToken) {
    return {
      error:
        'Kling Omni auth is not configured: please fill in the "API Key" (relay Bearer), or fill in the official AccessKey + SecretKey in Advanced Settings (stored in settings, JWT auto-generated)',
    };
  }
  logKlingOmniAuthDebug(cfg, bearerToken, log);
  const createEp = resolveKlingOmniCreatePath(cfg, base);
  const createUrl = base + createEp;
  log.info('[KlingOmni] Request route', {
    video_gen_id,
    base_url: base,
    create_path: createEp,
    official_host: isKlingOfficialOmniHost(base),
  });

  const modelName = model || 'kling-video-o1';
  const durStr = omniDurationString(modelName, duration);
  const ratio = resolveKlingOmniAspectRatio(aspect_ratio, log, video_gen_id);

  const refList = Array.isArray(reference_urls) ? reference_urls.filter(Boolean) : [];
  const primary = (image_url || '').trim();
  const orderedUrls = [...(primary ? [primary] : []), ...refList.filter((u) => u !== primary)];

  const image_list = [];
  for (let i = 0; i < orderedUrls.length; i++) {
    const resolved = await resolveImageInputForOmniAsync(
      orderedUrls[i],
      files_base_url,
      storage_local_path,
      log,
      video_gen_id,
      i
    );
    if (!resolved) continue;
    const item = { image_url: resolved };
    if (orderedUrls.length === 1) {
      item.type = 'first_frame';
    } else if (i === 0) {
      item.type = 'first_frame';
    }
    image_list.push(item);
  }

  const textPrompt = (prompt || '').trim().slice(0, 2500);
  if (!textPrompt) {
    return { error: 'Kling Omni: prompt cannot be empty when multi_shot=false' };
  }

  const body = {
    model_name: modelName,
    mode: 'std',
    duration: durStr,
    multi_shot: false,
    prompt: textPrompt,
    sound: 'off',
    aspect_ratio: ratio,
  };

  if (image_list.length) {
    body.image_list = image_list;
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: bearerToken.startsWith('Bearer ') ? bearerToken : `Bearer ${bearerToken}`,
  };

  log.info('[KlingOmni] Creating task', {
    url: createUrl,
    model_name: modelName,
    duration: durStr,
    aspect_ratio: ratio,
    image_count: image_list.length,
    video_gen_id,
  });
  logVideoPostRequest(log, 'KlingOmni', createUrl, body, video_gen_id, {
    model_name: modelName,
    duration: durStr,
    aspect_ratio: ratio,
    image_count: image_list.length,
  });

  const res = await fetch(createUrl, { method: 'POST', headers, body: JSON.stringify(body) });
  const raw = await res.text();
  log.info('[KlingOmni] Creation response', { video_gen_id, status: res.status, raw: raw.slice(0, 800) });

  if (!res.ok) {
    let errMsg = 'Kling Omni creation failed: ' + res.status;
    let errJson;
    try {
      errJson = JSON.parse(raw);
      const msg = errJson.message || errJson.msg || errJson.error?.message || errJson.error;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 300);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    if (res.status === 401) {
      log.warn('[KlingOmni] 401 investigation', {
        video_gen_id,
        request_id: errJson?.request_id,
        code: errJson?.code,
        secret_key_hmac_input: resolveKlingSecretKeyBase64Flag(cfg) ? 'base64_decoded_bytes' : 'utf8_string',
        mode_note:
          'If using official AK/SK: confirm they were not swapped with Secret; in AI Config, try checking "SecretKey is Base64"; the Base URL region (Beijing/Singapore) must match the key',
      });
    }
    return { error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'Kling Omni response is not JSON: ' + raw.slice(0, 200) };
  }

  if (data.code !== undefined && Number(data.code) !== 0) {
    return { error: `Kling Omni error(${data.code}): ${data.message || data.msg || 'unknown'}` };
  }

  const directUrl = pickProxyVideoUrl(data);
  if (directUrl) return { video_url: directUrl };

  const taskId =
    data?.data?.task_id ||
    data?.data?.id ||
    data?.task_id ||
    data?.id ||
    data?.data?.task?.id ||
    data?.result?.task_id;
  if (!taskId) {
    return { error: 'Kling Omni did not return a task_id: ' + raw.slice(0, 300) };
  }

  const encoded = 'omni:' + String(taskId);
  log.info('[KlingOmni] Submitted', { video_gen_id, task_id: taskId, encoded });
  return { task_id: encoded, status: 'submitted' };
}

function parseKlingOmniPollVideoUrl(data) {
  let u = pickProxyVideoUrl(data);
  if (u) return u;
  const tryPaths = [
    data?.data?.task_result?.videos?.[0]?.url,
    data?.data?.videos?.[0]?.url,
    data?.data?.video_url,
    data?.task_result?.videos?.[0]?.url,
    data?.result?.videos?.[0]?.url,
    data?.output?.video_url,
  ];
  for (const p of tryPaths) {
    if (p && typeof p === 'string') return p;
  }
  return null;
}

// ??????????????????listConfigs ?? is_default DESC, priority DESC ??
function getDefaultVideoConfig(db, preferredModel) {
  const configs = aiConfigService.listConfigs(db, 'video');
  const active = configs.filter((c) => c.is_active);
  if (active.length === 0) return null;
  if (preferredModel) {
    for (const c of active) {
      const models = Array.isArray(c.model) ? c.model : (c.model != null ? [c.model] : []);
      if (models.includes(preferredModel)) return c;
    }
  }
  const defaultOne = active.find((c) => c.is_default);
  return defaultOne != null ? defaultOne : active[0];
}

// ?????? API ????? /contents/generations/tasks?base ???????????????
const VOLC_VIDEO_CREATE_PATH = '/contents/generations/tasks';
const VOLC_VIDEO_QUERY_PATH = '/contents/generations/tasks';

function getVolcVideoBase(config) {
  let base = (config.base_url || '').replace(/\/$/, '');
  base = base.replace(/\/(contents|video)\/.*$/i, '');
  return base || 'https://ark.cn-beijing.volces.com/api/v3';
}

/**
 * When volcengine_omni is explicitly selected, the Ark task endpoint is used by default; a custom endpoint can still override it.
 */
function buildVideoUrl(config, options = {}) {
  const p = (config.provider || '').toLowerCase();
  const proto = resolveVideoProtocol(config);
  const isVolc = p === 'volces' || p === 'volcengine' || p === 'volc';
  if (isVolc) return getVolcVideoBase(config) + VOLC_VIDEO_CREATE_PATH;
  const base = (config.base_url || '').replace(/\/$/, '');
  const fallbackEp = proto === 'volcengine_omni'
    ? VOLC_VIDEO_CREATE_PATH
    : (options.defaultEndpoint != null ? options.defaultEndpoint : '/video/generations');
  let ep = config.endpoint || fallbackEp;
  if (!ep.startsWith('/')) ep = '/' + ep;
  return base + ep;
}

/**
 * Agnes / new-api channel root address (consistent with new-api agnes.apiOrigin):
 * Configs often include .../v1 or .../v1/videos, which must be stripped before appending /v1/videos/{task_id}.
 */
function getAgnesApiRoot(baseUrl) {
  let base = String(baseUrl || 'https://apihub.agnes-ai.com').replace(/\/$/, '');
  for (const suf of ['/v1/videos', '/v1']) {
    if (base.length >= suf.length && base.slice(-suf.length).toLowerCase() === suf) {
      base = base.slice(0, -suf.length).replace(/\/$/, '');
    }
  }
  return base || 'https://apihub.agnes-ai.com';
}

/** Built-in/historical default query path: assembled uniformly by code per new-api, ignoring old values in config */
function isAgnesBuiltinQueryEndpoint(ep) {
  const s = String(ep || '').trim();
  if (!s) return true;
  return (
    /^\/?(v1\/)?videos\/\{(taskId|task_id|id|videoId|video_id)\}\/?$/i.test(s) ||
    /^\/?agnesapi(\?|$)/i.test(s)
  );
}

/**
 * Agnes result query:
 * - Video 2.5 / 2.5 Flash: GET {origin}/agnesapi?video_id=&model_name=
 * - Video V2.0: GET {origin}/v1/videos/{task_id}
 */
function isAgnesVideo25Model(model) {
  return /agnes-video-2\.5/i.test(String(model || ''));
}

function isAgnesVideo25FlashModel(model) {
  return /agnes-video-2\.5-flash/i.test(String(model || ''));
}

function resolveAgnesVideoModel(config, explicitModel) {
  const named = String(explicitModel || '').trim();
  if (named) return named;
  return getModelFromConfig(config) || '';
}

function buildAgnesPollUrl(config, pollId, explicitModel) {
  const root = getAgnesApiRoot(config.base_url);
  const id = String(pollId || '').trim();
  const cfgEp = String(config.query_endpoint || '').trim();
  const model = resolveAgnesVideoModel(config, explicitModel);

  if (cfgEp && !isAgnesBuiltinQueryEndpoint(cfgEp)) {
    const base = (config.base_url || '').replace(/\/$/, '');
    let ep = cfgEp;
    ep = String(ep)
      .replace(/\{videoId\}/gi, encodeURIComponent(id))
      .replace(/\{video_id\}/gi, encodeURIComponent(id))
      .replace(/\{taskId\}/gi, encodeURIComponent(id))
      .replace(/\{task_id\}/gi, encodeURIComponent(id))
      .replace(/\{id\}/gi, encodeURIComponent(id))
      .replace(/\{model\}/gi, encodeURIComponent(model))
      .replace(/\{model_name\}/gi, encodeURIComponent(model));
    if (!ep.startsWith('/')) ep = '/' + ep;
    return base + ep;
  }

  if (isAgnesVideo25Model(model)) {
    const params = new URLSearchParams({ video_id: id, model_name: model });
    return `${root}/agnesapi?${params.toString()}`;
  }

  return `${root}/v1/videos/${encodeURIComponent(id)}`;
}

/**
 * Align with new-api: extractVideoURL + taskcommon.ExtractVideoURLFromJSON,
 * and stay compatible with current Agnes placing the direct link in metadata.url when completed (verified 2026-07).
 */
function extractAgnesVideoUrl(data) {
  if (!data || typeof data !== 'object') return null;
  const nested = (obj, key) =>
    obj && typeof obj === 'object' && !Array.isArray(obj) ? obj[key] : null;
  const candidates = [
    data.video_url,
    nested(data.content, 'video_url'),
    nested(data.data, 'video_url'),
    nested(data.data, 'url'),
    // In the current official completed state, metadata.url is the MP4 direct link
    nested(data.metadata, 'url'),
    nested(data.metadata, 'video_url'),
    nested(data.metadata, 'result_url'),
    data.remixed_from_video_id,
    nested(data.data, 'remixed_from_video_id'),
    data.url,
  ];
  for (const c of candidates) {
    const u = coerceHttpVideoUrl(c);
    if (u) return u;
  }
  return pickProxyVideoUrl(data);
}

function buildQueryUrl(config, taskId, extras = {}) {
  const p = (config.provider || '').toLowerCase();
  const proto = resolveVideoProtocol(config);
  const isDashScope = proto === 'dashscope' || p === 'dashscope';
  const isVolc = p === 'volces' || p === 'volcengine' || p === 'volc';
  const isSora = proto === 'sora';
  if (isVolc) return getVolcVideoBase(config) + VOLC_VIDEO_QUERY_PATH + '/' + encodeURIComponent(taskId);
  if (proto === 'agnes') return buildAgnesPollUrl(config, taskId, extras.model);
  if (proto === 'minimax_h3') return buildMinimaxH3PollUrl(config, taskId);
  const base = (config.base_url || '').replace(/\/$/, '');
  let defaultEp;
  if (isSora) defaultEp = '/v1/videos/{taskId}';
  else if (proto === 'xai') defaultEp = '/v1/videos/{taskId}';
  else if (proto === 'veo3') defaultEp = '/v1/video/query?id={taskId}';
  else if (isDashScope) defaultEp = '/api/v1/tasks/{taskId}';
  else if (proto === 'volcengine_omni') defaultEp = VOLC_VIDEO_QUERY_PATH + '/{taskId}';
  else defaultEp = '/video/task/{taskId}';
  let ep = config.query_endpoint || defaultEp;
  ep = String(ep).replace(/\{taskId\}/gi, encodeURIComponent(taskId)).replace(/\{task_id\}/gi, encodeURIComponent(taskId)).replace(/\{id\}/gi, encodeURIComponent(taskId));
  if (!ep.startsWith('/')) ep = '/' + ep;
  return base + ep;
}

// ????????? ? API ?? ID ???API ????+???????
const VOLC_MODEL_ALIASES = {
  'doubao-seedance-1.0-pro-fast':  'doubao-seedance-1-0-pro-250528',
  'doubao-seedance-1.0-pro':       'doubao-seedance-1-0-pro-250528',
  'doubao-seedance-1-0-pro':       'doubao-seedance-1-0-pro-250528',
  'doubao-seedance-1.0-lite':      'doubao-seedance-1-0-lite-250428',
  'doubao-seedance-1-0-lite':      'doubao-seedance-1-0-lite-250428',
  'doubao-seedance-1.5-pro':       'doubao-seedance-1-5-pro-251215',
  'doubao-seedance-1-5-pro':       'doubao-seedance-1-5-pro-251215',
  'doubao-seedance-2.0-pro':       'doubao-seedance-2-0-260128',
  'doubao-seedance-2-0-pro':       'doubao-seedance-2-0-260128',
  'doubao-seedance-2.0-fast':      'doubao-seedance-2-0-fast-260128',
  'doubao-seedance-2-0-fast':      'doubao-seedance-2-0-fast-260128',
};

function isOfficialArkVideoConfig(config) {
  return String(config?.base_url || '').toLowerCase().includes('volces.com');
}

function normalizeVolcModel(name, config) {
  const id = pickModelId(name);
  if (!id) return name;
  const aliased = VOLC_MODEL_ALIASES[id.toLowerCase()] || id;
  if (!isOfficialArkVideoConfig(config)) return aliased;
  return ARK_RETIRED_VIDEO_MODELS[String(aliased).toLowerCase()] || aliased;
}

function getModelFromConfig(config, preferredModel) {
  const models = flattenModelIds(config?.model);
  const preferred = pickModelId(preferredModel);
  const fallback = pickModelId(config?.default_model);
  if (preferred && models.includes(preferred)) return preferred;
  if (fallback && models.includes(fallback)) return fallback;
  return models[0] || '';
}

/** Only treat http(s) as a downloadable direct link, to avoid Ark/relays putting error text into result_url */
function isPlausibleHttpVideoUrl(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  return /^https?:\/\//i.test(t);
}

function coerceHttpVideoUrl(s) {
  return isPlausibleHttpVideoUrl(s) ? String(s).trim() : null;
}

/** Task status in polling JSON (compatible with relay data.data.status = FAILURE) */
function extractPollTaskStatus(data) {
  if (!data || typeof data !== 'object') return '';
  const candidates = [
    data.status,
    data.state,
    data.task_status,
    data.data?.status,
    data.data?.state,
    data.data?.task_status,
    data.output?.task_status,
  ];
  for (const c of candidates) {
    if (c != null && String(c).trim() !== '') return String(c).trim().toLowerCase();
  }
  return '';
}

function isPollTaskFailed(status) {
  return (
    status === 'failed' ||
    status === 'failure' ||
    status === 'error' ||
    status === 'cancelled' ||
    status === 'canceled' ||
    status === 'fail'
  );
}

/** Readable error on failure (fail_reason, non-http result_url, etc.) */
function extractPollFailureMessage(data) {
  if (!data || typeof data !== 'object') return '';
  const inner = data.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : null;
  const deep = inner?.data && typeof inner.data === 'object' ? inner.data : null;
  const candidates = [
    inner?.fail_reason,
    data.fail_reason,
    inner?.message,
    deep?.msg,
    data.error?.message,
    typeof data.error === 'string' ? data.error : null,
    data.message,
    typeof data.msg === 'string' ? data.msg : null,
  ];
  for (const c of candidates) {
    if (c == null) continue;
    const s = String(c).trim();
    if (s && !/^https?:\/\//i.test(s)) return s;
  }
  for (const rec of [inner, data]) {
    if (!rec || typeof rec !== 'object') continue;
    for (const k of ['result_url', 'video_url']) {
      const u = rec[k];
      if (typeof u === 'string' && u.trim() && !isPlausibleHttpVideoUrl(u)) return u.trim();
    }
  }
  return '';
}

/** Video address on a single-level object: compatible with relays using result_url instead of video_url */
function videoUrlFromRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  return (
    coerceHttpVideoUrl(rec.video_url) ||
    coerceHttpVideoUrl(rec.result_url) ||
    coerceHttpVideoUrl(rec.url) ||
    coerceHttpVideoUrl(rec.output_url) ||
    // In the Agnes Video V2.0 completed state, the MP4 direct link is sometimes placed in remixed_from_video_id
    coerceHttpVideoUrl(rec.remixed_from_video_id) ||
    null
  );
}

/** Ark / Doubao Seedance etc.: video.transcoded_video.origin.video_url, or play/download direct links */
function videoUrlFromArkVideoNode(video) {
  if (!video || typeof video !== 'object') return null;
  const origin =
    video.transcoded_video && typeof video.transcoded_video === 'object' ? video.transcoded_video.origin : null;
  if (origin && typeof origin === 'object' && typeof origin.video_url === 'string') {
    const u = coerceHttpVideoUrl(origin.video_url);
    if (u) return u;
  }
  for (const k of ['download_url', 'play_url', 'url', 'video_url']) {
    const u = coerceHttpVideoUrl(video[k]);
    if (u) return u;
  }
  return null;
}

/** item_list[0] shape in query results (consistent with the relay videos controller) */
function pickVideoUrlFromItemList(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const item = list[0];
  if (!item || typeof item !== 'object') return null;
  const ca = item.common_attr;
  const fromCommon =
    ca &&
    ca.transcoded_video &&
    typeof ca.transcoded_video === 'object' &&
    ca.transcoded_video.origin &&
    typeof ca.transcoded_video.origin.video_url === 'string' &&
    ca.transcoded_video.origin.video_url.trim()
      ? ca.transcoded_video.origin.video_url.trim()
      : null;
  const fromVideo = videoUrlFromArkVideoNode(item.video);
  const fromResult = coerceHttpVideoUrl(item.result_url);
  const flat = videoUrlFromRecord(item);
  return fromCommon || fromVideo || fromResult || flat || null;
}

/**
 * Common in Ark-style "task queries": result itself has no video_url, but result.content.video_url does
 */
function pickVideoUrlFromResultShape(obj) {
  if (!obj || typeof obj !== 'object') return null;
  let x = videoUrlFromRecord(obj);
  if (x) return typeof x === 'string' ? x.trim() : x;
  const inner = obj.content;
  if (inner && typeof inner === 'object') {
    x = videoUrlFromRecord(inner);
    if (x) return typeof x === 'string' ? x.trim() : x;
    const il = pickVideoUrlFromItemList(inner.item_list);
    if (il) return il;
    if (inner.video && typeof inner.video === 'object') {
      const v = videoUrlFromArkVideoNode(inner.video) || inner.video.url || inner.video.video_url;
      if (v && typeof v === 'string') return v.trim();
    }
  }
  return null;
}

/**
 * Parse direct links from OpenAI/Veo/Sora-style relay JSON (including result_url at each level)
 */
function pickProxyVideoUrl(data) {
  if (!data || typeof data !== 'object') return null;
  const topList = pickVideoUrlFromItemList(data.item_list);
  if (topList) return topList;
  if (data.video && typeof data.video === 'object') {
    const vu =
      videoUrlFromArkVideoNode(data.video) ||
      coerceHttpVideoUrl(data.video.url) ||
      coerceHttpVideoUrl(data.video.video_url);
    if (vu) return vu;
  }
  let u = videoUrlFromRecord(data);
  if (u) return u;
  // Common in relay / Seedance completed states: the direct link is in metadata.url (not the top-level video_url)
  const meta = data.metadata;
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    u = videoUrlFromRecord(meta);
    if (u) return u;
  }
  const d = data.data;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    const nestedList = pickVideoUrlFromItemList(d.item_list);
    if (nestedList) return nestedList;
    u = videoUrlFromRecord(d);
    if (u) return u;
    if (d.metadata && typeof d.metadata === 'object' && !Array.isArray(d.metadata)) {
      u = videoUrlFromRecord(d.metadata);
      if (u) return u;
    }
    if (d.video && typeof d.video === 'object') {
      const dv =
        videoUrlFromArkVideoNode(d.video) ||
        coerceHttpVideoUrl(d.video.url) ||
        coerceHttpVideoUrl(d.video.video_url);
      if (dv) return dv;
    }
    if (d.result && typeof d.result === 'object') {
      const dr = pickVideoUrlFromResultShape(d.result);
      if (dr) return dr;
    }
  }
  const r = data.result;
  if (r && typeof r === 'object') {
    const pr = pickVideoUrlFromResultShape(r);
    if (pr) return pr;
  }
  const c = data.content;
  if (c && typeof c === 'object') {
    const cl = pickVideoUrlFromItemList(c.item_list);
    if (cl) return cl;
    u = videoUrlFromRecord(c);
    if (u) return u;
    if (c.video && typeof c.video === 'object') {
      const cv =
        videoUrlFromArkVideoNode(c.video) ||
        coerceHttpVideoUrl(c.video.url) ||
        coerceHttpVideoUrl(c.video.video_url);
      if (cv) return cv;
    }
  }
  for (const k of ['videos', 'generations', 'works']) {
    const arr = data[k];
    if (Array.isArray(arr) && arr[0]) {
      u = videoUrlFromRecord(arr[0]);
      if (u) return u;
      const res = arr[0].resource;
      if (res && res.resource) return res.resource;
    }
  }
  if (Array.isArray(d) && d[0]) {
    u = videoUrlFromRecord(d[0]);
    if (u) return u;
  }
  return null;
}

// ? DashScope ?????????? URL
function parseDashScopeVideoUrl(data) {
  const out = data?.output;
  if (!out) return null;
  let u = videoUrlFromRecord(out);
  if (u) return u;
  if (out.output && typeof out.output === 'object') {
    u = videoUrlFromRecord(out.output);
    if (u) return u;
  }
  const results = out.results || out.result;
  if (Array.isArray(results) && results[0]) {
    const rec = results[0];
    u = videoUrlFromRecord(rec);
    if (u) return u;
    if (rec.output && typeof rec.output === 'object') {
      u = videoUrlFromRecord(rec.output);
      if (u) return u;
    }
  }
  const choices = out.choices;
  if (Array.isArray(choices) && choices[0]) {
    const c = choices[0];
    const msg = c?.message?.content || c?.content;
    if (Array.isArray(msg)) {
      for (const m of msg) {
        if (m) {
          u = videoUrlFromRecord(m);
          if (u) return u;
        }
      }
    }
  }
  return null;
}

/**
 * Call the Kling AI video generation API (async task, returns task_id)
 * Supported models: kling-video / kling-omni-video / kling-motion-control
 * Endpoints:
 *   T2V  → POST /v1/videos/text2video      (no reference images)
 *   I2V  → POST /v1/videos/image2video     (with reference images / first frame)
 *   MC   → POST /v1/videos/motion-control  (kling-motion-control model, needs a first-frame image)
 * task_id encoding format: `t2v:xxx` / `i2v:xxx` / `mc:xxx`, used to restore the correct query endpoint when polling
 * Auth: Authorization: Bearer {api_key}
 */
async function callKlingVideoApi(config, log, opts) {
  const {
    prompt, model, duration, aspect_ratio, image_url,
    files_base_url, storage_local_path, video_gen_id,
  } = opts;

  const base = (config.base_url || 'https://api.klingai.com').replace(/\/$/, '');
  const apiKey = config.api_key || '';
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + apiKey,
  };

  const m = model || 'kling-video';
  const isMotionControl = m === 'kling-motion-control';

  // Handle image URLs (local path → base64 conversion)
  let imageInput = null;
  const rawImgUrl = (image_url || '').trim();
  if (rawImgUrl) {
    if (rawImgUrl.startsWith('data:')) {
      imageInput = rawImgUrl;
    } else if (/localhost|127\.0\.0\.1/i.test(rawImgUrl) && storage_local_path) {
      const baseUrl = (files_base_url || '').replace(/\/$/, '');
      const afterStatic = rawImgUrl.split('/static/')[1] || (baseUrl ? rawImgUrl.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
      const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
      if (relPath) {
        const filePath = require('path').join(storage_local_path, relPath);
        try {
          const buf = await fs.promises.readFile(filePath);
          const ext = path.extname(filePath).toLowerCase();
          const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext] || 'image/jpeg';
          imageInput = 'data:' + mime + ';base64,' + buf.toString('base64');
          log.info('[Kling video] Local image → base64', { file: filePath, size_kb: Math.round(buf.length / 1024), video_gen_id });
        } catch (e) {
          if (e && e.code !== 'ENOENT') {
            log.warn('[Kling video] Failed to read the local image', { error: e.message, video_gen_id });
            imageInput = rawImgUrl;
          }
        }
      }
    } else {
      imageInput = rawImgUrl;
    }
  }

  const hasImage = !!imageInput;
  const dur = duration ? Number(duration) : 5;
  const klingDuration = dur <= 5 ? '5' : '10';
  const ratio = normalizeAspectRatioForApi(aspect_ratio) || '16:9';

  // Determine the endpoint from the model type & whether there is an image
  let createEp, taskType;
  if (isMotionControl) {
    createEp = '/v1/videos/motion-control';
    taskType = 'mc';
  } else if (hasImage) {
    createEp = '/v1/videos/image2video';
    taskType = 'i2v';
  } else {
    createEp = '/v1/videos/text2video';
    taskType = 't2v';
  }

  // Allow users to override the default endpoint via config.endpoint
  if (config.endpoint) {
    createEp = config.endpoint.startsWith('/') ? config.endpoint : '/' + config.endpoint;
  }
  const createUrl = base + createEp;

  let body;
  if (taskType === 'i2v' || taskType === 'mc') {
    body = {
      model: m,
      prompt: prompt || '',
      image: { type: 'url', url: imageInput },
      aspect_ratio: ratio,
      duration: klingDuration,
      cfg_scale: 0.5,
      callback_url: '',
    };
  } else {
    body = {
      model: m,
      prompt: prompt || '',
      aspect_ratio: ratio,
      duration: klingDuration,
      cfg_scale: 0.5,
      mode: 'std',
      callback_url: '',
    };
  }

  log.info('[Kling video] Sending request', {
    url: createUrl, model: m, task_type: taskType,
    has_image: hasImage, duration: klingDuration, ratio,
    video_gen_id,
  });
  logVideoPostRequest(log, 'Kling', createUrl, body, video_gen_id, {
    model: m,
    task_type: taskType,
    has_image: hasImage,
    duration: klingDuration,
    ratio,
  });

  const res = await fetch(createUrl, { method: 'POST', headers, body: JSON.stringify(body) });
  const raw = await res.text();
  log.info('[Kling video] Raw response', { video_gen_id, status: res.status, raw: raw.slice(0, 500) });

  if (!res.ok) {
    let errMsg = 'Kling video generation request failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.message || errJson.msg || errJson.error?.message || errJson.error;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 200);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try { data = JSON.parse(raw); } catch (e) {
    return { error: 'Kling video response has an invalid format: ' + raw.slice(0, 200) };
  }

  if (data.code !== undefined && data.code !== 0) {
    return { error: `Kling error(${data.code}): ${data.message || 'Unknown error'}` };
  }

  // Synchronously return the video URL (very rare, fallback)
  const directUrl = data?.data?.task_result?.videos?.[0]?.url;
  if (directUrl) {
    log.info('[Kling video] Video returned synchronously', { video_gen_id });
    return { video_url: directUrl };
  }

  const taskId = data?.data?.task_id;
  if (!taskId) {
    return { error: 'Kling did not return a task_id: ' + raw.slice(0, 200) };
  }

  // Encode the task type in task_id, used to restore the correct query endpoint when polling
  const encodedTaskId = taskType + ':' + taskId;
  log.info('[Kling video] Task submitted', { video_gen_id, task_id: taskId, task_type: taskType, encoded_id: encodedTaskId });
  return { task_id: encodedTaskId, status: 'submitted' };
}

const DASHSCOPE_VIDEO_GENERATION = '/api/v1/services/aigc/video-generation/video-synthesis';
const DASHSCOPE_IMAGE2VIDEO = '/api/v1/services/aigc/image2video/video-synthesis';

/**
 * ???????????? endpoint ????????? /api/v1/tasks/{taskId}
 * - wan2.2-kf2v-flash: image2video, first_frame_url + last_frame_url
 * - wan2.6-t2v: video-generation, ? prompt??????
 * - wan2.6-i2v-flash: video-generation, prompt + img_url????????
 * - wanx2.1-vace-plus: video-generation, function image_reference + ref_images_url??? 3 ??
 * - wan2.6-r2v-flash: video-generation, reference_urls??? 5 ??
 */
async function callDashScopeVideoApi(config, log, opts) {
  const {
    prompt,
    model: modelName,
    image_url,
    first_frame_url,
    last_frame_url,
    reference_urls,
    duration,
    files_base_url,
    storage_local_path,
    video_gen_id,
  } = opts;
  const base = (config.base_url || '').replace(/\/$/, '');
  const model = modelName || 'wan2.2-kf2v-flash';
  const dur = duration ? Number(duration) : 10;
  const baseUrl = (files_base_url || '').replace(/\/$/, '');
  const isLocalhost = baseUrl && /localhost|127\.0\.0\.1/i.test(baseUrl);

  function toPublicUrl(value) {
    if (!value || !String(value).trim()) return null;
    const s = String(value).trim();
    if (s.startsWith('http://') || s.startsWith('https://')) return s;
    if (baseUrl) return baseUrl + '/' + s.replace(/^\//, '');
    return s;
  }

  /** ?????? base_url ? localhost????????????? base64??? DashScope ? download image failed */
  async function toImageInput(value) {
    if (!value || !String(value).trim()) return null;
    const s = String(value).trim();
    let relPath = null;
    if (s.startsWith('http://') || s.startsWith('https://')) {
      if (!isLocalhost || !storage_local_path) return s;
      const afterStatic = s.split('/static/')[1] || (baseUrl ? s.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
      if (afterStatic) relPath = afterStatic.replace(/^\//, '');
      else return s;
    } else if (storage_local_path) {
      relPath = s.replace(/^\//, '');
    }
    if (!relPath) return toPublicUrl(s);
    const filePath = path.join(storage_local_path, relPath);
    try {
      const buf = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' }[ext] || 'image/png';
      return 'data:' + mime + ';base64,' + buf.toString('base64');
    } catch (e) {
      return toPublicUrl(s);
    }
  }

  let url;
  let body;

  if (model === 'wan2.2-kf2v-flash') {
    url = base + DASHSCOPE_IMAGE2VIDEO;
    const firstRaw = (first_frame_url && first_frame_url.trim()) || (image_url && image_url.trim());
    const lastRaw = (last_frame_url && last_frame_url.trim()) || firstRaw;
    const firstUrl = await toImageInput(firstRaw);
    const lastUrl = await toImageInput(lastRaw);
    if (!firstUrl || !lastUrl) {
      return { error: 'wan2.2-kf2v-flash ?????????' };
    }
    body = {
      model,
      input: { prompt: prompt || '', first_frame_url: firstUrl, last_frame_url: lastUrl },
      parameters: { resolution: '480P', prompt_extend: true },
    };
  } else if (model === 'wan2.6-t2v') {
    url = base + DASHSCOPE_VIDEO_GENERATION;
    body = {
      model,
      input: { prompt: prompt || '' },
      parameters: { size: '1280*720', prompt_extend: true, duration: dur, shot_type: 'multi' },
    };
  } else if (model === 'wan2.6-i2v-flash') {
    url = base + DASHSCOPE_VIDEO_GENERATION;
    const imgRaw = (image_url && image_url.trim()) || (first_frame_url && first_frame_url.trim());
    const imgUrl = await toImageInput(imgRaw);
    if (!imgUrl) return { error: 'wan2.6-i2v-flash ??????' };
    body = {
      model,
      input: { prompt: prompt || '', img_url: imgUrl },
      parameters: { resolution: '720P', prompt_extend: true, duration: dur, shot_type: 'multi' },
    };
  } else if (model === 'wanx2.1-vace-plus') {
    url = base + DASHSCOPE_VIDEO_GENERATION;
    const rawRefs = Array.isArray(reference_urls) ? reference_urls.filter(Boolean).slice(0, 3) : [];
    const refs = rawRefs.map(toImageInput).filter(Boolean);
    if (refs.length === 0) return { error: 'wanx2.1-vace-plus ???????? 3 ??' };
    body = {
      model,
      input: { function: 'image_reference', prompt: prompt || '', ref_images_url: refs },
      parameters: { prompt_extend: true, obj_or_bg: ['obj', 'bg'], size: '1280*720' },
    };
  } else if (model === 'wan2.6-r2v-flash') {
    url = base + DASHSCOPE_VIDEO_GENERATION;
    const rawRefs = Array.isArray(reference_urls) ? reference_urls.filter(Boolean).slice(0, 5) : [];
    const refs = rawRefs.map(toImageInput).filter(Boolean);
    if (refs.length === 0) return { error: 'wan2.6-r2v-flash ??????????? 5 ??' };
    body = {
      model,
      input: { prompt: prompt || '', reference_urls: refs },
      parameters: { prompt_extend: true },
    };
  } else {
    return { error: '????????????: ' + model };
  }

  const shorten = (v) => (v && v.startsWith('data:') ? '(base64 ???)' : v);
  const imageUrlsInBody = body.input
    ? {
        first_frame_url: shorten(body.input.first_frame_url),
        last_frame_url: shorten(body.input.last_frame_url),
        img_url: shorten(body.input.img_url),
        ref_images_url: Array.isArray(body.input.ref_images_url) ? body.input.ref_images_url.map(shorten) : body.input.ref_images_url,
        reference_urls: Array.isArray(body.input.reference_urls) ? body.input.reference_urls.map(shorten) : body.input.reference_urls,
      }
    : {};
  log.info('DashScope ???????base64 ??? = ?????? base64??? download image failed?', {
    model,
    video_gen_id,
    files_base_url: baseUrl || '(???)',
    image_urls: imageUrlsInBody,
  });
  log.info('Video API request (DashScope)', { url: url.slice(0, 70), model, video_gen_id });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  if (!res.ok) {
    let errMsg = '????????: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      if (errJson.message) errMsg += ' - ' + errJson.message;
      else if (errJson.code) errMsg += ' - ' + errJson.code;
    } catch (_) {
      if (raw && raw.length) errMsg += ' - ' + raw.slice(0, 200);
    }
    log.error('DashScope video create failed', { status: res.status, body: raw.slice(0, 300), video_gen_id });
    return { error: errMsg };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: '??????????' };
  }
  if (data.code) {
    return { error: data.message || data.code || '????????' };
  }
  const taskId = data?.output?.task_id;
  if (taskId) return { task_id: taskId, status: 'PENDING' };
  const videoUrl = parseDashScopeVideoUrl(data);
  if (videoUrl) return { video_url: videoUrl };
  return { error: '??? task_id ? video_url' };
}

/**
 * ?? Google Gemini Veo ???? API?predictLongRunning ??????
 * ?????veo-3.1-generate-preview / veo-3.0-generate-preview / veo-3.0-fast-generate-preview
 * ?? t2v?????? i2v???????
 */
async function callGeminiVideoApi(config, log, opts) {
  const { prompt, duration, aspect_ratio, image_url, video_gen_id, files_base_url, storage_local_path, model } = opts;
  const apiKey = config.api_key || '';
  const base = (config.base_url || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const modelName = model || 'veo-3.0-generate-preview';

  // durationSeconds ??? 5-8 ?
  const durationSec = Math.min(8, Math.max(5, Math.round(Number(duration) || 8)));
  const ratio = clampToGeminiImageAspectRatio(aspect_ratio || '16:9');

  const instance = { prompt: prompt || '' };

  // i2v?????? base64?Gemini ??? localhost URL???????? fetch ?? URL?
  if (image_url && image_url.trim()) {
    let imageB64 = null;
    let mimeType = 'image/jpeg';
    const imgUrl = image_url.trim();
    if (imgUrl.startsWith('data:')) {
      const m = imgUrl.match(/^data:([\w/]+);base64,(.+)$/);
      if (m) { imageB64 = m[2]; mimeType = m[1]; }
    } else if ((files_base_url || '').match(/localhost|127\.0\.0\.1/i) && storage_local_path) {
      const baseUrl = (files_base_url || '').replace(/\/$/, '');
      const afterStatic = imgUrl.split('/static/')[1] || imgUrl.replace(baseUrl + '/', '').replace(baseUrl, '');
      const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
      if (relPath) {
        const filePath = path.join(storage_local_path, relPath);
        try {
          const buf = await fs.promises.readFile(filePath);
          const ext = path.extname(filePath).toLowerCase();
          mimeType = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext] || 'image/jpeg';
          imageB64 = buf.toString('base64');
        } catch (_) {}
      }
    } else {
      try {
        const imgRes = await fetch(imgUrl, { method: 'GET' });
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          const ct = imgRes.headers.get('content-type') || 'image/jpeg';
          mimeType = ct.split(';')[0].trim();
          imageB64 = buf.toString('base64');
        }
      } catch (_) {}
    }
    if (imageB64) {
      instance.image = { bytesBase64Encoded: imageB64, mimeType };
    }
  }

  const parameters = {
    aspectRatio: ratio,
    durationSeconds: durationSec,
    sampleCount: 1,
  };
  if (!isGeminiOfficialHost(base)) {
    parameters.aspect_ratio = ratio;
  }
  const body = {
    instances: [instance],
    parameters,
  };

  const url = `${base}/v1beta/models/${encodeURIComponent(modelName)}:predictLongRunning`;
  log.info('Gemini Video API request', {
    model: modelName,
    ratio,
    official_field: 'parameters.aspectRatio',
    durationSec,
    video_gen_id,
    has_image: !!instance.image,
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  if (!res.ok) {
    let errMsg = 'Gemini ????????: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 200);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    log.error('Gemini Video API failed', { status: res.status, body: raw.slice(0, 300), video_gen_id });
    return { error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'Gemini ??????????' };
  }

  // ?? operation name ?? task_id???? pollVideoTask ??
  const operationName = data.name;
  if (operationName) {
    log.info('Gemini Video task created', { operation: operationName, video_gen_id });
    return { task_id: operationName, status: 'processing' };
  }
  return { error: 'Gemini ??? operation name???? API Key ?????' };
}

/** Parse "16:9", "21:9", etc. into width/height numeric ratios */
function parseViduAspectRatio(aspectStr) {
  const t = String(aspectStr || '').trim();
  const m = t.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!m || Number(m[2]) === 0) return null;
  return Number(m[1]) / Number(m[2]);
}

/** When the reference image aspect ratio (width/height) differs from the target ratio beyond tolerance, treat it as inconsistent */
function viduImageAspectMismatchesTarget(imgW, imgH, targetAspectStr, relTol = 0.06) {
  const tgt = parseViduAspectRatio(targetAspectStr);
  if (tgt == null || !imgW || !imgH || imgH <= 0) return false;
  const imgR = imgW / imgH;
  const diff = Math.abs(imgR - tgt) / Math.max(imgR, tgt, 0.01);
  return diff > relTol;
}

/** Common Vidu ratios → canvas pixels (width×height), consistent with the 720p scale, so img2video frames match the target */
function viduLetterboxCanvasPixels(aspectStr) {
  const m = {
    '16:9': [1280, 720],
    '9:16': [720, 1280],
    '1:1': [720, 720],
    '4:3': [960, 720],
    '3:4': [720, 960],
    '21:9': [1680, 720],
  };
  return m[String(aspectStr || '').trim()] || null;
}

/**
 * Load a reference image as a Buffer (same source as probe). Does not modify the original file on disk.
 */
async function loadViduReferenceImageBuffer(rawImgUrl, publicImgUrl, storage_local_path, log, video_gen_id) {
  try {
    let buf = null;
    const raw = (rawImgUrl || '').trim();
    if (raw.startsWith('data:image')) {
      const i = raw.indexOf(',');
      const b64 = i >= 0 ? raw.slice(i + 1) : '';
      buf = Buffer.from(b64, 'base64');
    } else if (/localhost|127\.0\.0\.1/i.test(raw) && storage_local_path) {
      const afterStatic = raw.split('/static/')[1];
      if (afterStatic) {
        const localFile = path.join(storage_local_path, afterStatic.replace(/^\//, ''));
        try {
          buf = await fs.promises.readFile(localFile);
        } catch (_) {}
      }
    }
    if (!buf) {
      const fetchUrl = (publicImgUrl || '').trim() || raw;
      if (!fetchUrl || fetchUrl.startsWith('data:')) return null;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 25000);
      try {
        const res = await fetch(fetchUrl, { signal: ac.signal });
        if (!res.ok) return null;
        buf = Buffer.from(await res.arrayBuffer());
      } finally {
        clearTimeout(timer);
      }
      if (buf.length > 25 * 1024 * 1024) return null;
    }
    return buf;
  } catch (e) {
    log.warn('[Vidu] load reference image buffer failed', { error: e.message, video_gen_id });
    return null;
  }
}

/** Contain the image onto a target-ratio canvas (black bars), so the pixel ratio matches the Vidu aspect_ratio and img2video follows the frame */
async function letterboxBufferToViduAspect(imageBuffer, aspectStr, log, video_gen_id) {
  if (!sharp || !imageBuffer) return null;
  const box = viduLetterboxCanvasPixels(aspectStr);
  if (!box) return null;
  const [cw, ch] = box;
  try {
    const out = await sharp(imageBuffer, { failOn: 'none' })
      .rotate()
      .resize(cw, ch, {
        fit: 'contain',
        position: 'centre',
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    log.info('[Vidu] letterbox OK', { video_gen_id, target_aspect: aspectStr, canvas: `${cw}x${ch}`, out_kb: Math.round(out.length / 1024) });
    return out;
  } catch (e) {
    log.warn('[Vidu] letterbox failed', { video_gen_id, error: e.message });
    return null;
  }
}

/**
 * Read the reference image pixel size (for comparison with the target frame). Does not modify the image.
 * Prefer reading the local static file; otherwise fetch the public URL.
 */
async function probeViduReferenceImageSize(rawImgUrl, publicImgUrl, storage_local_path, log, video_gen_id) {
  if (!sharp) {
    log.info('[Vidu] probe image: skipped (sharp unavailable)', { video_gen_id });
    return null;
  }
  try {
    let probeSource = '';
    const raw = (rawImgUrl || '').trim();
    if (raw.startsWith('data:image')) {
      probeSource = 'data_url';
    } else if (/localhost|127\.0\.0\.1/i.test(raw) && storage_local_path) {
      const afterStatic = raw.split('/static/')[1];
      if (afterStatic) {
        const localFile = path.join(storage_local_path, afterStatic.replace(/^\//, ''));
        if (fs.existsSync(localFile)) probeSource = 'local_static';
        else log.info('[Vidu] probe image: local path missing, will try fetch', { video_gen_id, localFile });
      }
    }
    if (!probeSource) {
      const fetchUrl = (publicImgUrl || '').trim() || raw;
      if (fetchUrl && !fetchUrl.startsWith('data:')) {
        probeSource = 'http_fetch';
        log.info('[Vidu] probe image: fetching', {
          video_gen_id,
          url_head: fetchUrl.length > 160 ? fetchUrl.slice(0, 160) + '…' : fetchUrl,
          url_len: fetchUrl.length,
        });
      }
    }
    const buf = await loadViduReferenceImageBuffer(rawImgUrl, publicImgUrl, storage_local_path, log, video_gen_id);
    if (!buf) {
      log.info('[Vidu] probe image: no buffer', { video_gen_id, has_public: !!publicImgUrl });
      return null;
    }
    if (probeSource === 'data_url') log.info('[Vidu] probe image: source=data URL', { video_gen_id, bytes: buf.length });
    if (probeSource === 'local_static') {
      const afterStatic = raw.split('/static/')[1];
      const localFile = path.join(storage_local_path, afterStatic.replace(/^\//, ''));
      log.info('[Vidu] probe image: source=local file', { video_gen_id, localFile, bytes: buf.length });
    }
    if (probeSource === 'http_fetch') log.info('[Vidu] probe image: fetch ok', { video_gen_id, bytes: buf.length });

    const meta = await sharp(buf, { failOn: 'none' }).rotate().metadata();
    const w = meta.width;
    const h = meta.height;
    if (!w || !h) {
      log.warn('[Vidu] probe image: no width/height in metadata', { video_gen_id, meta: { w, h, orientation: meta.orientation } });
      return null;
    }
    const whRatio = w / h;
    log.info('[Vidu] probe image: dimensions', {
      video_gen_id,
      source: probeSource || 'unknown',
      width: w,
      height: h,
      wh_ratio: Number(whRatio.toFixed(6)),
    });
    return { width: w, height: h };
  } catch (e) {
    log.warn('[Vidu] probe image dimensions failed', { error: e.message, video_gen_id });
    return null;
  }
}

/** When the reference image ratio differs from the target for image-to-video: emphasize that the reference image is only a content reference, and generate at the target frame (without changing the original image) */
function viduMismatchAspectPromptSuffix(targetRatioLabel) {
  const r = targetRatioLabel || '16:9';
  return (
    `[Aspect ratio] Reference images are only for character, scene, and style reference; do not reuse their aspect ratio. Output the whole video at a ${r} aspect ratio; composition and camera movement may be used freely within that ratio.` +
    ` The reference image is for subject/scene/style only; output the full video in aspect ratio ${r}, not the reference frame shape.`
  );
}

/**
 * ?? Vidu ???? API??? api.vidu.cn/ent/v2?
 * ???Authorization: Token {api_key}?? Bearer?
 * ???POST /ent/v2/tasks
 * ???GET /ent/v2/tasks/{id}/creations
 * ?????viduq2 / viduq2-pro / viduq2-turbo / viduq3-pro
 */
async function callViduVideoApi(config, log, opts) {
  const { prompt, model, duration, aspect_ratio, resolution: resolutionOpt, image_url, video_gen_id, files_base_url, storage_local_path } = opts;
  const apiKey = config.api_key || '';
  const base = (config.base_url || 'https://api.vidu.cn').replace(/\/$/, '');
  const modelName = model || 'viduq2';
  const dur = Math.min(10, Math.max(1, Math.round(Number(duration) || 5)));
  const ratio = clampToViduAspectRatio(aspect_ratio || '16:9');
  const hasImage = !!(image_url && image_url.trim());
  const resolutionBody = pickViduResolutionParam(resolutionOpt, modelName, hasImage);

  // ?? api.vidu.cn: Token ??????: Bearer ??
  const isOfficialVidu = /api\.vidu\.cn/i.test(base);
  const authHeader = (isOfficialVidu ? 'Token ' : 'Bearer ') + apiKey;

  // ????????? /ent/v2/img2video ?????????
  const defaultEp = hasImage ? '/ent/v2/img2video' : '/ent/v2/text2video';
  let ep = config.endpoint || defaultEp;
  if (!ep.startsWith('/')) ep = '/' + ep;
  const url = base + ep;

  let effectivePrompt = (prompt || '').trim();

  log.info('[Vidu] task prepare', {
    video_gen_id,
    base_url: base,
    endpoint: ep,
    full_url: url,
    mode: hasImage ? 'img2video' : 'text2video',
    model: modelName,
    duration_sec: dur,
    aspect_ratio_effective: ratio,
    aspect_ratio_from_opts: aspect_ratio != null && aspect_ratio !== '' ? aspect_ratio : '(fallback 16:9)',
    resolution_body: resolutionBody,
    official_fields: 'aspect_ratio + resolution (Vidu ent/v2)',
    prompt_chars: effectivePrompt.length,
    has_image_url: hasImage,
    custom_endpoint: !!(config.endpoint && String(config.endpoint).trim()),
  });

  const body = {
    model: modelName,
    prompt: effectivePrompt,
    duration: dur,
    resolution: resolutionBody,
    aspect_ratio: ratio,
    movement_amplitude: 'auto',
    audio: false,
    off_peak: false,
    watermark: false,
  };
  if (!isOfficialVidu) {
    body.aspectRatio = ratio;
  }

  let publicImgUrl = null;
  // ????localhost ? ??????? URL
  if (hasImage) {
    const rawImgUrl = image_url.trim();
    if (/localhost|127\.0\.0\.1/i.test(rawImgUrl)) {
      log.info('[Vidu] ???? localhost???????', { original: rawImgUrl, video_gen_id });
      publicImgUrl = await uploadLocalImageToProxy(storage_local_path, rawImgUrl, log, `vidu_vg${video_gen_id}`);
      if (publicImgUrl) {
        log.info('[Vidu] ????????', { proxy: publicImgUrl, video_gen_id });
      } else if (files_base_url && !/localhost|127\.0\.0\.1/i.test(files_base_url)) {
        publicImgUrl = (files_base_url || '').replace(/\/$/, '') + rawImgUrl.replace(/^https?:\/\/[^/]+/, '');
        log.warn('[Vidu] ????????? files_base_url', { converted: publicImgUrl, video_gen_id });
      } else {
        log.warn('[Vidu] ???????? URL??????', { video_gen_id });
      }
    } else {
      publicImgUrl = rawImgUrl;
    }
    if (publicImgUrl) {
      let imageUrlForVidu = publicImgUrl;
      const dims = await probeViduReferenceImageSize(rawImgUrl, publicImgUrl, storage_local_path, log, video_gen_id);
      const tgtNum = parseViduAspectRatio(ratio);
      const relTol = 0.06;
      const aspectMismatch = !!(dims && tgtNum != null && viduImageAspectMismatchesTarget(dims.width, dims.height, ratio, relTol));
      if (!dims) {
        log.info('[Vidu] aspect check: skipped (could not read image dimensions)', { video_gen_id, target_ratio: ratio });
      } else {
        const imgR = dims.width / dims.height;
        const relDiff = tgtNum != null ? Math.abs(imgR - tgtNum) / Math.max(imgR, tgtNum, 0.01) : null;
        log.info('[Vidu] aspect check', {
          video_gen_id,
          image_px: `${dims.width}x${dims.height}`,
          image_wh_ratio: Number(imgR.toFixed(6)),
          target_ratio_str: ratio,
          target_wh_ratio: tgtNum != null ? Number(tgtNum.toFixed(6)) : null,
          rel_diff: relDiff != null ? Number(relDiff.toFixed(6)) : null,
          tolerance_rel: relTol,
          mismatch: aspectMismatch,
        });
      }

      // img2video's actual frame follows the reference image pixel ratio; relying only on the aspect_ratio field and prompt is unreliable → when ratios differ, generate a padded image and upload it (the original file is unchanged)
      let usedLetterbox = false;
      if (aspectMismatch && viduLetterboxCanvasPixels(ratio)) {
        const srcBuf = await loadViduReferenceImageBuffer(rawImgUrl, publicImgUrl, storage_local_path, log, video_gen_id);
        if (srcBuf) {
          const lbBuf = await letterboxBufferToViduAspect(srcBuf, ratio, log, video_gen_id);
          if (lbBuf) {
            const lbUrl = await uploadToImageProxy(lbBuf, 'image/jpeg', log, `vidu_vg${video_gen_id}_ar`);
            if (lbUrl) {
              imageUrlForVidu = lbUrl;
              usedLetterbox = true;
              log.info('[Vidu] img2video will use letterboxed reference (target aspect)', { video_gen_id, target_ratio: ratio });
            } else {
              log.warn('[Vidu] letterbox upload failed, falling back to original image + prompt hint', { video_gen_id });
            }
          }
        }
      }

      if (aspectMismatch && !usedLetterbox) {
        const suffix = viduMismatchAspectPromptSuffix(ratio);
        const sep = '\n\n';
        let combined = effectivePrompt ? `${effectivePrompt}${sep}${suffix}` : suffix;
        const maxLen = 5000;
        if (combined.length > maxLen) {
          const room = maxLen - suffix.length - sep.length;
          const head = room > 0 && effectivePrompt ? effectivePrompt.slice(0, room) : '';
          combined = head ? `${head}${sep}${suffix}` : suffix.slice(0, maxLen);
        }
        effectivePrompt = combined;
        body.prompt = effectivePrompt;
        log.info('[Vidu] appended framing hint to prompt (mismatch, no letterbox)', {
          video_gen_id,
          image: dims ? `${dims.width}x${dims.height}` : '?',
          target_ratio: ratio,
          prompt_chars_after: effectivePrompt.length,
          suffix_chars: suffix.length,
        });
      } else if (dims && !aspectMismatch) {
        log.info('[Vidu] no letterbox / prompt suffix (reference aspect within tolerance of target)', { video_gen_id });
      } else if (aspectMismatch && usedLetterbox) {
        log.info('[Vidu] letterbox applied; skipping long framing prompt suffix', { video_gen_id });
      }

      body.images = [imageUrlForVidu];
      try {
        const u = new URL(imageUrlForVidu);
        log.info('[Vidu] reference image URL (for API)', {
          video_gen_id,
          host: u.host,
          pathname: u.pathname,
          search: u.search ? '(has query)' : '',
          letterboxed: usedLetterbox,
        });
      } catch (_) {
        log.info('[Vidu] reference image URL (for API, non-URL string)', {
          video_gen_id,
          head: imageUrlForVidu.length > 120 ? imageUrlForVidu.slice(0, 120) + '…' : imageUrlForVidu,
          letterboxed: usedLetterbox,
        });
      }
    } else {
      log.info('[Vidu] no public image URL after resolve; img2video body may be invalid', { video_gen_id, raw_was_localhost: /localhost|127\.0\.0\.1/i.test(image_url.trim()) });
    }
  }

  log.info('[Vidu] Video API request', {
    url, model: modelName, auth: isOfficialVidu ? 'Token' : 'Bearer',
    dur, has_image: !!body.images, video_gen_id,
    aspect_ratio_in_json: body.aspect_ratio,
    prompt_chars_final: (body.prompt || '').length,
  });
  logVideoPostRequest(log, 'Vidu', url, body, video_gen_id, { model: modelName, auth: isOfficialVidu ? 'Token' : 'Bearer' });

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('[Vidu] raw response', {
    status: res.status,
    body_chars: raw.length,
    body_preview: raw.slice(0, 1200),
    video_gen_id,
  });

  if (!res.ok) {
    let errMsg = 'Vidu request failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.message || errJson.err_code || errJson.error?.message || errJson.error;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 200);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    log.error('[Vidu] Video API failed', { status: res.status, body: raw.slice(0, 300), video_gen_id });
    return { error: errMsg };
  }

  let data;
  try { data = JSON.parse(raw); } catch (_) {
    return { error: 'Vidu bad response: ' + raw.slice(0, 200) };
  }

  const taskId = data?.task_id || data?.id;
  if (!taskId) {
    log.error('[Vidu] no task_id in response', { video_gen_id, raw: raw.slice(0, 300) });
    return { error: 'Vidu no task_id returned' };
  }
  log.info('[Vidu] task created', {
    task_id: taskId,
    state: data?.state,
    video_gen_id,
    response_model: data?.model,
    response_aspect_ratio: data?.aspect_ratio,
    response_duration: data?.duration,
    response_resolution: data?.resolution,
    credits: data?.credits,
  });
  return { task_id: taskId, status: data?.state || 'created' };
}

/**
 * Single reference image: prefer public URLs (image host / already an image-host link), fall back to data URLs on failure. Shared by Veo3 and xAI video (same as Kling Omni).
 * @returns {Promise<{ kind: 'url'|'data', value: string }|null>}
 */
async function resolveVeo3ImageForApi(rawImgUrl, storage_local_path, log, video_gen_id) {
  const raw = (rawImgUrl || '').trim();
  if (!raw) return null;
  const tag = `videoref_${video_gen_id || '0'}`;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host.includes('imageproxy.zhongzhuan.chat')) {
      return { kind: 'url', value: raw };
    }
  } catch (_) {
    /* Not an absolute URL */
  }

  if (!raw.startsWith('data:') && storage_local_path) {
    const proxyUrl = await uploadLocalImageToProxy(storage_local_path, raw, log, tag);
    if (proxyUrl) return { kind: 'url', value: proxyUrl };
  }

  if (raw.startsWith('data:')) {
    const m = raw.match(/^data:([\w/+.-]+);base64,(.+)$/is);
    if (m) {
      try {
        const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
        const mt = (m[1] || 'image/jpeg').toLowerCase();
        const mime = mt.includes('png') ? 'image/png' : mt.includes('webp') ? 'image/webp' : 'image/jpeg';
        const proxyUrl = await uploadToImageProxy(buf, mime, log, tag);
        if (proxyUrl) return { kind: 'url', value: proxyUrl };
        log.warn('[Video reference image] data image-host upload failed, falling back to inline data', { video_gen_id });
      } catch (e) {
        log.warn('[Video reference image] data parse failed', { error: e.message, video_gen_id });
      }
    }
    return { kind: 'data', value: raw };
  }

  let relAfterStatic = '';
  if (raw.includes('/static/')) {
    relAfterStatic = (raw.split('/static/')[1] || '').split(/[?#]/)[0].replace(/^\/+/, '');
  }
  if (relAfterStatic && storage_local_path) {
    try {
      let safeRel = relAfterStatic;
      try {
        safeRel = decodeURIComponent(relAfterStatic);
      } catch (_) {
        /* keep */
      }
      const localFile = path.join(storage_local_path, safeRel);
      const resolved = path.resolve(localFile);
      const baseResolved = path.resolve(storage_local_path);
      if (resolved.startsWith(baseResolved)) {
        let buf = null;
        try {
          buf = await fs.promises.readFile(localFile);
        } catch (e) {
          if (!e || e.code !== 'ENOENT') throw e;
        }
        if (buf) {
          const ext = path.extname(localFile).toLowerCase();
          const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[ext] || 'image/jpeg';
          const proxyUrl = await uploadToImageProxy(buf, mime, log, tag);
          if (proxyUrl) return { kind: 'url', value: proxyUrl };
          log.warn('[Video reference image] Local image-host upload failed → base64', { video_gen_id });
          return { kind: 'data', value: `data:${mime};base64,${buf.toString('base64')}` };
        }
      }
    } catch (e) {
      log.warn('[Video reference image] Failed to read the local file', { error: e.message, video_gen_id });
    }
  }

  if (/^https?:\/\//i.test(raw)) {
    try {
      const dlRes = await fetch(raw);
      if (dlRes.ok) {
        const buf = Buffer.from(await dlRes.arrayBuffer());
        const ct = (dlRes.headers.get('content-type') || '').split(';')[0].trim() || 'image/jpeg';
        const mime = ct.startsWith('image/') ? ct : 'image/jpeg';
        const proxyUrl = await uploadToImageProxy(buf, mime, log, tag);
        if (proxyUrl) return { kind: 'url', value: proxyUrl };
        log.warn('[Video reference image] Image-host upload after fetching failed → base64', { video_gen_id });
        return { kind: 'data', value: `data:${mime};base64,${buf.toString('base64')}` };
      }
      log.warn('[Video reference image] fetch returned non-2xx', { status: dlRes.status, url_head: raw.slice(0, 96), video_gen_id });
    } catch (e) {
      log.warn('[Video reference image] fetch failed', { error: e.message, url_head: raw.slice(0, 96), video_gen_id });
    }
    return { kind: 'url', value: raw };
  }

  return { kind: 'url', value: raw };
}

/**
 * Veo3 (api_protocol = 'veo3')
 * body: { model, prompt, enhance_prompt: true, images: [base64 or url] }
 * endpoint default: /v1/video/create
 */
async function callVeo3VideoApi(config, log, opts) {
  const { prompt, model, image_url, storage_local_path, video_gen_id } = opts;

  const base = (config.base_url || '').replace(/\/$/, '');
  let ep = config.endpoint || '/v1/video/create';
  if (!ep.startsWith('/')) ep = '/' + ep;
  const url = base + ep;

  const body = {
    model: model || '',
    prompt: prompt || '',
    enhance_prompt: true,
  };

  const rawImgUrl = (image_url || '').trim();
  if (rawImgUrl) {
    const resolved = await resolveVeo3ImageForApi(rawImgUrl, storage_local_path, log, video_gen_id);
    if (resolved && resolved.value) {
      body.images = [resolved.value];
      log.info('[Video reference image] Veo3 parsed', {
        transport: resolved.kind,
        value_head: String(resolved.value).slice(0, 80),
        video_gen_id,
      });
    }
  }

  log.info('[Veo3] Video API request', {
    url, model,
    has_image: !!body.images,
    prompt_len: (prompt || '').length,
    video_gen_id,
  });
  logVideoPostRequest(log, 'Veo3', url, body, video_gen_id, { model });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('[Veo3] raw response', { status: res.status, raw: raw.slice(0, 1000), video_gen_id });

  if (!res.ok) {
    let errMsg = 'Veo3 request failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try { data = JSON.parse(raw); } catch (e) {
    return { error: 'Veo3 bad response: ' + e.message + ' | raw: ' + raw.slice(0, 200) };
  }

  const directUrl = pickProxyVideoUrl(data);
  if (directUrl) {
    log.info('[Veo3] direct video URL', { video_url: directUrl, video_gen_id });
    return { video_url: directUrl };
  }

  const taskId = data.task_id || data.id || data.request_id || data.data?.task_id || data.data?.id;
  if (taskId) {
    log.info('[Veo3] task ID returned', { task_id: taskId, status: data.status, video_gen_id });
    return { task_id: String(taskId), status: data.status || 'processing' };
  }

  log.error('[Veo3] cannot parse task_id or video_url', { data: JSON.stringify(data).slice(0, 500), video_gen_id });
  return { error: 'Veo3 no task_id or video_url: ' + JSON.stringify(data).slice(0, 300) };
}

/** Agnes Video V2.0: POST /videos JSON, poll GET /videos/{task_id} */
const AGNES_ALLOWED_NUM_FRAMES = [81, 121, 161, 241, 441];
const AGNES_VIDEO_25_RATIO_VALUES = [
  ['21:9', 21 / 9],
  ['16:9', 16 / 9],
  ['4:3', 4 / 3],
  ['1:1', 1],
  ['3:4', 3 / 4],
  ['9:16', 9 / 16],
];

function normalizeAgnesVideo25Duration(duration) {
  const n = Math.round(Number(duration) || 5);
  if (!Number.isFinite(n)) return '5';
  return String(Math.min(12, Math.max(4, n)));
}

function normalizeAgnesVideo25AspectRatio(ratio) {
  const normalized = normalizeAspectRatioForApi(ratio);
  const allowed = new Set(AGNES_VIDEO_25_RATIO_VALUES.map(([label]) => label));
  if (normalized && allowed.has(normalized)) return normalized;
  const raw = String(ratio || '').trim().replace(/\uFF1A/g, ':').replace(/[×xX＊*]/g, ':');
  if (allowed.has(raw)) return raw;
  // 2:3 / 3:2 etc. map to the closest 2.5-supported frame
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (match) {
    const r = Number(match[1]) / Number(match[2]);
    let best = '16:9';
    let bestD = Infinity;
    for (const [label, tr] of AGNES_VIDEO_25_RATIO_VALUES) {
      const d = Math.abs(Math.log(r) - Math.log(tr));
      if (d < bestD) {
        bestD = d;
        best = label;
      }
    }
    return best;
  }
  return '16:9';
}

function normalizeAgnesVideo25Size(model, resolution) {
  if (isAgnesVideo25FlashModel(model)) return '720P';
  const r = String(resolution || '').toUpperCase();
  if (/2K|1080|1440|2160|4K/.test(r)) return '2K';
  return '720P';
}

/**
 * Agnes Video 2.5 / 2.5 Flash: OpenAI Videos-compatible parameters (mode / seconds / size / aspect_ratio)
 */
function buildAgnesVideo25Body({
  model,
  prompt,
  duration,
  aspect_ratio,
  resolution,
  useOmniReference,
  resolvedRefs,
  firstResolved,
  lastResolved,
}) {
  const flash = isAgnesVideo25FlashModel(model);
  const body = {
    model: model || 'agnes-video-2.5-flash',
    prompt: prompt || '',
    seconds: normalizeAgnesVideo25Duration(duration),
    size: normalizeAgnesVideo25Size(model, resolution),
    aspect_ratio: normalizeAgnesVideo25AspectRatio(aspect_ratio),
  };
  const refs = Array.isArray(resolvedRefs) ? resolvedRefs.filter(Boolean) : [];
  if (useOmniReference && refs.length) {
    const maxImages = flash ? 5 : 9;
    body.mode = 'reference';
    body.images = refs.slice(0, maxImages);
    return {
      body,
      strategy: refs.length > 1 ? 'v25_reference' : 'v25_reference_single',
    };
  }
  if (firstResolved || lastResolved) {
    body.mode = 'keyframe';
    if (firstResolved) body.first_frame = firstResolved;
    if (lastResolved && lastResolved !== firstResolved) body.last_frame = lastResolved;
    return { body, strategy: 'v25_keyframe' };
  }
  body.mode = 'text';
  return { body, strategy: 'v25_text' };
}

/** Debug log: for base64 only log the length; keep http(s) URLs complete so reference images can be verified */
function summarizeMediaValueForLog(value) {
  if (value == null) return value;
  const s = String(value);
  if (s.startsWith('data:')) return `(base64, ${s.length} chars)`;
  return s;
}

/** Format the video POST JSON request body for log inspection of reference image / keyframe strategies */
function formatVideoPostBodyForLog(body) {
  if (!body || typeof body !== 'object') return body;
  const clone = JSON.parse(JSON.stringify(body));

  if (Array.isArray(clone.extra_body?.image)) {
    clone.extra_body.image = clone.extra_body.image.map((url, i) => `[${i}] ${summarizeMediaValueForLog(url)}`);
  }
  if (typeof clone.image === 'string') {
    clone.image = summarizeMediaValueForLog(clone.image);
  }
  if (clone.image && typeof clone.image === 'object' && clone.image.url) {
    clone.image = { ...clone.image, url: summarizeMediaValueForLog(clone.image.url) };
  }
  if (typeof clone.first_frame === 'string') {
    clone.first_frame = summarizeMediaValueForLog(clone.first_frame);
  }
  if (typeof clone.last_frame === 'string') {
    clone.last_frame = summarizeMediaValueForLog(clone.last_frame);
  }
  if (Array.isArray(clone.images)) {
    clone.images = clone.images.map((u, i) => `[${i}] ${summarizeMediaValueForLog(u)}`);
  }
  if (Array.isArray(clone.image_list)) {
    clone.image_list = clone.image_list.map((item, i) => {
      const out = { ...item, index: i };
      if (out.url) out.url = summarizeMediaValueForLog(out.url);
      if (out.image) out.image = summarizeMediaValueForLog(out.image);
      if (out.image_url) out.image_url = summarizeMediaValueForLog(out.image_url);
      return out;
    });
  }
  if (Array.isArray(clone.content)) {
    clone.content = clone.content.map((part) => {
      if (part?.type === 'image_url' && part.image_url?.url) {
        return {
          ...part,
          image_url: { ...part.image_url, url: summarizeMediaValueForLog(part.image_url.url) },
        };
      }
      if (part?.image_url && typeof part.image_url === 'string') {
        return { ...part, image_url: summarizeMediaValueForLog(part.image_url) };
      }
      return part;
    });
  }
  return clone;
}

function logVideoPostRequest(log, provider, url, body, video_gen_id, meta = {}) {
  const formatted = formatVideoPostBodyForLog(body);
  log.info(`[${provider}] Video POST summary`, { video_gen_id, url, ...meta });
  log.info(`[${provider}] Video POST request body`, {
    video_gen_id,
    post_body: JSON.stringify(formatted, null, 2),
  });
}

function agnesDimensionsFromAspectRatio(ratio) {
  const map = {
    '16:9': { width: 1152, height: 768 },
    '9:16': { width: 768, height: 1152 },
    '4:3': { width: 1024, height: 768 },
    '3:4': { width: 768, height: 1024 },
    '1:1': { width: 768, height: 768 },
    '21:9': { width: 1344, height: 576 },
  };
  return map[ratio] || map['16:9'];
}

function agnesSnapNumFrames(durationSec, frameRate = 24) {
  const target = Math.round((Number(durationSec) || 5) * frameRate);
  let best = AGNES_ALLOWED_NUM_FRAMES[0];
  for (const v of AGNES_ALLOWED_NUM_FRAMES) {
    if (Math.abs(v - target) < Math.abs(best - target)) best = v;
  }
  return best;
}

/**
 * Agnes video input image strategy (unit-testable):
 * - Top-level image only supports string (the server-side Go struct does not accept an array)
 * - Omni multi-image reference: extra_body.image array, and mode: keyframes is forbidden
 * - Classic first/last frame: extra_body.mode = keyframes + exactly two images
 */
function buildAgnesVideoImagePayload({ useOmniReference, resolvedRefs, firstResolved, lastResolved }) {
  const refs = Array.isArray(resolvedRefs) ? resolvedRefs.filter(Boolean) : [];
  if (useOmniReference && refs.length >= 2) {
    return {
      strategy: 'omni_reference_extra_body',
      extra_body: { image: refs.slice(0, 10) },
    };
  }
  if (useOmniReference && refs.length === 1) {
    return {
      strategy: 'omni_reference_single',
      image: refs[0],
    };
  }
  if (!useOmniReference && firstResolved && lastResolved && firstResolved !== lastResolved) {
    return {
      strategy: 'classic_keyframes',
      extra_body: { mode: 'keyframes', image: [firstResolved, lastResolved] },
    };
  }
  if (firstResolved) {
    return {
      strategy: 'classic_i2v',
      image: firstResolved,
    };
  }
  return { strategy: 'text_only' };
}

async function callAgnesVideoApi(db, config, log, opts) {
  const {
    prompt,
    model,
    duration,
    aspect_ratio,
    resolution,
    image_url,
    first_frame_url,
    last_frame_url,
    reference_urls,
    files_base_url,
    storage_local_path,
    video_gen_id,
  } = opts;

  const base = (config.base_url || 'https://apihub.agnes-ai.com/v1').replace(/\/$/, '');
  let ep = config.endpoint || '/videos';
  if (!ep.startsWith('/')) ep = '/' + ep;
  const url = base + ep;
  const use25 = isAgnesVideo25Model(model);

  const rawRefList = Array.isArray(reference_urls) ? reference_urls.filter(Boolean) : [];
  const resolvedRefs = [];
  const seen = new Set();
  for (let i = 0; i < rawRefList.length; i++) {
    const r = await resolveImageInputForAgnesAsync(
      db,
      rawRefList[i],
      files_base_url,
      storage_local_path,
      log,
      video_gen_id,
      `ref_${i}`
    );
    if (r && !seen.has(r)) {
      seen.add(r);
      resolvedRefs.push(r);
    }
  }

  const rawFirst = (first_frame_url || image_url || '').toString().trim();
  const rawLast = (last_frame_url || '').toString().trim();
  const useOmniReference = rawRefList.length > 0;

  let firstResolved = null;
  let lastResolved = null;
  if (!useOmniReference) {
    firstResolved = rawFirst
      ? await resolveImageInputForAgnesAsync(db, rawFirst, files_base_url, storage_local_path, log, video_gen_id, 'first_frame')
      : null;
    lastResolved = rawLast
      ? await resolveImageInputForAgnesAsync(db, rawLast, files_base_url, storage_local_path, log, video_gen_id, 'last_frame')
      : null;
  }

  if (rawRefList.length > 0 && resolvedRefs.length === 0) {
    return {
      error: 'Agnes video reference images must be public URLs; local image upload to the image host failed (imageproxy.zhongzhuan.chat may be unreachable). Please check the network/proxy, or set storage.base_url to a public address Agnes can access and retry.',
    };
  }

  let body;
  let imageStrategy;
  if (use25) {
    const built = buildAgnesVideo25Body({
      model,
      prompt,
      duration,
      aspect_ratio,
      resolution,
      useOmniReference,
      resolvedRefs,
      firstResolved,
      lastResolved,
    });
    body = built.body;
    imageStrategy = built.strategy;
  } else {
    const frameRate = 24;
    const dims = agnesDimensionsFromAspectRatio(aspect_ratio || '16:9');
    const numFrames = agnesSnapNumFrames(duration, frameRate);
    body = {
      model: model || 'agnes-video-v2.0',
      prompt: prompt || '',
      width: dims.width,
      height: dims.height,
      num_frames: numFrames,
      frame_rate: frameRate,
    };
    const imagePayload = buildAgnesVideoImagePayload({
      useOmniReference,
      resolvedRefs,
      firstResolved,
      lastResolved,
    });
    imageStrategy = imagePayload.strategy;
    if (imagePayload.image != null) body.image = imagePayload.image;
    if (imagePayload.extra_body) body.extra_body = imagePayload.extra_body;
  }

  log.info('[Agnes] Reference image input (before parsing)', {
    video_gen_id,
    use_omni_reference: useOmniReference,
    use_video_25: use25,
    raw_ref_count: rawRefList.length,
    raw_refs: rawRefList.map((u, i) => ({ index: i, url: String(u) })),
    raw_first_frame: rawFirst || null,
    raw_last_frame: rawLast || null,
  });
  log.info('[Agnes] Reference image parse result', {
    video_gen_id,
    resolved_ref_count: resolvedRefs.length,
    resolved_refs: resolvedRefs.map((u, i) => ({ index: i, url: u })),
    first_resolved: firstResolved,
    last_resolved: lastResolved,
    image_strategy: imageStrategy,
  });

  logVideoPostRequest(log, 'Agnes', url, body, video_gen_id, {
    model: body.model,
    use_video_25: use25,
    mode: body.mode || null,
    seconds: body.seconds || null,
    size: body.size || null,
    width: body.width,
    height: body.height,
    num_frames: body.num_frames,
    frame_rate: body.frame_rate,
    duration_sec: duration,
    aspect_ratio: body.aspect_ratio || aspect_ratio || '16:9',
    image_strategy: imageStrategy,
    extra_body_mode: body.extra_body?.mode || null,
    omni_reference: useOmniReference,
    prompt_len: (body.prompt || '').length,
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('[Agnes] raw response', { status: res.status, raw: raw.slice(0, 1000), video_gen_id });

  if (!res.ok) {
    let errMsg = 'Agnes video request failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.detail || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'Agnes response parse failed: ' + e.message + ' | raw: ' + raw.slice(0, 200) };
  }

  const directUrl = extractAgnesVideoUrl(data);
  if (directUrl) {
    log.info('[Agnes] video_url returned directly', { video_url: directUrl, video_gen_id });
    return { video_url: directUrl };
  }

  // Video 2.5 polling must use video_id; V2.0 uses id/task_id
  const taskId = use25
    ? (data.video_id || data.id || data.task_id || data.data?.video_id || data.data?.id || data.data?.task_id)
    : (data.id || data.task_id || data.video_id || data.data?.id || data.data?.task_id);
  if (taskId) {
    log.info('[Agnes] task_id returned', {
      task_id: taskId,
      video_id: data.video_id || null,
      status: data.status,
      video_gen_id,
      use_video_25: use25,
    });
    return { task_id: String(taskId), status: data.status || 'processing' };
  }

  log.error('[Agnes] No task_id or video_url', { data: JSON.stringify(data).slice(0, 500), video_gen_id });
  return { error: 'Agnes did not return a task_id or video_url: ' + JSON.stringify(data).slice(0, 300) };
}

/**
 * Sora (api_protocol = 'sora')
 * Default multipart: model, prompt, seconds, size, input_reference
 * Budget Seedance2 multi-image: JSON + images[] (2.5 at most 30 images, others at most 9, https or data URLs)
 */
async function resolveSoraImageToDataUrl(rawUrl, storage_local_path, log, video_gen_id, index) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;
  if (/localhost|127\.0\.0\.1/i.test(raw) && storage_local_path) {
    try {
      const afterStatic = raw.split('/static/')[1];
      if (afterStatic) {
        const localFile = path.join(storage_local_path, afterStatic.replace(/^\//, ''));
        let buf = null;
        try {
          buf = await fs.promises.readFile(localFile);
        } catch (e) {
          if (!e || e.code !== 'ENOENT') throw e;
        }
        if (buf) {
          const ext = path.extname(localFile).toLowerCase();
          const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
          const mime = mimeMap[ext] || 'image/jpeg';
          return `data:${mime};base64,${buf.toString('base64')}`;
        }
      }
    } catch (e) {
      log.warn('[Sora] Failed to read the local reference image', { index, error: e.message, video_gen_id });
    }
  }
  if (/^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw)) {
    return raw;
  }
  try {
    const dlRes = await fetch(raw);
    if (!dlRes.ok) {
      log.warn('[Sora] Reference image download failed', { index, status: dlRes.status, video_gen_id });
      return null;
    }
    const ct = (dlRes.headers.get('content-type') || '').split(';')[0].trim() || 'image/jpeg';
    const buf = Buffer.from(await dlRes.arrayBuffer());
    return `data:${ct};base64,${buf.toString('base64')}`;
  } catch (e) {
    log.warn('[Sora] Reference image fetch error', { index, error: e.message, video_gen_id });
    return null;
  }
}

async function callSoraVideoApi(config, log, opts) {
  const {
    prompt,
    model,
    duration,
    aspect_ratio,
    image_url,
    reference_urls,
    storage_local_path,
    video_gen_id,
  } = opts;
  const cheapSeedance = isCheapSeedance2Provider(config.provider);

  const base = (config.base_url || '').replace(/\/$/, '');
  let ep = config.endpoint || '/v1/videos';
  if (!ep.startsWith('/')) ep = '/' + ep;
  const url = base + ep;

  const resolvedModel = model || getModelFromConfig(config) || (cheapSeedance ? 'wb-seedance-2-fast' : '');

  // seconds: generic Sora uses 4/8/12; budget Seedance2 follows the model duration tier
  let dur;
  if (cheapSeedance) {
    dur = normalizeCheapSeedance2Duration(duration, resolvedModel);
  } else {
    const rawSec = duration ? Number(duration) : 4;
    dur = rawSec <= 4 ? '4' : rawSec <= 8 ? '8' : '12';
  }

  // aspect_ratio → size
  let size;
  if (cheapSeedance) {
    size = normalizeCheapSeedance2Size(aspect_ratio, resolvedModel);
  } else {
    const sizeMap = {
      '9:16': '720x1280',
      '3:4': '1024x1792',
      '1:1': '720x1280',
      '16:9': '1280x720',
      '4:3': '1280x720',
      '21:9': '1792x1024',
    };
    size = sizeMap[aspect_ratio || ''] || '720x1280';
  }

  // Omni multi-image support: budget Seedance2, or config with supports_universal_omni checked → JSON images[]
  // Seedance 2.5 at most 30 images, other current presets at most 9
  const refList = Array.isArray(reference_urls) ? reference_urls.filter(Boolean).map(String) : [];
  const useOmniMultiImages = configSupportsUniversalOmni(config) && (refList.length > 0 || (image_url || '').trim());
  if (useOmniMultiImages) {
    const maxImages = cheapSeedance ? cheapSeedance2MaxImages(resolvedModel) : 9;
    const rawList = (refList.length > 0 ? refList : [(image_url || '').trim()]).slice(0, maxImages);
    const images = [];
    for (let i = 0; i < rawList.length; i++) {
      const resolved = await resolveSoraImageToDataUrl(rawList[i], storage_local_path, log, video_gen_id, i);
      if (resolved) images.push(resolved);
    }
    const body = {
      model: resolvedModel || (cheapSeedance ? 'wb-seedance-2-fast' : 'sora-2'),
      prompt: prompt || '',
      seconds: cheapSeedance ? (Number(dur) || 10) : dur,
      size,
      ...(images.length ? { images } : {}),
    };
    log.info('[Sora][omni-multi] JSON multi-image submission', {
      url,
      provider: config.provider,
      model: body.model,
      seconds: body.seconds,
      size: body.size,
      image_count: images.length,
      video_gen_id,
    });
    const postHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    };
    const postBody = JSON.stringify(body);
    let res;
    try {
      res = cheapSeedance
        ? await ipv4Request(url, { method: 'POST', headers: postHeaders, body: postBody, timeoutMs: 180000 })
        : await fetch(url, { method: 'POST', headers: postHeaders, body: postBody });
    } catch (e) {
      const msg = formatNetError(e);
      log.error('[Sora][omni-multi] Request failed', { video_gen_id, message: msg, ipv4: !!cheapSeedance });
      return { error: 'Video API connection failed: ' + msg };
    }
    const raw = await res.text();
    log.info('[Sora][omni-multi] raw response', { status: res.status, raw: raw.slice(0, 1000), video_gen_id });
    if (!res.ok) {
      let errMsg = 'Sora multi-image creation failed: ' + res.status;
      try {
        const errJson = JSON.parse(raw);
        const msg = errJson.error?.message || errJson.message || errJson.error;
        if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
      } catch (_) {
        if (raw) errMsg += ' - ' + raw.slice(0, 200);
      }
      return { error: errMsg };
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { error: 'Sora multi-image response is not JSON: ' + e.message + ' | raw: ' + raw.slice(0, 200) };
    }
    const directUrl = pickProxyVideoUrl(data);
    if (directUrl) {
      log.info('[Sora][omni-multi] URL returned directly', { video_url: directUrl, video_gen_id });
      return { video_url: directUrl };
    }
    const taskId = data.id || data.task_id || data.request_id || data.data?.id || data.data?.task_id;
    if (taskId) {
      log.info('[Sora][omni-multi] task_id returned', { task_id: taskId, status: data.status, video_gen_id });
      return { task_id: String(taskId), status: data.status || 'processing' };
    }
    return { error: 'Sora multi-image did not return a task_id or video_url: ' + JSON.stringify(data).slice(0, 300) };
  }

  // ?? ????? Buffer ????????????????????????????????????????????
  let imageBuffer = null;
  let imageMime = 'image/jpeg';
  let imageFilename = 'reference.jpg';
  const rawImgUrl = (image_url || '').trim();

  if (rawImgUrl) {
    if (rawImgUrl.startsWith('data:')) {
      const m = rawImgUrl.match(/^data:([\w/]+);base64,(.+)$/s);
      if (m) {
        imageMime = m[1];
        imageBuffer = Buffer.from(m[2], 'base64');
        const ext = imageMime.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
        imageFilename = `reference.${ext}`;
      } else {
        log.warn('[Sora] ???? base64 ??????', { video_gen_id });
      }
    } else if (/localhost|127\.0\.0\.1/i.test(rawImgUrl)) {
      // localhost URL ? ?????????
      try {
        const afterStatic = rawImgUrl.split('/static/')[1];
        if (afterStatic && storage_local_path) {
          const localFile = path.join(storage_local_path, afterStatic.replace(/^\//, ''));
          let buf = null;
          try {
            buf = await fs.promises.readFile(localFile);
          } catch (e) {
            if (!e || e.code !== 'ENOENT') throw e;
          }
          if (buf) {
            const ext = path.extname(localFile).toLowerCase();
            const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
            imageMime = mimeMap[ext] || 'image/jpeg';
            imageBuffer = buf;
            imageFilename = path.basename(localFile);
            log.info('[Sora] ????????', { file: localFile, size_kb: Math.round(imageBuffer.length / 1024), video_gen_id });
          } else {
            log.warn('[Sora] ??????????', { file: localFile, video_gen_id });
          }
        }
      } catch (e) {
        log.warn('[Sora] ?????????', { error: e.message, video_gen_id });
      }
    } else {
      // ?? URL ? ??
      try {
        const dlRes = await fetch(rawImgUrl);
        if (dlRes.ok) {
          const ct = (dlRes.headers.get('content-type') || '').split(';')[0].trim();
          imageMime = ct || 'image/jpeg';
          imageBuffer = Buffer.from(await dlRes.arrayBuffer());
          const ext = imageMime.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
          imageFilename = `reference.${ext}`;
          log.info('[Sora] ????????', { url: rawImgUrl, size_kb: Math.round(imageBuffer.length / 1024), video_gen_id });
        } else {
          log.warn('[Sora] ?????????', { status: dlRes.status, url: rawImgUrl, video_gen_id });
        }
      } catch (e) {
        log.warn('[Sora] ?????????', { error: e.message, video_gen_id });
      }
    }
  }

  // ?? ???? resize ?? size ???Sora ?????????????????
  if (imageBuffer && sharp) {
    try {
      const [targetW, targetH] = size.split('x').map(Number);
      const meta = await sharp(imageBuffer).metadata();
      if (meta.width !== targetW || meta.height !== targetH) {
        log.info('[Sora] ?????????? resize', {
          from: `${meta.width}x${meta.height}`, to: size, video_gen_id,
        });
        imageBuffer = await sharp(imageBuffer)
          .resize(targetW, targetH, { fit: 'cover', position: 'centre' })
          .jpeg({ quality: 92 })
          .toBuffer();
        imageMime = 'image/jpeg';
        imageFilename = imageFilename.replace(/\.\w+$/, '.jpg');
        log.info('[Sora] ??? resize ??', { size, size_kb: Math.round(imageBuffer.length / 1024), video_gen_id });
      } else {
        log.info('[Sora] ????????', { size, video_gen_id });
      }
    } catch (e) {
      log.warn('[Sora] ??? resize ???????', { error: e.message, video_gen_id });
    }
  }

  // ?? ?? multipart/form-data ?????????????????????????????????????
  const boundary = 'soraform_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

  const textFields = [
    ['model', model || 'sora-2'],
    ['prompt', prompt || ''],
    ['seconds', dur],
    ['size', size],
    ['watermark', 'false'],
    ['private', 'false'],
    ['character_url', ''],
    ['character_timestamps', ''],
    ['metadata', ''],
    ['character_from_task', ''],
    ['character_create', ''],
  ];

  const textPart = textFields
    .map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
    .join('');

  let bodyBuffer;
  if (imageBuffer) {
    const imgHeader = `--${boundary}\r\nContent-Disposition: form-data; name="input_reference"; filename="${imageFilename}"\r\nContent-Type: ${imageMime}\r\n\r\n`;
    bodyBuffer = Buffer.concat([
      Buffer.from(textPart, 'utf-8'),
      Buffer.from(imgHeader, 'utf-8'),
      imageBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'),
    ]);
  } else {
    bodyBuffer = Buffer.concat([
      Buffer.from(textPart, 'utf-8'),
      Buffer.from(`--${boundary}--\r\n`, 'utf-8'),
    ]);
  }

  log.info('[Sora] Video API request', {
    url, model, size, seconds: dur,
    has_image: !!imageBuffer, image_file: imageBuffer ? imageFilename : null,
    video_gen_id,
  });
  log.info('[Sora] Video POST request body (multipart)', {
    video_gen_id,
    post_body: JSON.stringify({
      model,
      prompt,
      seconds: dur,
      size,
      input_reference: imageBuffer ? { filename: imageFilename, mime: imageMime, bytes: imageBuffer.length } : null,
    }, null, 2),
  });

  const postHeaders = {
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
    Authorization: 'Bearer ' + (config.api_key || ''),
  };
  let res;
  try {
    res = cheapSeedance
      ? await ipv4Request(url, { method: 'POST', headers: postHeaders, body: bodyBuffer, timeoutMs: 180000 })
      : await fetch(url, { method: 'POST', headers: postHeaders, body: bodyBuffer });
  } catch (e) {
    const msg = formatNetError(e);
    log.error('[Sora] Request failed', { video_gen_id, message: msg, ipv4: !!cheapSeedance });
    return { error: 'Video API connection failed: ' + msg };
  }
  const raw = await res.text();
  log.info('[Sora] raw response', { status: res.status, raw: raw.slice(0, 1000), video_gen_id });

  if (!res.ok) {
    let errMsg = 'Sora ????????: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try { data = JSON.parse(raw); } catch (e) {
    return { error: 'Sora ??????: ' + e.message + ' | raw: ' + raw.slice(0, 200) };
  }

  // ?????? URL (including relay result_url)
  const directUrl = pickProxyVideoUrl(data);
  if (directUrl) {
    log.info('[Sora] ?????? URL', { video_url: directUrl, video_gen_id });
    return { video_url: directUrl };
  }

  // ???? ID
  const taskId = data.id || data.task_id || data.request_id || data.data?.id || data.data?.task_id;
  if (taskId) {
    log.info('[Sora] ???? ID', { task_id: taskId, status: data.status, video_gen_id });
    return { task_id: String(taskId), status: data.status || 'processing' };
  }

  log.error('[Sora] ???? task_id ? video_url', { data: JSON.stringify(data).slice(0, 500), video_gen_id });
  return { error: 'Sora ??? task_id ? video_url???: ' + JSON.stringify(data).slice(0, 300) };
}

function isJimengFreeApiSeedanceModel(model) {
  const m = String(model || '').toLowerCase();
  return m.includes('seedance');
}

/**
 * Reference image URL → Buffer (multipart), for the user's self-hosted Jimeng free API
 */
async function resolveJimengApiImageBuffer(rawUrl, files_base_url, storage_local_path, log, video_gen_id, index) {
  const raw = (rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) {
    const m = /^data:([^;]+);base64,(.+)$/i.exec(raw.replace(/\s/g, ''));
    if (m) {
      const mime = (m[1] || '').toLowerCase();
      const buf = Buffer.from(m[2], 'base64');
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      return { buffer: buf, filename: 'ref_' + index + '.' + ext };
    }
    return null;
  }
  if (/localhost|127\.0\.0\.1/i.test(raw) && storage_local_path) {
    const baseUrl = (files_base_url || '').replace(/\/$/, '');
    const afterStatic = raw.split('/static/')[1] || (baseUrl ? raw.replace(baseUrl + '/', '').replace(baseUrl, '') : null);
    const relPath = afterStatic ? afterStatic.replace(/^\//, '') : null;
    if (relPath) {
      const filePath = path.join(storage_local_path, relPath);
      try {
        const buf = await fs.promises.readFile(filePath);
        return { buffer: buf, filename: path.basename(filePath) || 'ref_' + index + '.jpg' };
      } catch (e) {
        if (e && e.code !== 'ENOENT') {
          log.warn('[JimengAI] Failed to read the local reference image', { error: e.message, video_gen_id, index });
        }
      }
    }
  }
  if (raw.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(raw)) {
    try {
      const buf = await fs.promises.readFile(raw);
      return { buffer: buf, filename: path.basename(raw) || 'ref_' + index + '.jpg' };
    } catch (_) {}
  }
  const isPublicHttp = /^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw);
  if (isPublicHttp) {
    const res = await fetch(raw);
    if (!res.ok) throw new Error('Failed to fetch the reference image, HTTP ' + res.status);
    const ab = await res.arrayBuffer();
    return { buffer: Buffer.from(ab), filename: 'ref_' + index + '.jpg' };
  }
  if (storage_local_path) {
    const proxyUrl = await uploadLocalImageToProxy(storage_local_path, raw, log, 'jimeng_ai_vg' + video_gen_id + '_' + index);
    if (proxyUrl) {
      const res = await fetch(proxyUrl);
      if (!res.ok) throw new Error('Failed to fetch the image-host reference image, HTTP ' + res.status);
      const ab = await res.arrayBuffer();
      return { buffer: Buffer.from(ab), filename: 'ref_' + index + '.jpg' };
    }
  }
  return null;
}

/**
 * User self-hosted jimeng-free-api-all: POST /v1/videos/generations (multipart or JSON)
 * @returns {Promise<{ video_url?: string, error?: string }>}
 */
async function callJimengAiApiVideo(config, log, opts) {
  const base = (config.base_url || '').toString().replace(/\/$/, '').trim();
  if (!base) {
    return { error: 'Jimeng AI API base URL is not configured (please fill in your self-hosted service address, e.g. http://127.0.0.1:8000)' };
  }
  let apiKey = (config.api_key || '').trim();
  if (/^bearer\s+/i.test(apiKey)) apiKey = apiKey.replace(/^bearer\s+/i, '').trim();
  if (!apiKey) {
    return { error: 'Jimeng AI API session is not configured (fill in the API Key field; separate multiple values with English commas)' };
  }

  const model = getModelFromConfig(config, opts.model);
  const seedance = isJimengFreeApiSeedanceModel(model);
  let ratio = (opts.aspect_ratio || '16:9').toString().trim().replace(/\uFF1A/g, ':');
  let dur = opts.duration != null ? Number(opts.duration) : seedance ? 4 : 5;
  if (!Number.isFinite(dur) || dur < 1) dur = seedance ? 4 : 5;
  if (seedance) {
    if (dur === 5) dur = 4;
    dur = Math.min(15, Math.max(4, Math.round(dur)));
    if (ratio === '1:1') ratio = '4:3';
  } else {
    dur = dur <= 7 ? 5 : 10;
  }

  const resolution = (opts.resolution || '720p').toString().trim() || '720p';
  const pathSuffix = (config.endpoint || '/v1/videos/generations').toString().trim();
  const apiPath = pathSuffix.startsWith('/') ? pathSuffix : '/' + pathSuffix;
  const url = base + apiPath;
  const video_gen_id = opts.video_gen_id;

  const urlList = [];
  const refs = Array.isArray(opts.reference_urls) ? opts.reference_urls.filter(Boolean) : [];
  for (const u of refs) urlList.push(String(u).trim());
  if (opts.image_url && String(opts.image_url).trim()) urlList.push(String(opts.image_url).trim());
  if (opts.first_frame_url && String(opts.first_frame_url).trim()) urlList.push(String(opts.first_frame_url).trim());
  if (opts.last_frame_url && String(opts.last_frame_url).trim()) urlList.push(String(opts.last_frame_url).trim());
  const seen = new Set();
  const orderedUrls = [];
  for (const u of urlList) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    orderedUrls.push(u);
  }

  const fileParts = [];
  for (let i = 0; i < orderedUrls.length; i++) {
    try {
      const part = await resolveJimengApiImageBuffer(
        orderedUrls[i],
        opts.files_base_url,
        opts.storage_local_path,
        log,
        video_gen_id,
        i
      );
      if (part && part.buffer && part.buffer.length) fileParts.push(part);
    } catch (e) {
      log.warn('[JimengAI] Failed to parse the reference image', { video_gen_id, index: i, message: e.message });
    }
  }

  if (seedance && fileParts.length === 0) {
    return { error: 'Jimeng Seedance needs at least one reference image (please set a storyboard reference image or image_url)' };
  }

  const prompt = (opts.prompt || '').toString();
  const headers = { Authorization: 'Bearer ' + apiKey };
  let fetchOpts = { method: 'POST', headers };

  const longWaitMs = 10 * 60 * 1000;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    fetchOpts.signal = AbortSignal.timeout(longWaitMs);
  }

  if (fileParts.length > 0) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('ratio', ratio);
    form.append('duration', String(dur));
    form.append('resolution', resolution);
    for (const { buffer, filename } of fileParts) {
      const blob = new Blob([buffer]);
      form.append('files', blob, filename || 'image.jpg');
    }
    fetchOpts.body = form;
    log.info('[JimengAI] multipart submission', {
      video_gen_id,
      url,
      model,
      ratio,
      duration: dur,
      resolution,
      file_count: fileParts.length,
    });
  } else {
    fetchOpts.headers = { ...headers, 'Content-Type': 'application/json' };
    fetchOpts.body = JSON.stringify({
      model,
      prompt,
      ratio,
      duration: dur,
      resolution,
    });
    log.info('[JimengAI] JSON submission (no reference image)', { video_gen_id, url, model, ratio, duration: dur, resolution });
  }

  let res;
  try {
    res = await fetch(url, fetchOpts);
  } catch (e) {
    const msg = e.name === 'AbortError' || e.name === 'TimeoutError' ? 'Request timed out (video generation is slow, please retry later)' : e.message;
    log.error('[JimengAI] Request failed', { video_gen_id, message: e.message });
    return { error: 'Jimeng AI API request failed: ' + msg };
  }

  const raw = await res.text();
  log.info('[JimengAI] Response', { video_gen_id, status: res.status, raw_head: raw.slice(0, 800) });
  let data;
  try {
    data = JSON.parse(raw);
  } catch (_) {
    return { error: 'Jimeng AI API non-JSON response (' + res.status + '): ' + raw.slice(0, 300) };
  }

  if (!res.ok) {
    const errMsg =
      data?.error?.message ||
      data?.error ||
      data?.errmsg ||
      data?.message ||
      raw.slice(0, 400);
    return { error: 'Jimeng AI API ' + res.status + ': ' + (typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)) };
  }

  const videoUrl = data?.data?.[0]?.url || data?.data?.[0]?.video_url;
  if (videoUrl) {
    log.info('[JimengAI] Got the video URL', { video_gen_id, video_url_head: String(videoUrl).slice(0, 96) });
    return { video_url: String(videoUrl) };
  }

  return { error: 'Jimeng AI API did not return data[0].url: ' + JSON.stringify(data).slice(0, 400) };
}

function resolveXaiVideoResolution(resolution) {
  const s = String(resolution || '').toLowerCase();
  if (s.includes('1080') || s.includes('1920')) return '1080p';
  if (s.includes('960') || s.includes('1556')) return '960p';
  if (s.includes('480') || s.includes('848')) return '480p';
  if (s.includes('720') || s.includes('1280')) return '720p';
  return '720p';
}

/** Relay grok-video-3 etc.: size is "720P" / "480P" (capital P) */
function formatGrokVideo3Size(resolution) {
  const s = resolveXaiVideoResolution(resolution);
  if (s === '480p') return '480P';
  return '720P';
}

/**
 * Official api.x.ai / grok-imagine: size only allows
 * 848x480 | 1556x960 | 1280x720 | 1920x1080
 *(the aspect ratio is still controlled by aspect_ratio; here it maps by clarity tier)
 */
function formatXaiOfficialSize(resolution) {
  const tier = resolveXaiVideoResolution(resolution);
  if (tier === '480p') return '848x480';
  if (tier === '960p') return '1556x960';
  if (tier === '1080p') return '1920x1080';
  return '1280x720';
}

function isOfficialXaiHost(config) {
  return /api\.x\.ai/i.test(String(config?.base_url || ''));
}

/** Official Imagine or direct api.x.ai: must use WxH, cannot pass 480P */
function usesXaiOfficialPixelSize(config, modelName) {
  const m = String(modelName || '').toLowerCase();
  if (/grok-imagine/.test(m)) return true;
  return isOfficialXaiHost(config);
}

function clampXaiDuration(d) {
  const n = Math.round(Number(d));
  if (!Number.isFinite(n) || n < 1) return 8;
  return Math.min(15, Math.max(1, n));
}

/**
 * Relay grok-video-*: images[] + size (480P/720P).
 * Official grok-imagine-* does not go through this branch (even if the name contains video).
 */
function isXaiGrokVideoStyleModel(modelName) {
  const m = String(modelName || '').toLowerCase();
  if (/grok-imagine/.test(m)) return false;
  return /grok/.test(m) && /video/.test(m);
}

/** Deduplicate and merge the main image + reference_urls into a public URL string array */
function mergeXaiVideoImageUrls(imageUrlForApi, resolvedRefStrings, max = 10) {
  const images = [];
  if (imageUrlForApi) images.push(imageUrlForApi);
  for (const s of resolvedRefStrings) {
    if (s && !images.includes(s)) images.push(s);
  }
  return images.slice(0, max);
}

/**
 * xAI video (two official sets):
 * - Relay grok-video-*: images[] + size (480P/720P).
 * - Official grok-imagine-* / api.x.ai: image.url + size (WxH, e.g. 848x480/1280x720); 480P is forbidden.
 */
async function callXaiVideoApi(config, log, opts) {
  const {
    prompt,
    model,
    duration,
    aspect_ratio,
    resolution,
    image_url,
    reference_urls,
    files_base_url,
    storage_local_path,
    video_gen_id,
  } = opts;

  const base = (config.base_url || 'https://api.x.ai').replace(/\/$/, '');
  let ep = config.endpoint || '/v1/videos/generations';
  if (!ep.startsWith('/')) ep = '/' + ep;
  const url = base + ep;

  const ratio = normalizeAspectRatioForApi(aspect_ratio) || '16:9';
  const dur = clampXaiDuration(duration != null ? duration : 8);
  const reso = resolveXaiVideoResolution(resolution);
  const modelName = model || 'grok-imagine-video';
  const useGrokVideoImages = isXaiGrokVideoStyleModel(modelName);
  const officialPixelSize = usesXaiOfficialPixelSize(config, modelName);
  const sizeValue = officialPixelSize
    ? formatXaiOfficialSize(resolution)
    : formatGrokVideo3Size(resolution);

  let imageUrlForApi = '';
  const rawMain = (image_url || '').trim();
  if (rawMain) {
    const resolved = await resolveVeo3ImageForApi(rawMain, storage_local_path, log, String(video_gen_id || ''));
    if (resolved?.value) {
      imageUrlForApi = resolved.value;
      log.info('[xAI video] Reference images parsed', {
        transport: resolved.kind,
        value_head: String(resolved.value).slice(0, 88),
        video_gen_id,
      });
    }
  }

  const resolvedRefStrings = [];
  if (Array.isArray(reference_urls) && reference_urls.length > 0) {
    for (let i = 0; i < reference_urls.length; i++) {
      const u = reference_urls[i] && String(reference_urls[i]).trim();
      if (!u) continue;
      const r = await resolveVeo3ImageForApi(u, storage_local_path, log, `${video_gen_id || 0}_r${i}`);
      if (r?.value) resolvedRefStrings.push(r.value);
    }
  }

  const mergedImages = mergeXaiVideoImageUrls(imageUrlForApi, resolvedRefStrings);

  let body;
  let logExtra = {};

  if (useGrokVideoImages) {
    body = {
      model: modelName,
      prompt: prompt || '',
      aspect_ratio: ratio,
      size: sizeValue,
      duration: dur,
    };
    if (mergedImages.length) body.images = mergedImages;
    logExtra = {
      body_shape: 'grok-video',
      images_count: body.images?.length || 0,
      size: body.size,
    };
  } else {
    body = {
      model: modelName,
      prompt: prompt || '',
      duration: dur,
      aspect_ratio: ratio,
      // Official endpoints only accept WxH size; the resolution field no longer passes 480p, to avoid the gateway wrongly mapping it to an illegal size
      size: sizeValue,
    };
    if (!officialPixelSize) body.resolution = reso;
    if (imageUrlForApi) {
      body.image = { url: imageUrlForApi };
      const extraRefs = mergedImages.filter((u) => u !== imageUrlForApi);
      if (extraRefs.length > 0) {
        body.reference_images = extraRefs.map((u) => ({ url: u }));
      }
    } else if (mergedImages.length > 0) {
      body.reference_images = mergedImages.map((u) => ({ url: u }));
    }
    logExtra = {
      body_shape: 'grok-imagine',
      has_image: !!body.image,
      ref_count: body.reference_images?.length || 0,
      total_unique_images: mergedImages.length,
      size: body.size,
    };
  }

  const first = mergedImages[0] || '';
  const mainTransport =
    first && String(first).startsWith('data:') ? 'data_url' : first ? 'http_url' : 'none';

  log.info('[xAI video] Submitted', {
    video_gen_id,
    url,
    model: body.model,
    aspect_ratio: ratio,
    duration: body.duration != null ? body.duration : dur,
    resolution: body.resolution != null ? body.resolution : undefined,
    image_transport: mainTransport,
    ...logExtra,
    images: body.images,
    image_url_head: body.image?.url ? String(body.image.url).slice(0, 100) : null,
    reference_images_heads: Array.isArray(body.reference_images)
      ? body.reference_images.map((r) => String(r?.url || '').slice(0, 100))
      : undefined,
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('[xAI video] Response', { video_gen_id, status: res.status, head: raw.slice(0, 500) });

  if (!res.ok) {
    let errMsg = 'xAI video request failed: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + String(msg).slice(0, 220);
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'xAI response is not JSON: ' + raw.slice(0, 200) };
  }

  const direct = pickProxyVideoUrl(data);
  if (direct) {
    log.info('[xAI video] URL returned synchronously', { video_gen_id });
    return { video_url: direct };
  }

  const reqId = data.request_id || data.task_id || data.id;
  if (reqId) {
    log.info('[xAI video] Async task', { video_gen_id, request_id: reqId });
    return { task_id: String(reqId), status: 'submitted' };
  }

  return { error: 'xAI did not return a request_id or video URL: ' + JSON.stringify(data).slice(0, 300) };
}

const VIDEO_PROTOCOLS_SUPPORT_SD2_ASSET_SCHEME = new Set([
  'volcengine_omni',
  'volcengine',
  'dashscope',
  'kling_omni',
  'kling',
]);

function parseJsonColumnForVideo(v) {
  if (v == null || v === '') return null;
  try {
    return typeof v === 'string' ? JSON.parse(v) : v;
  } catch (_) {
    return null;
  }
}

function normalizeMaterialHubAssetUrlForVideo(assetUrlOrId) {
  const s = String(assetUrlOrId || '').trim();
  if (!s) return null;
  if (s.startsWith('asset://')) return s;
  if (s.startsWith('asset-')) return `asset://${s}`;
  return `asset://${s.replace(/^\/+/, '')}`;
}

function normalizeStorageRelativePath(p) {
  let s = String(p || '').trim().replace(/^[/\\]+/, '').split('?')[0];
  s = s.replace(/\\/g, '/').replace(/\/+$/, '');
  return s;
}

function storageRelativeFromPublicUrl(urlStr) {
  const s = String(urlStr || '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    let p = u.pathname || '';
    const marker = '/static/';
    const idx = p.toLowerCase().indexOf(marker);
    if (idx >= 0) p = p.slice(idx + marker.length);
    else p = p.replace(/^\/+/, '');
    return normalizeStorageRelativePath(decodeURIComponent(p));
  } catch (_) {
    return '';
  }
}

function buildSd2ActiveAssetUrlLookup(db, dramaId) {
  const urlToAsset = new Map();
  const relPathToAsset = new Map();
  if (!db || !dramaId) return { urlToAsset, relPathToAsset };
  let rows = [];
  try {
    rows = db.prepare(
      'SELECT image_url, local_path, seedance2_asset FROM characters WHERE drama_id = ? AND deleted_at IS NULL'
    ).all(Number(dramaId));
  } catch (_) {
    return { urlToAsset, relPathToAsset };
  }
  for (const row of rows) {
    const asset = parseJsonColumnForVideo(row.seedance2_asset);
    if (!asset || String(asset.status || '').toLowerCase() !== 'active') continue;
    const uri = normalizeMaterialHubAssetUrlForVideo(asset.hub_asset_id || asset.asset_url);
    if (!uri) continue;
    const certImg = String(asset.certified_image_url || '').trim();
    const certLp = normalizeStorageRelativePath(asset.certified_local_path || '');
    if (certImg) {
      urlToAsset.set(certImg, uri);
      urlToAsset.set(certImg.split('?')[0], uri);
    }
    if (certLp) relPathToAsset.set(certLp, uri);
    const img = String(row.image_url || '').trim();
    if (img) {
      urlToAsset.set(img, uri);
      urlToAsset.set(img.split('?')[0], uri);
    }
    const lp = normalizeStorageRelativePath(row.local_path || '');
    if (lp) relPathToAsset.set(lp, uri);
  }
  return { urlToAsset, relPathToAsset };
}

function rewriteOneImageUrlForSd2(original, lookup) {
  const s = String(original || '').trim();
  if (!s || s.startsWith('asset://') || s.startsWith('data:')) return { next: s, changed: false };
  const tries = [s, s.split('?')[0]];
  for (const t of tries) {
    if (lookup.urlToAsset.has(t)) return { next: lookup.urlToAsset.get(t), changed: true };
  }
  const rel = storageRelativeFromPublicUrl(s);
  if (rel && lookup.relPathToAsset.has(rel)) {
    return { next: lookup.relPathToAsset.get(rel), changed: true };
  }
  return { next: s, changed: false };
}

/**
 * Collect all active Seedance 2.0 character voice references in the drama
 * @returns {Map<number, string>} charId -> publicUrl
 */
function collectActiveCharacterVoiceRefs(db, dramaId) {
  const map = new Map();
  if (!db || !dramaId) return map;
  try {
    const rows = db.prepare(
      'SELECT id, seedance2_voice_asset FROM characters WHERE drama_id = ? AND deleted_at IS NULL'
    ).all(Number(dramaId));
    for (const row of rows) {
      const asset = parseJsonColumnForVideo(row.seedance2_voice_asset);
      if (!asset || String(asset.status || '').toLowerCase() !== 'active') continue;
      const url = String(asset.url || '').trim();
      if (url) map.set(Number(row.id), url);
    }
  } catch (_) {}
  return map;
}

function applySeedance2CertifiedAssetUrlsToVideoOpts(db, log, opts) {
  const out = { ...opts };
  const lookup = buildSd2ActiveAssetUrlLookup(db, opts.drama_id);
  if (lookup.urlToAsset.size === 0 && lookup.relPathToAsset.size === 0) return out;
  const changes = [];
  const patch = (field, val) => {
    const r = rewriteOneImageUrlForSd2(val, lookup);
    if (r.changed) changes.push(field);
    return r.next;
  };
  if (opts.image_url != null) out.image_url = patch('image_url', opts.image_url);
  if (opts.first_frame_url != null) out.first_frame_url = patch('first_frame_url', opts.first_frame_url);
  if (opts.last_frame_url != null) out.last_frame_url = patch('last_frame_url', opts.last_frame_url);
  if (Array.isArray(opts.reference_urls)) {
    out.reference_urls = opts.reference_urls.map((u, i) => patch(`reference_urls[${i}]`, u));
  }
  if (changes.length && log?.info) {
    log.info('[Video][SD2] Replaced the auth image with an asset reference', {
      video_gen_id: opts.video_gen_id,
      drama_id: opts.drama_id,
      changed_fields: changes,
    });
  }
  return out;
}

/**
 * Volcano classic Seedance (non-omni) path: convert local images to base64 (or pass public URLs directly).
 * Also supports the first_frame / last_frame fields, plus falling back to image_url.
 */
async function resolveVolcClassicImage(rawUrl, files_base_url, storage_local_path, log, video_gen_id, roleHint) {
  let u = String(rawUrl || '').trim();
  if (!u) return null;
  if (u.startsWith('data:') || u.startsWith('asset://')) return u;

  // Already a public https URL without localhost: return directly
  if (/^https?:\/\//i.test(u) && !/localhost|127\.0\.0\.1/i.test(u)) return u;

  const fb = (files_base_url || '').replace(/\/$/, '');
  const baseIndicatesLocal = fb && /localhost|127\.0\.0\.1/i.test(fb);
  const urlIndicatesLocal = /localhost|127\.0\.0\.1/i.test(u);

  if ((baseIndicatesLocal || urlIndicatesLocal) && storage_local_path) {
    let rel = null;
    const marker = '/static/';
    const idx = u.toLowerCase().indexOf(marker);
    if (idx >= 0) {
      rel = u.slice(idx + marker.length).replace(/^\//, '').split('?')[0];
    } else if (fb) {
      rel = u.replace(fb + '/', '').replace(fb, '').replace(/^\//, '').split('?')[0];
    } else if (!/^https?:\/\//i.test(u)) {
      // Pure relative path (from the local_path fallback)
      rel = u.replace(/^\//, '').split('?')[0];
    }
    if (rel) {
      const filePath = path.join(storage_local_path, rel);
      try {
        const buf = await fs.promises.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' }[ext] || 'image/png';
        const b64 = 'data:' + mime + ';base64,' + buf.toString('base64');
        if (log && log.info) {
          log.info('[Volc] Local first/last frame converted to base64 and submitted', { video_gen_id, role: roleHint, rel: rel.slice(0, 80) });
        }
        return b64;
      } catch (_) {}
    }
  }
  // Fallback: return the original value (relays or public URLs will handle it)
  return u;
}

/** MiniMax China/overseas root domains: strip the trailing /v1 /v2 to make assembling V2 paths easier */
function getMinimaxApiRoot(baseUrl) {
  let root = String(baseUrl || 'https://api.minimaxi.com').trim().replace(/\/$/, '');
  for (const suf of ['/v2', '/v1']) {
    if (root.toLowerCase().endsWith(suf)) {
      root = root.slice(0, -suf.length).replace(/\/$/, '');
      break;
    }
  }
  return root || 'https://api.minimaxi.com';
}

function normalizeMinimaxH3Duration(duration) {
  const n = Math.round(Number(duration));
  const safe = Number.isFinite(n) && n > 0 ? n : 5;
  return Math.min(15, Math.max(4, safe));
}

function normalizeMinimaxH3Resolution(resolution) {
  const s = String(resolution || '').trim().toLowerCase();
  if (!s) return '768P';
  if (s === '2k' || s.includes('2k') || s.includes('1080') || s === '1080p') return '2K';
  if (s.includes('768') || s === '768p') return '768P';
  return '768P';
}

function buildMinimaxH3CreateUrl(config) {
  const root = getMinimaxApiRoot(config.base_url);
  let ep = (config.endpoint || '/v2/video_generation').toString().trim();
  if (!ep.startsWith('/')) ep = '/' + ep;
  // If the user mistakenly configured the old Hailuo /video_generation, correct it to V2 under the H3 protocol
  if (/^\/video_generation\/?$/i.test(ep) || /^\/v1\/video_generation\/?$/i.test(ep)) {
    ep = '/v2/video_generation';
  }
  return root + ep;
}

function buildMinimaxH3PollUrl(config, taskId) {
  const root = getMinimaxApiRoot(config.base_url);
  const id = String(taskId || '').trim();
  let ep = (config.query_endpoint || '/v2/query/video_generation/{taskId}').toString().trim();
  if (!ep.startsWith('/')) ep = '/' + ep;
  if (/query\/video_generation\?task_id=/i.test(ep) || /^\/v1\/query\//i.test(ep)) {
    ep = '/v2/query/video_generation/{taskId}';
  }
  ep = ep
    .replace(/\{taskId\}/gi, encodeURIComponent(id))
    .replace(/\{task_id\}/gi, encodeURIComponent(id))
    .replace(/\{id\}/gi, encodeURIComponent(id));
  // Compatible with configs that only write a directory: /v2/query/video_generation → append /{taskId}
  if (/\/v2\/query\/video_generation\/?$/i.test(ep) && id) {
    ep = ep.replace(/\/?$/, '/') + encodeURIComponent(id);
  }
  return root + ep;
}

function extractMinimaxH3VideoUrl(data) {
  if (!data || typeof data !== 'object') return null;
  const task = data.task && typeof data.task === 'object' ? data.task : data;
  const content = task.content && typeof task.content === 'object' ? task.content : null;
  return (
    coerceHttpVideoUrl(content?.url) ||
    coerceHttpVideoUrl(task.video_url) ||
    coerceHttpVideoUrl(task.url) ||
    pickProxyVideoUrl(data) ||
    null
  );
}

function extractMinimaxH3TaskStatus(data) {
  if (!data || typeof data !== 'object') return '';
  const task = data.task && typeof data.task === 'object' ? data.task : data;
  const s = task.status || task.state || data.status;
  return s != null ? String(s).trim().toLowerCase() : '';
}

/**
 * MiniMax-H3: POST /v2/video_generation (content[] multimodal), poll GET /v2/query/video_generation/{task_id}
 * @returns {Promise<{ task_id?: string, video_url?: string, error?: string }>}
 */
async function callMinimaxH3VideoApi(config, log, opts) {
  const {
    prompt,
    model,
    duration,
    aspect_ratio,
    resolution,
    image_url,
    first_frame_url,
    last_frame_url,
    reference_urls,
    files_base_url,
    storage_local_path,
    video_gen_id,
  } = opts || {};
  const url = buildMinimaxH3CreateUrl(config);
  const finalModel = isMinimaxH3Model(model) ? 'MiniMax-H3' : model || 'MiniMax-H3';
  const dur = normalizeMinimaxH3Duration(duration);
  const res = normalizeMinimaxH3Resolution(resolution);
  const ratio = normalizeAspectRatioForApi(aspect_ratio) || String(aspect_ratio || '16:9').trim() || '16:9';

  const content = [{ type: 'text', text: String(prompt || '').trim() || 'cinematic scene' }];

  const rawFirst = (first_frame_url || image_url || '').toString().trim();
  const rawLast = (last_frame_url || '').toString().trim();
  const firstForApi = await resolveVolcClassicImage(
    rawFirst,
    files_base_url,
    storage_local_path,
    log,
    video_gen_id,
    'first_frame'
  );
  let lastForApi = null;
  if (rawLast) {
    lastForApi = await resolveVolcClassicImage(rawLast, files_base_url, storage_local_path, log, video_gen_id, 'last_frame');
  }
  if (firstForApi && lastForApi && firstForApi === lastForApi) lastForApi = null;

  const refs = Array.isArray(reference_urls) ? reference_urls.filter(Boolean).map(String) : [];
  const useFirstLast = !!(firstForApi || lastForApi);

  if (useFirstLast) {
    if (firstForApi) {
      content.push({ type: 'image_url', image_url: { url: firstForApi }, role: 'first_frame' });
    }
    if (lastForApi) {
      content.push({ type: 'image_url', image_url: { url: lastForApi }, role: 'last_frame' });
    }
  } else if (refs.length) {
    for (let i = 0; i < Math.min(refs.length, 9); i++) {
      const refUrl = await resolveVolcClassicImage(
        refs[i],
        files_base_url,
        storage_local_path,
        log,
        video_gen_id,
        `reference_${i}`
      );
      if (refUrl) {
        content.push({ type: 'image_url', image_url: { url: refUrl }, role: 'reference_image' });
      }
    }
  }

  const body = {
    model: finalModel,
    content,
    duration: dur,
    resolution: res,
  };
  // For text-to-video, ratio is required and cannot be adaptive; with images the official examples may omit it or use adaptive
  if (!useFirstLast && !refs.length) {
    body.ratio = ratio === 'adaptive' ? '16:9' : ratio;
  } else if (useFirstLast) {
    body.ratio = 'adaptive';
  }

  logVideoPostRequest(log, 'MiniMaxH3', url, body, video_gen_id, {
    model: finalModel,
    has_first_frame: !!firstForApi,
    has_last_frame: !!lastForApi,
    reference_count: useFirstLast ? 0 : Math.min(refs.length, 9),
  });

  const resHttp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await resHttp.text();
  log.info('[MiniMaxH3] raw response', { video_gen_id, status: resHttp.status, raw: raw.slice(0, 1000) });
  if (!resHttp.ok) {
    let errMsg = 'MiniMax H3 request failed: ' + resHttp.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.base_resp?.status_msg;
      if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
    } catch (_) {
      if (raw) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: 'MiniMax H3 response is not JSON: ' + e.message };
  }
  const taskId = data.task_id || data.task?.id || data.id || data.data?.task_id;
  const directUrl = extractMinimaxH3VideoUrl(data);
  if (directUrl) {
    log.info('[MiniMaxH3] video_url returned directly', { video_gen_id, video_url: directUrl });
    return { video_url: directUrl };
  }
  if (taskId) {
    log.info('[MiniMaxH3] task_id returned', { video_gen_id, task_id: taskId });
    return { task_id: String(taskId), status: 'processing' };
  }
  return { error: 'MiniMax H3 did not return a task_id: ' + JSON.stringify(data).slice(0, 300) };
}

/**
 * ?????? API?ChatFire/?? ? ?????
 * @returns {Promise<{ task_id?: string, video_url?: string, error?: string }>}
 */
async function callVideoApi(db, log, opts) {
  const {
    prompt,
    model: preferredModel,
    duration,
    aspect_ratio,
    resolution,
    seed,
    camera_fixed,
    watermark,
    image_url,
    first_frame_url,
    last_frame_url,
    first_frame_local_path,
    last_frame_local_path,
    files_base_url,
    storage_local_path,
    video_gen_id
  } = opts;
  const config = getDefaultVideoConfig(db, preferredModel);
  if (!config) {
    throw new Error('???????????AI ?????? video ?????????');
  }
  const provider = (config.provider || '').toLowerCase();
  let model = normalizeVolcModel(getModelFromConfig(config, preferredModel), config);
  if (isCheapSeedance2Provider(provider) || isWorkbenchOhmybbHost(config.base_url)) {
    const remapped = remapRetiredCheapSeedance2Model(model);
    if (remapped && remapped !== model) {
      log.info('[Video] Budget Seedance2 retired model replaced', {
        from: model,
        to: remapped,
        video_gen_id: opts.video_gen_id,
      });
      model = remapped;
    }
  }
  const protocol = resolveVideoProtocol(config, model);
  if (db && opts.drama_id && VIDEO_PROTOCOLS_SUPPORT_SD2_ASSET_SCHEME.has(protocol)) {
    opts = applySeedance2CertifiedAssetUrlsToVideoOpts(db, log, opts);
  }

  // Seedance 2.0 auto-injects character voice references (when the model is in the SD2 family, or the protocol is volcengine_omni; when voice_reference_url is not explicitly specified)
  const isSeedance2 =
    isSeedance2FamilyModel(model) || protocol === 'volcengine_omni';
  if (isSeedance2 && db && opts.drama_id && !opts.voice_reference_url) {
    const voiceMap = collectActiveCharacterVoiceRefs(db, opts.drama_id);
    if (voiceMap.size > 0) {
      // Prefer the character explicitly specified by the storyboard (if any), otherwise take the first
      let chosen = null;
      if (opts.storyboard_id) {
        try {
          const sbRow = db.prepare('SELECT characters FROM storyboards WHERE id = ?').get(opts.storyboard_id);
          if (sbRow && sbRow.characters) {
            const charList = typeof sbRow.characters === 'string' ? JSON.parse(sbRow.characters) : sbRow.characters;
            const ids = Array.isArray(charList) ? charList.map(c => Number(c?.id || c)).filter(Boolean) : [];
            for (const cid of ids) {
              if (voiceMap.has(cid)) { chosen = voiceMap.get(cid); break; }
            }
          }
        } catch (_) {}
      }
      if (!chosen) {
        // Take the first in the Map
        chosen = voiceMap.values().next().value;
      }
      if (chosen) {
        opts.voice_reference_url = chosen;
        log.info('[Video][SD2][omni] Auto-injected a character voice reference for Seedance 2.0 (from the character seedance2_voice_asset)', {
          video_gen_id,
          storyboard_id: opts.storyboard_id,
          voice_ref_url: String(chosen).slice(0, 100)
        });
      } else {
        log.info('[Video][SD2][omni] Detected an active voice reference but it did not match the current storyboard character', {
          video_gen_id,
          storyboard_id: opts.storyboard_id,
          available_voice_char_ids: Array.from(voiceMap.keys())
        });
      }
    } else {
      log.info('[Video][SD2][omni] Seedance 2.0 model but this drama has no active voice reference yet', { video_gen_id, drama_id: opts.drama_id });
    }
  }
  log.info('[Video] Routing protocol', {
    video_gen_id,
    provider,
    api_protocol_raw: config.api_protocol || '(empty→auto)',
    protocol_used: protocol,
    model,
    endpoint: config.endpoint || '(auto)',
  });

  if (protocol === 'jimeng_ai_api') {
    return callJimengAiApiVideo(config, log, {
      prompt,
      model: preferredModel,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      image_url: opts.image_url,
      first_frame_url: opts.first_frame_url,
      last_frame_url: opts.last_frame_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  if (protocol === 'xai') {
    return callXaiVideoApi(config, log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      image_url: opts.image_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  if (protocol === 'dashscope') {
    return callDashScopeVideoApi(config, log, {
      prompt,
      model,
      image_url: opts.image_url,
      first_frame_url: opts.first_frame_url,
      last_frame_url: opts.last_frame_url,
      reference_urls: opts.reference_urls,
      duration: opts.duration,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  if (protocol === 'gemini') {
    return callGeminiVideoApi(config, log, {
      prompt, model,
      duration: opts.duration,
      aspect_ratio,
      image_url: opts.image_url,
      video_gen_id: opts.video_gen_id,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
    });
  }

  if (protocol === 'vidu') {
    return callViduVideoApi(config, log, {
      prompt, model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      image_url: opts.image_url,
      video_gen_id: opts.video_gen_id,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
    });
  }

  if (protocol === 'kling') {
    return callKlingVideoApi(config, log, {
      prompt, model,
      duration: opts.duration,
      aspect_ratio,
      image_url: opts.image_url,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  if (protocol === 'kling_omni') {
    return callKlingOmniVideoApi(applyKlingOmniEnvOverrides(config), log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      image_url: opts.image_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
      // Preparing for Kling Omni to also support voice references in the future (Seedance 2.0 does not go through this branch currently)
      voice_reference_url: opts.voice_reference_url,
    });
  }

  if (protocol === 'volcengine_omni') {
    return callVolcengineOmniVideoApi(config, log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      seed: opts.seed,
      camera_fixed: opts.camera_fixed,
      watermark: opts.watermark,
      image_url: opts.image_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
      // Key: pass through the Seedance 2.0 voice reference audio auto-injected in callVideoApi
      voice_reference_url: opts.voice_reference_url,
    });
  }

  // Standard "Volcano Engine" protocol + Seedance 2.x family model + reference images: send via the Ark omni protocol,
  // otherwise multi-image references are dropped by the classic first/last frame chain (issue #49)
  if (shouldUseVolcOmniMultiReference(protocol, model, opts.reference_urls)) {
    log.info('[VolcOmni] Seedance 2.x multi-image reference: classic protocol switches to the omni implementation', {
      video_gen_id: opts.video_gen_id,
      model,
    });
    return callVolcengineOmniVideoApi(config, log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      seed: opts.seed,
      camera_fixed: opts.camera_fixed,
      watermark: opts.watermark,
      image_url: opts.image_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
      voice_reference_url: opts.voice_reference_url,
    });
  }

  // Veo3 protocol (api_protocol = 'veo3')
  if (protocol === 'veo3') {
    return callVeo3VideoApi(config, log, {
      prompt, model,
      image_url: opts.image_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  // Sora protocol (api_protocol = 'sora')
  if (protocol === 'sora') {
    return callSoraVideoApi(config, log, {
      prompt, model,
      duration: opts.duration,
      aspect_ratio,
      image_url: opts.image_url,
      reference_urls: opts.reference_urls,
      resolution: opts.resolution,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  // Agnes Video (api_protocol = 'agnes'): V2.0 or 2.5 / 2.5 Flash
  if (protocol === 'agnes') {
    return callAgnesVideoApi(db, config, log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      image_url: opts.image_url,
      first_frame_url: opts.first_frame_url,
      last_frame_url: opts.last_frame_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  // MiniMax H3 Video Generation V2
  if (protocol === 'minimax_h3') {
    return callMinimaxH3VideoApi(config, log, {
      prompt,
      model,
      duration: opts.duration,
      aspect_ratio,
      resolution: opts.resolution,
      image_url: opts.image_url,
      first_frame_url: opts.first_frame_url,
      last_frame_url: opts.last_frame_url,
      reference_urls: opts.reference_urls,
      files_base_url: opts.files_base_url,
      storage_local_path: opts.storage_local_path,
      video_gen_id: opts.video_gen_id,
    });
  }

  const url = buildVideoUrl(config);
  const dur = duration ? Number(duration) : 5;
  const ratio = aspect_ratio || '16:9';

  const isVolc = protocol === 'volcengine';
  // ???? model ???????????? API ?? ID?
  const finalModel = isVolc ? normalizeVolcModel(model, config) : model;

  // ========== First/last frame support (improved) ==========
  // Prefer the explicitly passed first_frame_url / last_frame_url (the core of first/last frame mode)
  // Then fall back to image_url (classic single-image mode stays compatible)
  const rawFirst = (first_frame_url || first_frame_local_path || image_url || '').toString().trim();
  const rawLast = (last_frame_url || last_frame_local_path || '').toString().trim();

  // Parse with the new helper (automatically handles localhost → base64, asset:// direct pass-through, public URLs)
  const firstForApi = await resolveVolcClassicImage(rawFirst, files_base_url || opts.files_base_url, storage_local_path || opts.storage_local_path, log, video_gen_id, 'first_frame');
  let lastForApi = null;
  if (rawLast) {
    lastForApi = await resolveVolcClassicImage(rawLast, files_base_url || opts.files_base_url, storage_local_path || opts.storage_local_path, log, video_gen_id, 'last_frame');
  }

  // Deduplicate: if first and last point to the same resource, keep only first (very rare)
  if (firstForApi && lastForApi && firstForApi === lastForApi) {
    lastForApi = null;
  }

  const hasAnyFrame = !!(firstForApi || lastForApi);
  // If there is a first or last frame, use i2v; old single-image behavior is fully preserved
  const volcTaskType = isVolc ? (hasAnyFrame ? 'i2v' : 't2v') : null;

  // Volcano Seedance: limit duration by model version (1.5 Pro supports 5–12 seconds, not just 5/10)
  let effectiveDuration = dur;
  if (isVolc) {
    const rounded = Math.round(dur);
    effectiveDuration = normalizeVolcengineDuration(finalModel, rounded);
    if (effectiveDuration !== rounded) {
      log.info('Adjusted duration for Volcengine', {
        original: dur,
        adjusted: effectiveDuration,
        model: finalModel,
        video_gen_id,
      });
    }
  }

  // ratio?duration ????????????????/ChatFire ???????
  const body = {
    model: finalModel,
    content: [{ type: 'text', text: prompt || '' }],
    ratio,
    aspect_ratio: ratio,
    duration: effectiveDuration,
    watermark: (watermark != null) ? Boolean(watermark) : false,
  };
  if (resolution) body.resolution = resolution;
  if (seed != null) body.seed = Number(seed);
  if (camera_fixed != null) body.camera_fixed = Boolean(camera_fixed);
  if (volcTaskType) body.task_type = volcTaskType;

  // Per official requirements: first_frame must come before last_frame; roles are strictly distinguished
  if (firstForApi) {
    const p = { type: 'image_url', image_url: { url: firstForApi } };
    p.role = 'first_frame';
    body.content.push(p);
  }
  if (lastForApi) {
    const p = { type: 'image_url', image_url: { url: lastForApi } };
    p.role = 'last_frame';
    body.content.push(p);
  }

  // Backward compatible: when there are no first/last fields at all, a single image_url is still treated as first_frame (i2v) per the old logic
  if (!hasAnyFrame && image_url && image_url.trim()) {
    // Very rare fallback (normal flows never reach here, since rawFirst already contains image_url)
    const legacy = await resolveVolcClassicImage(image_url, files_base_url || opts.files_base_url, storage_local_path || opts.storage_local_path, log, video_gen_id, 'image_url_fallback');
    if (legacy) {
      const p = { type: 'image_url', image_url: { url: legacy } };
      p.role = 'first_frame';
      body.content.push(p);
      if (!body.task_type) body.task_type = 'i2v';
    }
  }

  // Seedance 1.5 Pro (Volcano) 480p draft mode: when the model name contains seedance + 1-5 + pro and the resolution is 480p, automatically add draft=true to cut costs and speed up
  if (isVolc) {
    const m = (finalModel || '').toLowerCase();
    const resStr = resolution ? String(resolution).toLowerCase() : '';
    if (m.includes('seedance') && m.includes('1-5') && m.includes('pro') && resStr === '480p') {
      body.draft = true;
      log.info('Enabling Seedance 1.5 Pro draft mode (draft=true) to cut costs and speed up', { model: finalModel, resolution, video_gen_id });
    }
  }

  logVideoPostRequest(log, 'Video', url, body, video_gen_id, {
    model,
    task_type: body.task_type,
    has_first_frame: !!firstForApi,
    has_last_frame: !!lastForApi,
    frame_count: (firstForApi ? 1 : 0) + (lastForApi ? 1 : 0),
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.api_key || ''),
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  log.info('Video API raw response', { video_gen_id, status: res.status, raw: raw.slice(0, 1000) });
  if (!res.ok) {
    log.error('Video API failed', { status: res.status, body: raw.slice(0, 500) });
    let errMsg = '????????: ' + res.status;
    try {
      const errJson = JSON.parse(raw);
      const msg = errJson.error?.message || errJson.message || errJson.error;
      if (msg) errMsg += ' - ' + (typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200));
    } catch (_) {
      if (raw && raw.length) errMsg += ' - ' + raw.slice(0, 200);
    }
    return { error: errMsg };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    log.error('Video API response JSON parse failed', { video_gen_id, raw: raw.slice(0, 1000), parse_error: e.message });
    return { error: '??????????: ' + e.message + ' | raw: ' + raw.slice(0, 200) };
  }
  log.info('Video API parsed response', { video_gen_id, data: JSON.stringify(data).slice(0, 500) });
  const taskId = data.id || data.task_id || (data.data && data.data.id);
  const status = data.status || (data.data && data.data.status);
  const videoUrl = pickProxyVideoUrl(data);
  if (videoUrl) {
    log.info('Video API returned video_url directly', { video_gen_id, video_url: videoUrl });
    return { video_url: videoUrl };
  }
  if (taskId) {
    log.info('Video API returned task_id', { video_gen_id, task_id: taskId, status });
    return { task_id: taskId, status: status || 'processing' };
  }
  log.error('Video API: no task_id or video_url in response', { video_gen_id, data: JSON.stringify(data).slice(0, 500) });
  return { error: '??? task_id ? video_url?????: ' + JSON.stringify(data).slice(0, 300) };
}

/**
 * ??????????????????/ChatFire ? ???? DashScope?
 */
async function pollVideoTask(db, log, videoGenId, taskId, config, maxAttempts = 300, intervalMs = 10000) {
  const provider = (config.provider || '').toLowerCase();
  const protocol = resolveVideoProtocol(config);
  const isDashScope = protocol === 'dashscope';
  const isGemini = protocol === 'gemini';
  const isVidu = protocol === 'vidu';
  const isSora = protocol === 'sora';
  const isAgnes = protocol === 'agnes';
  const isMinimaxH3 = protocol === 'minimax_h3';
  const isKling = protocol === 'kling';
  const isKlingOmni = protocol === 'kling_omni' || (typeof taskId === 'string' && taskId.startsWith('omni:'));
  const isVeo3 = protocol === 'veo3';
  /** Max response body characters in polling logs (Jimeng/Ark etc. JSON can be long); 0 means no truncation (use with care) */
  const pollLogBodyMax = (() => {
    const v = String(process.env.VIDEO_POLL_LOG_MAX || '16384').trim();
    if (v === '0' || v.toLowerCase() === 'full') return Infinity;
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 512 * 1024) : 16384;
  })();
  const isVolcPoll =
    provider === 'volces' ||
    provider === 'volcengine' ||
    provider === 'volc' ||
    protocol === 'volcengine' ||
    protocol === 'volcengine_omni';
  if (protocol === 'jimeng_ai_api') {
    log.warn('[poll] Jimeng AI API should not enter polling', { video_gen_id: videoGenId, task_id: taskId });
    return { error: 'Jimeng AI API returns the video URL synchronously and should not enter polling' };
  }
  let pollTaskId = taskId;
  /** Agnes: remixed_from_video_id / metadata.url occasionally arrive late after completed; keep polling a few more rounds to align with new-api */
  let agnesCompletedWithoutUrl = 0;
  const AGNES_COMPLETED_URL_GRACE = 12;
  let agnesPollModel = getModelFromConfig(config);
  if (isAgnes && db && videoGenId) {
    try {
      const row = db.prepare('SELECT model FROM video_generations WHERE id = ?').get(Number(videoGenId));
      if (row && row.model != null) {
        let m = row.model;
        if (typeof m === 'string' && m.trim().startsWith('[')) {
          try {
            const parsed = JSON.parse(m);
            if (Array.isArray(parsed) && parsed[0]) m = parsed[0];
          } catch (_) {}
        } else if (Array.isArray(m) && m[0]) {
          m = m[0];
        }
        if (String(m).trim()) agnesPollModel = String(m).trim();
      }
    } catch (_) {}
  }
  const queryUrl = () => buildQueryUrl(config, pollTaskId, { model: agnesPollModel });
  log.info('[poll] Started', {
    video_gen_id: videoGenId,
    task_id: pollTaskId,
    protocol,
    poll_url: queryUrl(),
    agnes_model: isAgnes ? agnesPollModel : undefined,
  });
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, intervalMs));
    try {
      let url, headers;
      if (isKling) {
        // task_id encoding format: `t2v:xxx` / `i2v:xxx` / `mc:xxx`
        const klingBase = (config.base_url || 'https://api.klingai.com').replace(/\/$/, '');
        let actualTaskId = taskId;
        let videoType = 'text2video';
        if (taskId.startsWith('i2v:')) { actualTaskId = taskId.slice(4); videoType = 'image2video'; }
        else if (taskId.startsWith('t2v:')) { actualTaskId = taskId.slice(4); videoType = 'text2video'; }
        else if (taskId.startsWith('mc:'))  { actualTaskId = taskId.slice(3); videoType = 'motion-control'; }
        // If the user configured a query_endpoint, prefer it
        let qep = config.query_endpoint || `/v1/videos/${videoType}/{taskId}`;
        qep = String(qep).replace(/\{taskId\}/gi, encodeURIComponent(actualTaskId)).replace(/\{task_id\}/gi, encodeURIComponent(actualTaskId)).replace(/\{id\}/gi, encodeURIComponent(actualTaskId));
        if (!qep.startsWith('/')) qep = '/' + qep;
        url = klingBase + qep;
        headers = { Authorization: 'Bearer ' + (config.api_key || '') };
      } else if (isKlingOmni) {
        const cfgOmni = applyKlingOmniEnvOverrides(config);
        const omniBase = resolveKlingOmniBaseUrl(cfgOmni);
        let actualId = String(taskId);
        if (actualId.startsWith('omni:')) actualId = actualId.slice(5);
        let qep = resolveKlingOmniQueryPathTemplate(cfgOmni, omniBase);
        qep = String(qep)
          .replace(/\{taskId\}/gi, encodeURIComponent(actualId))
          .replace(/\{task_id\}/gi, encodeURIComponent(actualId))
          .replace(/\{id\}/gi, encodeURIComponent(actualId));
        if (!qep.startsWith('/')) qep = '/' + qep;
        url = omniBase + qep;
        const bt = resolveKlingOmniBearerToken(cfgOmni, log);
        headers = bt
          ? { Authorization: bt.startsWith('Bearer ') ? bt : `Bearer ${bt}` }
          : {};
      } else if (isGemini) {
        const base = (config.base_url || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
        url = `${base}/v1beta/${taskId}`;
        headers = { 'x-goog-api-key': config.api_key || '' };
      } else if (isVidu) {
        const viduBase = (config.base_url || 'https://api.vidu.cn').replace(/\/$/, '');
        const isOfficialVidu = /api\.vidu\.cn/i.test(viduBase);
        const defaultQep = isOfficialVidu ? '/ent/v2/tasks/{taskId}/creations' : '/ent/v2/tasks/{taskId}/creations';
        let qep = config.query_endpoint || defaultQep;
        qep = String(qep).replace(/\{taskId\}/gi, encodeURIComponent(taskId)).replace(/\{task_id\}/gi, encodeURIComponent(taskId)).replace(/\{id\}/gi, encodeURIComponent(taskId));
        if (!qep.startsWith('/')) qep = '/' + qep;
        url = viduBase + qep;
        headers = { Authorization: (isOfficialVidu ? 'Token ' : 'Bearer ') + (config.api_key || '') };
      } else {
        url = queryUrl();
        headers = { Authorization: 'Bearer ' + (config.api_key || '') };
      }
      const pollRound = attempt + 1;
      log.info('[poll] Sending query', { video_gen_id: videoGenId, round: pollRound, url });
      const res = isCheapSeedance2Provider(provider)
        ? await ipv4Request(url, { method: 'GET', headers, timeoutMs: 30000 })
        : await fetch(url, { method: 'GET', headers });
      const raw = await res.text();
      const bodyLogged =
        pollLogBodyMax === Infinity
          ? raw
          : raw.length <= pollLogBodyMax
            ? raw
            : raw.slice(0, pollLogBodyMax) + `\n... [poll response truncated: first ${pollLogBodyMax} chars / ${raw.length} chars total; set env var VIDEO_POLL_LOG_MAX=0 to output the full text]`;
      log.info('[poll] Query HTTP result', {
        video_gen_id: videoGenId,
        round: pollRound,
        http_status: res.status,
        bytes: raw.length,
        body: bodyLogged,
      });
      if (!res.ok) {
        log.warn('[poll] Query returned non-2xx', {
          video_gen_id: videoGenId,
          round: pollRound,
          http_status: res.status,
          body: bodyLogged.slice(0, 4000),
        });
        continue;
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch (parseErr) {
        log.warn('[poll] Response is not JSON', {
          video_gen_id: videoGenId,
          round: pollRound,
          error: parseErr.message,
          body_head: raw.slice(0, 800),
        });
        continue;
      }

      if (isKling) {
        if (data.code !== undefined && data.code !== 0) {
          const msg = data.message || `Kling error code: ${data.code}`;
          log.warn('[Kling poll] API error', { video_gen_id: videoGenId, code: data.code, msg });
          return { error: msg };
        }
        const status = (data?.data?.task_status || '').toLowerCase();
        log.info('[Kling poll] Status', { video_gen_id: videoGenId, attempt, status, task_id: taskId });
        if (status === 'succeed') {
          const videoUrl = data?.data?.task_result?.videos?.[0]?.url;
          if (videoUrl) {
            log.info('[Kling poll] Video generation complete', { video_gen_id: videoGenId, video_url: videoUrl });
            return { video_url: videoUrl };
          }
          return { error: 'Kling task completed but did not return a video URL' };
        }
        if (status === 'failed') {
          const errMsg = data?.data?.task_status_msg || 'Task failed';
          log.warn('[Kling poll] Task failed', { video_gen_id: videoGenId, error: errMsg });
          return { error: 'Kling video generation failed: ' + errMsg };
        }
        // submitted / processing → keep polling
        continue;
      }

      if (isKlingOmni) {
        if (data.code !== undefined && Number(data.code) !== 0) {
          const msg = data.message || data.msg || `Kling Omni error code ${data.code}`;
          log.warn('[KlingOmni poll] API error', { video_gen_id: videoGenId, code: data.code, msg });
          return { error: msg };
        }
        const st = (data?.data?.task_status || data?.task_status || data?.status || '').toLowerCase();
        const videoUrlOmni = parseKlingOmniPollVideoUrl(data);
        log.info('[KlingOmni poll] Status', { video_gen_id: videoGenId, attempt, status: st, has_url: !!videoUrlOmni });
        if (videoUrlOmni) {
          log.info('[KlingOmni poll] Done', { video_gen_id: videoGenId });
          return { video_url: videoUrlOmni };
        }
        if (st === 'succeed' || st === 'success' || st === 'completed' || st === 'succeeded' || st === 'done') {
          return { error: 'Kling Omni marked as complete but no video URL could be parsed' };
        }
        if (st === 'failed' || st === 'error') {
          const errMsg = data?.data?.task_status_msg || data?.task_status_msg || data?.message || 'Task failed';
          return { error: 'Kling Omni: ' + String(errMsg).slice(0, 400) };
        }
        continue;
      }

      if (isVeo3) {
        const status = extractPollTaskStatus(data);
        log.info('[Veo3 poll] task status', { video_gen_id: videoGenId, attempt, status, id: data.task_id || data.id });
        if (isPollTaskFailed(status)) {
          const msg = extractPollFailureMessage(data) || data.data?.error || 'Veo3 task failed';
          log.warn('[Veo3 poll] task failed', { video_gen_id: videoGenId, msg });
          return { error: String(msg).slice(0, 500) };
        }
        const videoUrl = pickProxyVideoUrl(data);
        if (videoUrl) {
          log.info('[Veo3 poll] video completed', { video_gen_id: videoGenId, video_url: videoUrl });
          return { video_url: videoUrl };
        }
        if (status === 'succeeded' || status === 'completed' || status === 'done') {
          log.warn('[Veo3 poll] completed but no video_url', { data: JSON.stringify(data).slice(0, 500) });
          return { error: 'Veo3 completed but no video URL: ' + JSON.stringify(data).slice(0, 300) };
        }
        continue;
      }

      if (isSora) {
        const status = extractPollTaskStatus(data);
        log.info('[Sora poll] ????', { video_gen_id: videoGenId, attempt, status, progress: data.progress, id: data.id });
        if (isPollTaskFailed(status)) {
          const msg = extractPollFailureMessage(data) || 'Sora task failed';
          log.warn('[Sora poll] Task failed', { video_gen_id: videoGenId, msg, data: JSON.stringify(data).slice(0, 300) });
          return { error: String(msg).slice(0, 500) };
        }
        // succeeded / completed / done ? ??? URL
        let videoUrl = pickProxyVideoUrl(data);
        // Relative paths (e.g. /api/openai/v1/videos/.../content) are joined onto the base_url origin
        if (!videoUrl) {
          const rawVu =
            (typeof data.video_url === 'string' && data.video_url.trim()) ||
            (typeof data.data?.video_url === 'string' && data.data.video_url.trim()) ||
            '';
          if (rawVu.startsWith('/')) {
            try {
              videoUrl = new URL(config.base_url || '').origin + rawVu;
            } catch (_) {}
          } else if (isPlausibleHttpVideoUrl(rawVu)) {
            videoUrl = rawVu.trim();
          }
        }
        if (videoUrl && isPlausibleHttpVideoUrl(videoUrl)) {
          log.info('[Sora poll] ????', { video_gen_id: videoGenId, video_url: videoUrl });
          return { video_url: videoUrl };
        }
        if (status === 'succeeded' || status === 'completed' || status === 'done') {
          // Budget Seedance2: the completed state may have no direct link; fetch /content with auth
          if (isCheapSeedance2Provider(provider)) {
            const contentUrl = buildCheapSeedance2ContentUrl(config, data.id || pollTaskId);
            if (contentUrl) {
              log.info('[Sora poll] cheap_seedance2 using the content address', {
                video_gen_id: videoGenId,
                video_url: contentUrl,
              });
              return { video_url: contentUrl };
            }
          }
          log.warn('[Sora poll] ????????? video_url', { video_gen_id: videoGenId, data: JSON.stringify(data).slice(0, 500) });
          return { error: 'Sora ?????????????????: ' + JSON.stringify(data).slice(0, 300) };
        }
        // queued / processing / running ? ????
        continue;
      }

      if (isAgnes) {
        const status = extractPollTaskStatus(data);
        log.info('[Agnes poll] Status', {
          video_gen_id: videoGenId,
          attempt,
          status,
          progress: data.progress,
          id: data.id,
          poll_id: pollTaskId,
          poll_url: queryUrl(),
        });
        if (isPollTaskFailed(status)) {
          const msg = extractPollFailureMessage(data) || 'Agnes video task failed';
          log.warn('[Agnes poll] Task failed', { video_gen_id: videoGenId, msg, data: JSON.stringify(data).slice(0, 300) });
          return { error: String(msg).slice(0, 500) };
        }
        // Align with new-api ParseTaskResult / ExtractVideoURLFromJSON (including metadata.url, remixed_from_video_id)
        const videoUrl = extractAgnesVideoUrl(data);
        if (videoUrl && isPlausibleHttpVideoUrl(videoUrl)) {
          log.info('[Agnes poll] Done', { video_gen_id: videoGenId, video_url: videoUrl });
          return { video_url: videoUrl };
        }
        if (status === 'succeeded' || status === 'completed' || status === 'done') {
          agnesCompletedWithoutUrl += 1;
          log.warn('[Agnes poll] completed but no video direct link returned yet, continuing to wait', {
            video_gen_id: videoGenId,
            miss: agnesCompletedWithoutUrl,
            grace: AGNES_COMPLETED_URL_GRACE,
            data: JSON.stringify(data).slice(0, 500),
          });
          if (agnesCompletedWithoutUrl >= AGNES_COMPLETED_URL_GRACE) {
            return {
              error: 'Agnes task completed but did not return a video URL: ' + JSON.stringify(data).slice(0, 300),
            };
          }
        }
        continue;
      }

      if (isMinimaxH3) {
        const status = extractMinimaxH3TaskStatus(data);
        const videoUrl = extractMinimaxH3VideoUrl(data);
        const taskObj = data.task && typeof data.task === 'object' ? data.task : data;
        log.info('[MiniMaxH3 poll] Status', {
          video_gen_id: videoGenId,
          attempt,
          status,
          has_url: !!videoUrl,
          id: taskObj.id || taskId,
        });
        if (status === 'failed' || status === 'cancelled' || status === 'canceled' || status === 'error') {
          const err = taskObj.error;
          const msg =
            (err && (err.message || err.code)) ||
            extractPollFailureMessage(data) ||
            status ||
            'MiniMax H3 task failed';
          log.warn('[MiniMaxH3 poll] Task failed', { video_gen_id: videoGenId, msg });
          return { error: String(msg).slice(0, 500) };
        }
        if (videoUrl && isPlausibleHttpVideoUrl(videoUrl)) {
          log.info('[MiniMaxH3 poll] Done', { video_gen_id: videoGenId, video_url: videoUrl });
          return { video_url: videoUrl };
        }
        if (status === 'succeeded' || status === 'completed' || status === 'success' || status === 'done') {
          log.warn('[MiniMaxH3 poll] Success but no video URL', {
            video_gen_id: videoGenId,
            data: JSON.stringify(data).slice(0, 500),
          });
          return { error: 'MiniMax H3 task completed but did not return a video URL' };
        }
        continue;
      }

      if (isVidu) {
        const state = (data?.state || data?.status || data?.data?.status || '').toLowerCase();
        log.info('[Vidu poll] ????', { video_gen_id: videoGenId, attempt, state, id: taskId });
        if (state === 'failed' || state === 'error') {
          const msg = data?.err_code || data?.message || data?.error?.message || data?.error || 'Vidu ??????';
          log.warn('[Vidu poll] ????', { video_gen_id: videoGenId, msg });
          return { error: String(msg) };
        }
        // ?? ent/v2 ???????? success???? creations[0].url
        // ??????????????? succeeded/completed/done???? video_url/url ?
        const videoUrl =
          data?.creations?.[0]?.url ||
          videoUrlFromRecord(data?.creations?.[0]) ||
          pickProxyVideoUrl(data);
        if (videoUrl) {
          log.info('[Vidu poll] ????', { video_gen_id: videoGenId, video_url: videoUrl });
          return { video_url: videoUrl };
        }
        if (state === 'success' || state === 'succeeded' || state === 'completed' || state === 'done') {
          log.warn('[Vidu poll] ???????? video_url', { data: JSON.stringify(data).slice(0, 500) });
          return { error: 'Vidu ??????????' };
        }
        continue;
      }

      if (isGemini) {
        if (data.error) {
          return { error: data.error.message || 'Gemini ??????' };
        }
        if (data.done === true) {
          const videoUri = data.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
          if (videoUri) return { video_url: videoUri };
          return { error: 'Gemini ??????????????' };
        }
        continue;
      }

      if (isDashScope) {
        const taskStatus = data?.output?.task_status;
        const videoUrl = parseDashScopeVideoUrl(data);
        if (videoUrl) return { video_url: videoUrl };
        if (taskStatus === 'FAILED' || taskStatus === 'CANCELED') {
          const msg = data?.message || data?.output?.message || taskStatus;
          log.warn('DashScope ????????? download image failed????? URL ???????? localhost?', {
            video_gen_id: videoGenId,
            task_id: taskId,
            task_status: taskStatus,
            message: msg,
            output: data?.output,
          });
          return { error: msg || '????????' };
        }
        continue;
      }
      const status = extractPollTaskStatus(data);
      const videoUrl = pickProxyVideoUrl(data);
      const failMsg = extractPollFailureMessage(data);
      const errMsg = data.error && (typeof data.error === 'string' ? data.error : data.error.message);
      if (isVolcPoll) {
        const summaryJson = JSON.stringify(data);
        const sum =
          pollLogBodyMax === Infinity
            ? summaryJson
            : summaryJson.length <= pollLogBodyMax
              ? summaryJson
              : summaryJson.slice(0, pollLogBodyMax) + `... [${summaryJson.length} chars total]`;
        log.info('[poll] Ark/Volcano parse summary', {
          video_gen_id: videoGenId,
          round: pollRound,
          top_level_status: status,
          has_video_url: !!videoUrl,
          error_hint: failMsg || errMsg || data?.error?.code || data?.message || null,
          parsed_json: sum,
        });
      }
      if (isPollTaskFailed(status) || errMsg) {
        const msg = failMsg || errMsg || status || 'Task failed';
        log.warn('[poll] Task failed', { video_gen_id: videoGenId, round: pollRound, status, msg });
        return { error: String(msg).slice(0, 500) };
      }
      if (videoUrl && isPlausibleHttpVideoUrl(videoUrl)) return { video_url: videoUrl };
      if (failMsg) {
        log.warn('[poll] Upstream returned a failure message', { video_gen_id: videoGenId, round: pollRound, msg: failMsg.slice(0, 200) });
        return { error: failMsg.slice(0, 500) };
      }
    } catch (e) {
      log.warn('Video poll request failed', { attempt, error: e.message });
    }
  }
  return { error: '??????' };
}

module.exports = {
  getDefaultVideoConfig,
  callVideoApi,
  pollVideoTask,
  buildVideoUrl,
  buildQueryUrl,
  normalizeAspectRatioForApi,
  normalizeVolcModel,
  isPlausibleHttpVideoUrl,
  pickProxyVideoUrl,
  extractAgnesVideoUrl,
  buildAgnesPollUrl,
  getAgnesApiRoot,
  buildAgnesVideoImagePayload,
  buildAgnesVideo25Body,
  isAgnesVideo25Model,
  isAgnesVideo25FlashModel,
  normalizeAgnesVideo25Duration,
  normalizeAgnesVideo25Size,
  normalizeAgnesVideo25AspectRatio,
  formatVideoPostBodyForLog,
  isSeedance2FamilyModel,
  shouldUseVolcOmniMultiReference,
  normalizeVolcengineDuration,
  isMinimaxH3Model,
  resolveVideoProtocol,
  remapRetiredCheapSeedance2Model,
  getMinimaxApiRoot,
  buildMinimaxH3PollUrl,
  extractMinimaxH3VideoUrl,
  normalizeMinimaxH3Duration,
  normalizeMinimaxH3Resolution,
  isCheapSeedance2Provider,
  isWorkbenchOhmybbHost,
  needsAuthenticatedVideoDownload,
  formatXaiOfficialSize,
  formatGrokVideo3Size,
  usesXaiOfficialPixelSize,
  isXaiGrokVideoStyleModel,
  configSupportsUniversalOmni,
  normalizeCheapSeedance2Duration,
  normalizeCheapSeedance2Size,
  cheapSeedance2MaxImages,
  buildCheapSeedance2ContentUrl,
  resolveVolcClassicImage,
  loadViduReferenceImageBuffer,
};

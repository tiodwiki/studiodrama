/**
 * Official aspect-ratio parameters and normalization for media generation (images + video)
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ Google Gemini image generateContent（generationConfig）                     │
 * │   Official field: aspectRatio (camelCase, string enum)                             │
 * │   Enum: GEMINI_IMAGE_ASPECT_RATIOS                                         │
 * │   Docs: https://ai.google.dev/gemini-api/docs/image-generation             │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ Google Gemini video Veo predictLongRunning（parameters）                    │
 * │   Official field: aspectRatio (camelCase)                                        │
 * │   Docs: match the Veo model version in use                                          │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ Vidu POST /ent/v2/text2video | img2video                                   │
 * │   Official field: aspect_ratio (snake_case, e.g. "16:9")                                │
 * │            resolution ("540p"|"720p"|"1080p", depending on model / duration)                  │
 * │   Docs: https://platform.vidu.com/docs/text-to-video                       │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ OpenAI Images POST /v1/images/generations                                  │
 * │   Official field: size (e.g. DALL·E 3: "1024x1024","1792x1024","1024x1792")        │
 * │   No standard top-level aspect_ratio; some OpenAI-compatible relays also recognise aspect_ratio       │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ This project's Volcano/OpenAI-style video (contents + ratio)                              │
 * │   Currently used: ratio; some gateways also recognise aspect_ratio                             │
 * └──────────────────────────────────────────────────────────────────────────┘
 */

/** Gemini image official enum (the aspectRatio options matching Google's docs) */
const GEMINI_IMAGE_ASPECT_RATIOS = new Set([
  '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9',
]);

/** The aspect_ratio values listed in Vidu's text-to-video docs (for 21:9 the project UI wins; the official docs follow the API response) */
const VIDU_ASPECT_RATIOS = new Set(['16:9', '9:16', '3:4', '4:3', '1:1', '21:9']);

/**
 * Clamp any ratio label to the Gemini image official enum (unknown values become 16:9)
 */
function clampToGeminiImageAspectRatio(ratio) {
  const r = String(ratio || '').trim();
  if (GEMINI_IMAGE_ASPECT_RATIOS.has(r)) return r;
  return '16:9';
}

/**
 * Clamp the ratio to the common Vidu enum (unknown values become 16:9)
 */
function clampToViduAspectRatio(ratio) {
  const r = String(ratio || '').trim();
  if (VIDU_ASPECT_RATIOS.has(r)) return r;
  return '16:9';
}

/**
 * Infer the ratio label from "2560x1440" / "1440*2560" (same buckets as imageClient.geminiAspectRatio, for the OpenAI-compatible layer to attach aspect_ratio)
 */
function aspectRatioLabelFromPixelSize(size) {
  if (!size || typeof size !== 'string') return '16:9';
  const s = String(size).trim().toLowerCase().replace(/\s/g, '');
  const ratioSet = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '21:9']);
  if (ratioSet.has(s)) return s;
  const match = s.match(/^(\d+)[x*](\d+)$/);
  if (!match) return '16:9';
  const w = parseInt(match[1], 10);
  const h = parseInt(match[2], 10);
  if (!w || !h) return '16:9';
  const r = w / h;
  if (r > 2) return '21:9';
  if (r >= 1.6) return '16:9';
  if (r >= 1.2) return '4:3';
  if (r >= 0.9) return '1:1';
  if (r >= 0.7) return '3:4';
  if (r >= 0.55) return '4:5';
  return '9:16';
}

/**
 * Vidu resolution normalization; for img2video + q2-series models the official common values are only 720p/1080p (raise 540p to 720p since it often errors)
 */
function pickViduResolutionParam(resolution, modelName, hasImage) {
  let r = String(resolution || '').trim().toLowerCase();
  if (r === '480p') r = '540p';
  const allowed = new Set(['540p', '720p', '1080p']);
  if (!allowed.has(r)) r = '720p';
  const m = String(modelName || '').toLowerCase();
  const q2FamilyImg = hasImage && /viduq2|vidu2\.0|viduq1/i.test(m);
  if (q2FamilyImg && r === '540p') r = '720p';
  return r;
}

function isGeminiOfficialHost(baseUrl) {
  return /generativelanguage\.googleapis\.com/i.test(String(baseUrl || ''));
}

module.exports = {
  GEMINI_IMAGE_ASPECT_RATIOS,
  VIDU_ASPECT_RATIOS,
  clampToGeminiImageAspectRatio,
  clampToViduAspectRatio,
  aspectRatioLabelFromPixelSize,
  pickViduResolutionParam,
  isGeminiOfficialHost,
};

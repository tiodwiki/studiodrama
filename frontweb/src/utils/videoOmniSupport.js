/**
 * Whether omni storyboards can use multi-image references for video generation (frontend side, aligned with backend videoClient.shouldUseVolcOmniMultiReference).
 * Extracted from views/FilmCreate.vue so node --test can unit-test it directly.
 */

export function videoModelNameFromAiConfig(cfg) {
  if (!cfg) return ''
  const dm = (cfg.default_model || '').toString().trim()
  if (dm) return dm
  const m = cfg.model
  if (Array.isArray(m) && m.length) return String(m[0]).trim()
  return String(m || '').trim()
}

/**
 * Seedance 2.x family model-name check (aligned with backend videoClient.isSeedance2FamilyModel).
 * Covers official doubao-seedance-2-0-* / doubao-seedance-2.5-260628 / jimeng-video-seedance-2.0,
 * plus relay aliases such as mingiz-sd2 and *-sd2.
 */
export function isSeedance2VideoModel(modelName) {
  const m = String(modelName || '').toLowerCase().trim()
  if (!m) return false
  if (/seedance[-_]?2|seedance2/.test(m)) return true
  if (/2[-_]0[-_]/.test(m)) return true
  // Gateway aliases: mingiz-sd2, foo_sd2, sd2-bar
  if (/(^|[-_./])sd2($|[-_./])/.test(m)) return true
  return false
}

export function parseAiConfigSettings(cfg) {
  if (!cfg?.settings) return {}
  if (typeof cfg.settings === 'object') return cfg.settings
  try {
    const parsed = JSON.parse(cfg.settings)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (_) {
    return {}
  }
}

/**
 * Whether omni storyboards + the current video config can use multi-image references
 * (Kling Omni, Volcano Seedance 2.x / omni, Agnes, budget Seedance2, explicit opt-in, etc.).
 */
export function canUseUniversalOmniVideoApi(cfg) {
  if (!cfg) return false
  const proto = String(cfg.api_protocol || '').toLowerCase()
  const provider = String(cfg.provider || '').toLowerCase()
  const model = videoModelNameFromAiConfig(cfg).toLowerCase()
  if (proto === 'kling_omni') return true
  // Selecting volcengine_omni means multi-image references are used; the model name may be a gateway alias like 996 (e.g. mingiz-sd2), so do not block it just because it lacks the word seedance
  if (proto === 'volcengine_omni') return true
  if (proto === 'agnes' || provider === 'agnes' || /agnes-video/.test(model)) {
    return true
  }
  // Budget Seedance2 (ohmybb): the vendor preset supports omni multi-image for all models (2.5 allows up to 30 images, others up to 9)
  if (provider === 'cheap_seedance2' || /^wb-seedance-2/.test(model) || /^yk-seedance/.test(model) || /^mb-minimax[-_]?h3/.test(model) || model === 'doubao-seedance-2-0-mini-480p' || model === 'seedance2.5-full-480p' || model === 'mb-seedance2.5-480p') return true
  // The Seedance 2.x family (including newer versions like doubao-seedance-2.5-260628) natively supports multi-image references,
  // but configs often use the standard "Volcano Engine" protocol, so it must not be misjudged as unsupported and downgraded (issue #49)
  if (isSeedance2VideoModel(model)) return true
  // Explicitly opted in via "Supports omni mode" in AI Config
  const s = parseAiConfigSettings(cfg)
  if (s.supports_universal_omni === true || s.supports_universal_omni === 1 || s.supports_universal_omni === 'true') {
    return true
  }
  return false
}

/**
 * Matches the async polling in videoService: video.generation_timeout_minutes from config.yaml, defaulting to 30 when missing or invalid.
 */
function resolveVideoGenerationTimeoutMinutes(cfg) {
  if (!cfg) return 30;
  const raw = Number(cfg.video?.generation_timeout_minutes);
  return Number.isFinite(raw) && raw > 0 ? raw : 30;
}

module.exports = { resolveVideoGenerationTimeoutMinutes };

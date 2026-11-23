'use strict';

const { resolveStylePreset } = require('../constants/generationStylePresets');

/**
 * Parse the art style from a drama row: prefer the full prompt written by the frontend into metadata (matching styleOptions),
 * otherwise fall back to dramas.style (when it is an option value it expands into a full Chinese/English prompt, matching the frontweb styleOptions).
 */

function parseDramaMetadata(dramaRow) {
  if (!dramaRow?.metadata) return {};
  try {
    return typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
  } catch (_) {
    return {};
  }
}

function styleFieldsFromDramaRow(dramaRow) {
  if (!dramaRow) return { zh: '', en: '', legacy: '' };
  const meta = parseDramaMetadata(dramaRow);
  const zh = meta.style_prompt_zh != null ? String(meta.style_prompt_zh).trim() : '';
  const en = meta.style_prompt_en != null ? String(meta.style_prompt_en).trim() : '';
  const legacy = dramaRow.style != null ? String(dramaRow.style).trim() : '';
  return { zh, en, legacy };
}

/**
 * When only default_style exists and it is a frontend dropdown value (e.g. cartoon), expand it into the long zh/en copy; when zh/en already exist, leave them alone.
 */
function expandStyleSlotIfPresetKey(styleObj) {
  if (!styleObj || typeof styleObj !== 'object') return styleObj;
  const o = { ...styleObj };
  const zh = (o.default_style_zh || '').toString().trim();
  const en = (o.default_style_en || '').toString().trim();
  if (zh || en) return o;
  const d = (o.default_style || '').toString().trim();
  if (!d) return o;
  const preset = resolveStylePreset(d);
  if (!preset) return o;
  o.default_style_zh = preset.zh;
  o.default_style_en = preset.en;
  o.default_style = preset.en || preset.zh;
  return o;
}

/**
 * Merge the drama's art style into cfg.style (without mutating objects outside the original cfg reference)
 * @param {object} cfg
 * @param {{ style?: string, metadata?: string|object }|null|undefined} dramaRow
 */
function mergeCfgStyleWithDrama(cfg, dramaRow) {
  const { zh, en, legacy } = styleFieldsFromDramaRow(dramaRow);
  const base = { ...(cfg?.style || {}) };
  const hasMeta = !!(zh || en);
  if (hasMeta) {
    if (zh) base.default_style_zh = zh;
    else delete base.default_style_zh;
    if (en) base.default_style_en = en;
    else delete base.default_style_en;
    base.default_style = en || zh;
  } else if (legacy) {
    const preset = resolveStylePreset(legacy);
    if (preset) {
      base.default_style_zh = preset.zh;
      base.default_style_en = preset.en;
      base.default_style = preset.en || preset.zh;
    } else if (legacy === 'custom') {
      // style=custom but no metadata description: do not inject the short identifier as the art style
    } else {
      // Custom full copy: write both language slots so downstream code never reads only a "half key"
      base.default_style_zh = legacy;
      base.default_style_en = legacy;
      base.default_style = legacy;
    }
  }
  return { ...cfg, style: expandStyleSlotIfPresetKey(base) };
}

/**
 * Storyboard streaming saves and similar: explicit request parameters win, otherwise use the drama metadata/legacy value, finally falling back to realistic
 */
function resolvedStreamStyleFromDrama(styleParam, dramaRow) {
  const s = (styleParam && String(styleParam).trim()) || '';
  if (s && s !== 'custom') {
    const p = resolveStylePreset(s);
    return p ? (p.en || p.zh) : s;
  }
  const { zh, en, legacy } = styleFieldsFromDramaRow(dramaRow);
  if (en || zh) return en || zh;
  if (legacy && legacy !== 'custom') {
    const p = resolveStylePreset(legacy);
    return p ? (p.en || p.zh) : legacy;
  }
  return 'realistic';
}

module.exports = {
  mergeCfgStyleWithDrama,
  styleFieldsFromDramaRow,
  resolvedStreamStyleFromDrama,
  parseDramaMetadata,
};

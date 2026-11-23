'use strict';

const { resolveStylePreset } = require('../constants/generationStylePresets');

/**
 * Parse the art style from a drama row: prefer the full prompt written by the frontend into metadata (matching styleOptions),
 * otherwise fall back to dramas.style (when it is an option value it expands into a full English prompt, matching the frontweb styleOptions).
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
  if (!dramaRow) return { en: '', legacy: '' };
  const meta = parseDramaMetadata(dramaRow);
  const en = meta.style_prompt_en != null ? String(meta.style_prompt_en).trim() : '';
  const legacy = dramaRow.style != null ? String(dramaRow.style).trim() : '';
  return { en, legacy };
}

/**
 * When only default_style exists and it is a frontend dropdown value (e.g. cartoon), expand it into the long English copy; when en already exists, leave it alone.
 */
function expandStyleSlotIfPresetKey(styleObj) {
  if (!styleObj || typeof styleObj !== 'object') return styleObj;
  const o = { ...styleObj };
  const en = (o.default_style_en || '').toString().trim();
  if (en) return o;
  const d = (o.default_style || '').toString().trim();
  if (!d) return o;
  const preset = resolveStylePreset(d);
  if (!preset) return o;
  o.default_style_en = preset.en;
  o.default_style = preset.en;
  return o;
}

/**
 * Merge the drama's art style into cfg.style (without mutating objects outside the original cfg reference)
 * @param {object} cfg
 * @param {{ style?: string, metadata?: string|object }|null|undefined} dramaRow
 */
function mergeCfgStyleWithDrama(cfg, dramaRow) {
  const { en, legacy } = styleFieldsFromDramaRow(dramaRow);
  const base = { ...(cfg?.style || {}) };
  const hasMeta = !!en;
  if (hasMeta) {
    if (en) base.default_style_en = en;
    else delete base.default_style_en;
    base.default_style = en;
  } else if (legacy) {
    const preset = resolveStylePreset(legacy);
    if (preset) {
      base.default_style_en = preset.en;
      base.default_style = preset.en;
    } else if (legacy === 'custom') {
      // style=custom but no metadata description: do not inject the short identifier as the art style
    } else {
      // Custom full copy: write it into the English slot so downstream code reads a single language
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
    return p ? p.en : s;
  }
  const { en, legacy } = styleFieldsFromDramaRow(dramaRow);
  if (en) return en;
  if (legacy && legacy !== 'custom') {
    const p = resolveStylePreset(legacy);
    return p ? p.en : legacy;
  }
  return 'realistic';
}

module.exports = {
  mergeCfgStyleWithDrama,
  styleFieldsFromDramaRow,
  resolvedStreamStyleFromDrama,
  parseDramaMetadata,
};

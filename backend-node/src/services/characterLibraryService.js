// Character library: aligned with Go character_library_service
const path = require('path');
const crypto = require('crypto');
const imageClient = require('./imageClient');
const { aspectRatioToSize } = require('./imageService');
const aiClient = require('./aiClient');
const promptI18n = require('./promptI18n');
const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');
const jimengMaterialHubService = require('./jimengMaterialHubService');
const modelArkAssetConfigService = require('./modelArkAssetConfigService');
const uploadService = require('./uploadService');
const seedance2AssetGuards = require('../utils/seedance2AssetGuards');
const {
  appendSourceIdFilters,
  findExistingLibraryItem,
  insertLibraryItem,
  normalizeSourceId,
  updateLibraryItem: updateExistingLibraryItem,
} = require('./libraryDedup');

function applyStyleOverrideToCfg(cfg, styleOverride) {
  const o = (styleOverride || '').toString().trim();
  if (!o) return cfg;
  return {
    ...cfg,
    style: {
      ...(cfg?.style || {}),
      default_style_zh: o,
      default_style_en: o,
      default_style: o,
    },
  };
}

function appendPrompt(base, extra) {
  const add = (extra || '').toString().trim();
  if (!add) return base;
  const current = (base || '').toString().trim();
  if (!current) return add;
  const lowerCurrent = current.toLowerCase();
  const lowerAdd = add.toLowerCase();
  if (lowerCurrent.includes(lowerAdd)) return current;
  return current + ', ' + add;
}

function generateCharacterImage(db, log, cfg, characterId, modelName, style) {
  const charRow = db.prepare(
    'SELECT id, drama_id, name, appearance, description, negative_prompt FROM characters WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };

  let effectiveCfg = { ...cfg, style: { ...(cfg?.style || {}) } };
  try {
    const meta = drama.metadata ? (typeof drama.metadata === 'string' ? JSON.parse(drama.metadata) : drama.metadata) : null;
    if (meta && meta.aspect_ratio) {
      effectiveCfg.style.default_image_ratio = meta.aspect_ratio;
    }
  } catch (_) {}
  effectiveCfg = mergeCfgStyleWithDrama(effectiveCfg, drama);
  effectiveCfg = applyStyleOverrideToCfg(effectiveCfg, style);

  let prompt = '';
  if (charRow.appearance && String(charRow.appearance).trim()) {
    prompt = String(charRow.appearance);
  } else if (charRow.description && String(charRow.description).trim()) {
    prompt = String(charRow.description);
  } else {
    prompt = charRow.name || '';
  }
  const styleForImage = (effectiveCfg?.style?.default_style_en || effectiveCfg?.style?.default_style || '').trim();
  prompt = appendPrompt(prompt, styleForImage);
  if (!(style && String(style).trim())) {
    prompt = appendPrompt(prompt, effectiveCfg?.style?.default_role_style || '');
  }
  const ratioText = effectiveCfg?.style?.default_role_ratio
    ? String(effectiveCfg.style.default_role_ratio)
    : (effectiveCfg?.style?.default_image_ratio ? 'image ratio: ' + effectiveCfg.style.default_image_ratio : '');
  prompt = appendPrompt(prompt, ratioText);
  // Compute image dimensions dynamically from the project aspect_ratio, falling back to 1920x1920
  let imageSize = null;
  try {
    const meta = drama.metadata ? (typeof drama.metadata === 'string' ? JSON.parse(drama.metadata) : drama.metadata) : null;
    if (meta && meta.aspect_ratio) imageSize = aspectRatioToSize(meta.aspect_ratio);
  } catch (_) {}
  imageSize = imageSize || '1920x1920';
  const userNeg = imageClient.resolveAssetUserNegativeForApi(modelName, charRow.negative_prompt);
  const imageGen = imageClient.createAndGenerateImage(db, log, {
    drama_id: charRow.drama_id,
    character_id: charRow.id,
    prompt,
    model: modelName || undefined,
    size: imageSize,
    quality: 'standard',
    provider: 'openai',
    user_negative_prompt: userNeg || undefined,
  });
  return { ok: true, image_generation: imageGen };
}

function listLibraryItems(db, query) {
  let sql = 'FROM character_libraries WHERE deleted_at IS NULL';
  const params = [];
  if (query.global === '1' || query.global === 1) {
    // Only the global asset library (drama_id IS NULL)
    sql += ' AND drama_id IS NULL';
  } else if (query.drama_id != null && query.drama_id !== '') {
    // This drama's asset library
    sql += ' AND drama_id = ?';
    params.push(Number(query.drama_id));
  }
  if (query.category) {
    sql += ' AND category = ?';
    params.push(query.category);
  }
  if (query.source_type) {
    sql += ' AND source_type = ?';
    params.push(query.source_type);
  }
  sql = appendSourceIdFilters(query, sql, params);
  if (query.keyword) {
    sql += ' AND (name LIKE ? OR description LIKE ?)';
    const k = '%' + query.keyword + '%';
    params.push(k, k);
  }
  const countRow = db.prepare('SELECT COUNT(*) as total ' + sql).get(...params);
  const total = countRow.total || 0;
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.page_size, 10) || 20));
  const offset = (page - 1) * pageSize;
  const rows = db.prepare('SELECT * ' + sql + ' ORDER BY created_at DESC LIMIT ? OFFSET ?').all(...params, pageSize, offset);
  return { items: rows.map(rowToItem), total, page, pageSize };
}

function createLibraryItem(db, log, req) {
  const now = new Date().toISOString();
  const sourceType = req.source_type || 'generated';
  const info = insertLibraryItem(db, 'character_libraries', {
    drama_id: req.drama_id ?? null,
    name: req.name || '',
    category: req.category ?? null,
    image_url: req.image_url || '',
    local_path: req.local_path ?? null,
    description: req.description ?? null,
    tags: req.tags ?? null,
    source_type: sourceType,
    source_id: normalizeSourceId(req.source_id) || null,
    created_at: now,
    updated_at: now,
  });
  log.info('Library item created', { item_id: info.lastInsertRowid });
  return getLibraryItem(db, String(info.lastInsertRowid));
}

function getLibraryItem(db, id) {
  const row = db.prepare('SELECT * FROM character_libraries WHERE id = ? AND deleted_at IS NULL').get(Number(id));
  return row ? rowToItem(row) : null;
}

function updateLibraryItem(db, log, id, req) {
  const row = db.prepare('SELECT id FROM character_libraries WHERE id = ? AND deleted_at IS NULL').get(Number(id));
  if (!row) return null;
  const updates = [];
  const params = [];
  if (req.name != null) { updates.push('name = ?'); params.push(req.name); }
  if (req.category != null) { updates.push('category = ?'); params.push(req.category); }
  if (req.description != null) { updates.push('description = ?'); params.push(req.description); }
  if (req.tags != null) { updates.push('tags = ?'); params.push(req.tags); }
  if (req.image_url != null) { updates.push('image_url = ?'); params.push(req.image_url); }
  if (req.local_path != null) { updates.push('local_path = ?'); params.push(req.local_path); }
  if (req.source_type != null) { updates.push('source_type = ?'); params.push(req.source_type); }
  if (req.source_id != null) { updates.push('source_id = ?'); params.push(normalizeSourceId(req.source_id)); }
  if (updates.length === 0) return getLibraryItem(db, id);
  params.push(new Date().toISOString(), Number(id));
  db.prepare('UPDATE character_libraries SET ' + updates.join(', ') + ', updated_at = ? WHERE id = ?').run(...params);
  log.info('Library item updated', { item_id: id });
  return getLibraryItem(db, id);
}

function deleteLibraryItem(db, log, id) {
  const now = new Date().toISOString();
  const result = db.prepare('UPDATE character_libraries SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, Number(id));
  if (result.changes === 0) return false;
  log.info('Library item deleted', { item_id: id });
  return true;
}

function applyLibraryItemToCharacter(db, log, characterId, libraryItemId) {
  const item = getLibraryItem(db, libraryItemId);
  if (!item) return { ok: false, error: 'library item not found' };
  const charRow = db
    .prepare('SELECT id, drama_id, local_path, image_url, seedance2_asset FROM characters WHERE id = ? AND deleted_at IS NULL')
    .get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };
  seedance2AssetGuards.markStaleOnCharacterMainImageDrift(db, log, charRow, {
    image_url: item.image_url || null,
    local_path: item.local_path || null,
  });
  const now = new Date().toISOString();
  db.prepare('UPDATE characters SET image_url = ?, local_path = ?, updated_at = ? WHERE id = ?').run(
    item.image_url || null,
    item.local_path || null,
    now,
    Number(characterId)
  );
  log.info('Library item applied to character', { character_id: characterId, library_item_id: libraryItemId });
  return { ok: true };
}

function uploadCharacterImage(db, log, characterId, imageUrl, opts = {}) {
  const charRow = db
    .prepare('SELECT id, drama_id, local_path, image_url, seedance2_asset FROM characters WHERE id = ? AND deleted_at IS NULL')
    .get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };
  if (!opts.skipStaleMark) {
    seedance2AssetGuards.markStaleOnCharacterMainImageDrift(db, log, charRow, { image_url: imageUrl });
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE characters SET image_url = ?, updated_at = ? WHERE id = ?').run(imageUrl || null, now, Number(characterId));
  log.info('Character image uploaded', { character_id: characterId });
  return { ok: true };
}

/** local_path → image_url fallback: avoid NOT NULL constraint errors from the old library */
function resolveImageUrl(image_url, local_path) {
  if (image_url && !image_url.startsWith('data:')) return image_url;
  if (local_path) return `/static/${local_path}`;
  return image_url || null;
}

// Add to this drama's asset library (with drama_id)
function addCharacterToLibrary(db, log, characterId, category) {
  const charRow = db.prepare('SELECT * FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };
  if (!charRow.image_url && !charRow.local_path) return { ok: false, error: 'The character has no portrait image yet' };
  const now = new Date().toISOString();
  const imageUrl = resolveImageUrl(charRow.image_url, charRow.local_path);
  const fields = {
    drama_id: charRow.drama_id,
    name: charRow.name,
    category: category ?? null,
    image_url: imageUrl,
    local_path: charRow.local_path || null,
    description: charRow.description || null,
    source_type: 'character',
    source_id: normalizeSourceId(charRow.id),
    updated_at: now,
  };
  const existing = findExistingLibraryItem(db, 'character_libraries', {
    dramaId: charRow.drama_id,
    sourceType: 'character',
    sourceId: charRow.id,
    imageUrl,
    localPath: charRow.local_path,
  });
  if (existing) {
    updateExistingLibraryItem(db, 'character_libraries', existing.id, fields);
    log.info('Character library item reused', { character_id: characterId, drama_id: charRow.drama_id, library_item_id: existing.id });
    return { ok: true, item: getLibraryItem(db, String(existing.id)), duplicated: true };
  }
  const info = insertLibraryItem(db, 'character_libraries', { ...fields, created_at: now });
  log.info('Character added to drama library', { character_id: characterId, drama_id: charRow.drama_id, library_item_id: info.lastInsertRowid });
  return { ok: true, item: getLibraryItem(db, String(info.lastInsertRowid)), duplicated: false };
}

// Add to the global asset library (drama_id = NULL)
function addCharacterToMaterialLibrary(db, log, characterId) {
  const charRow = db.prepare('SELECT * FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  if (!charRow.image_url && !charRow.local_path) return { ok: false, error: 'The character has no portrait image yet' };
  const now = new Date().toISOString();
  const imageUrl = resolveImageUrl(charRow.image_url, charRow.local_path);
  const fields = {
    drama_id: null,
    name: charRow.name,
    image_url: imageUrl,
    local_path: charRow.local_path || null,
    description: charRow.description || null,
    source_type: 'character',
    source_id: normalizeSourceId(charRow.id),
    updated_at: now,
  };
  const existing = findExistingLibraryItem(db, 'character_libraries', {
    dramaId: null,
    sourceType: 'character',
    sourceId: charRow.id,
    imageUrl,
    localPath: charRow.local_path,
  });
  if (existing) {
    updateExistingLibraryItem(db, 'character_libraries', existing.id, fields);
    log.info('Character material library item reused', { character_id: characterId, library_item_id: existing.id });
    return { ok: true, item: getLibraryItem(db, String(existing.id)), duplicated: true };
  }
  const info = insertLibraryItem(db, 'character_libraries', { ...fields, created_at: now });
  log.info('Character added to material library (global)', { character_id: characterId, library_item_id: info.lastInsertRowid });
  return { ok: true, item: getLibraryItem(db, String(info.lastInsertRowid)), duplicated: false };
}

function updateCharacter(db, log, characterId, req) {
  const charRow = db
    .prepare('SELECT id, drama_id, local_path, image_url, seedance2_asset FROM characters WHERE id = ? AND deleted_at IS NULL')
    .get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };
  const updates = [];
  const params = [];
  if (req.name != null) { updates.push('name = ?'); params.push(req.name); }
  if (req.role != null) { updates.push('role = ?'); params.push(req.role); }
  if (req.appearance != null) { updates.push('appearance = ?'); params.push(req.appearance); }
  if (req.personality != null) { updates.push('personality = ?'); params.push(req.personality); }
  if (req.description != null) { updates.push('description = ?'); params.push(req.description); }
  if (req.image_url != null) { updates.push('image_url = ?'); params.push(req.image_url); }
  if (req.local_path != null) { updates.push('local_path = ?'); params.push(req.local_path); }
  if (req.polished_prompt != null) { updates.push('polished_prompt = ?'); params.push(req.polished_prompt); }
  if (req.stages != null) { updates.push('stages = ?'); params.push(typeof req.stages === 'string' ? req.stages : JSON.stringify(req.stages)); }
  if (req.negative_prompt !== undefined) { updates.push('negative_prompt = ?'); params.push(req.negative_prompt); }
  if (updates.length === 0) return { ok: true };
  if (req.image_url != null || req.local_path != null) {
    seedance2AssetGuards.markStaleOnCharacterMainImageDrift(db, log, charRow, {
      image_url: req.image_url != null ? req.image_url : charRow.image_url,
      local_path: req.local_path != null ? req.local_path : charRow.local_path,
    });
  }
  params.push(new Date().toISOString(), characterId);
  db.prepare('UPDATE characters SET ' + updates.join(', ') + ', updated_at = ? WHERE id = ?').run(...params);
  log.info('Character updated', { character_id: characterId });
  return { ok: true };
}

function deleteCharacter(db, log, characterId) {
  const charRow = db.prepare('SELECT id, drama_id FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!drama) return { ok: false, error: 'unauthorized' };
  const now = new Date().toISOString();
  db.prepare('UPDATE characters SET deleted_at = ? WHERE id = ?').run(now, Number(characterId));
  log.info('Character deleted', { id: characterId });
  return { ok: true };
}

/**
 * Batch-generate character images (aligned with Go BatchGenerateCharacterImages: start a separate async task and generate for each character)
 */
function batchGenerateCharacterImages(db, log, cfg, characterIds, modelName, style) {
  const ids = Array.isArray(characterIds) ? characterIds.map((id) => String(id)) : [];
  if (ids.length === 0) return { ok: false, error: 'character_ids cannot be empty' };
  if (ids.length > 10) return { ok: false, error: 'At most 10 characters per batch' };
  log.info('Starting batch character four-view generation', { count: ids.length, model: modelName, character_ids: ids });
  // Start a separate async task per character, without blocking the response
  for (const characterId of ids) {
    const charId = characterId;
    setImmediate(async () => {
      try {
        const out = await generateCharacterFourViewImage(db, log, cfg, charId, modelName, style);
        if (!out.ok) {
          log.warn('Batch character four-view skip', { character_id: charId, error: out.error });
          return;
        }
        log.info('Batch character four-view submitted', { character_id: charId, image_gen_id: out.image_generation ? out.image_generation.id : null });
      } catch (err) {
        log.error('Batch character four-view failed', { character_id: charId, error: err.message });
      }
    });
  }
  log.info('Batch character four-view tasks queued', { total: ids.length });
  return { ok: true, count: ids.length };
}

function rowToItem(r) {
  return {
    id: r.id,
    drama_id: r.drama_id ?? null,
    name: r.name,
    category: r.category,
    image_url: r.image_url,
    local_path: r.local_path,
    description: r.description,
    tags: r.tags,
    source_type: r.source_type || 'generated',
    source_id: r.source_id || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

/**
 * Character four-view generation: two-step flow
 * Step 1: the text AI converts appearance into a standard four-view drawing description
 * Step 2: the image AI generates a 16:9 four-panel character reference image from the description
 */
/**
 * Assemble the final image generation prompt (layout instructions + character description + style + hard requirements)
 * This is the complete prompt actually sent to the image AI, matching the polished_prompt field content.
 */
/**
 * Detect gender from the description text, to emphasize it in the English constraints and prevent the image AI from generating the wrong gender.
 * @returns {'MALE'|'FEMALE'|null}
 */
function detectGenderFromDescription(text) {
  if (!text) return null;
  const t = text;

  // ── Layer 1: most explicit gender words ───────────────────────────────────────────
  if (/男性|男生|男孩|男人|帅哥|先生/.test(t)) return 'MALE';
  if (/女性|女生|女孩|女人|美女|小姐|女士/.test(t)) return 'FEMALE';

  // ── Layer 2: kinship/titles (compound words, very low false-positive rate)────────────────────────
  // Male: older brother / elder brother / younger brother /
  //     father / grandfather / uncle
  if (/哥哥|大哥|二哥|老哥|小哥|兄长|兄弟|弟弟|老弟|小弟|爸爸|父亲|老爸|爷爷|老爷|叔叔|伯伯|舅舅/.test(t)) return 'MALE';
  // Female: older sister / younger sister / mother /
  //     grandmother / aunt
  if (/姐姐|大姐|二姐|老姐|小姐姐|妹妹|小妹|大妹|妈妈|母亲|老妈|奶奶|姑姑|婶婶|阿姨/.test(t)) return 'FEMALE';

  // ── Layer 3: role-position words ──────────────────────────────────────────────
  if (/男主|男二|男三|男配|男反|男一号/.test(t)) return 'MALE';
  if (/女主|女二|女三|女配|女反|女一号/.test(t)) return 'FEMALE';

  // ── Layer 4: common Chinese name patterns ───────────────────────────────────────
  // "Xiao/Da/Lao/A + typical male characters"
  // Typical male name characters: Ming, Gang, Qiang, Lei, Jun, Yong, Peng, Long, Wei, Chao, Hao, Jie, Hao, Yu, Xuan, Bo, Yuan, Zhi, Feng, Tao
  if (/小明|小刚|小强|小磊|小军|小勇|小鹏|小龙|小伟|小超|小豪|小杰|小浩|小宇|小轩|小博|小远|小志|小峰|小涛|大壮|阿强|阿勇|阿明|阿刚|阿豪|老刚|老强/.test(t)) return 'MALE';
  // "Xiao/Da/Lao/A + typical female characters"
  // Typical female name characters: Mei, Hong, Hua, Li, Yan, Fang, Ying, Min, Jing, Juan, Hui, Mei, Xiang, Xiu, Ling, Ping, Yun, Xue, Ying, Qing
  if (/小美|小红|小花|小丽|小燕|小芳|小英|小敏|小静|小娟|小慧|小梅|小香|小秀|小玲|小萍|小云|小雪|小莹|小晴|阿美|阿花|阿丽|阿燕|阿芳|阿英|阿梅/.test(t)) return 'FEMALE';

  // ── Layer 5: single-character titles (last, to avoid false positives)───────────────────────────
  // Only match when used alone as a title (with Chinese-character boundaries or punctuation around it)
  if (/[（(【「\s：:]哥[）)】」\s,，。！!]|^哥[,，。]|[他]哥\b/.test(t)) return 'MALE';

  // ── Layer 6: English fallback ────────────────────────────────────────────────
  if (/\b(male|man|boy|gentleman|he|his)\b/i.test(t)) return 'MALE';
  if (/\b(female|woman|girl|lady|she|her)\b/i.test(t)) return 'FEMALE';

  return null;
}

/**
 * @param {string} fourViewDescription the four-view character description polished by the text AI
 * @param {string} [styleEn] default_style_en or fallback default_style
 * @param {string} [styleZh] default_style_zh (may equal en; when identical, the English line is not repeated)
 */
function buildFourViewImagePrompt(fourViewDescription, styleEn, styleZh) {
  const imageLayoutInstruction = promptI18n.getRoleGenerateImagePrompt();
  const zh = (styleZh || '').trim();
  const en = (styleEn || '').trim();

  const styleLines = [];
  if (zh) styleLines.push(`[Art style — top priority] Unified across the four panels: ${zh}`);
  if (en && en !== zh) styleLines.push(`MANDATORY ART STYLE (all 4 panels): ${en}.`);
  else if (en && !zh) styleLines.push(`MANDATORY ART STYLE (all 4 panels): ${en}.`);
  const styleHeader = styleLines.length ? `${styleLines.join('\n')}\n\n` : '';

  const gender = detectGenderFromDescription(fourViewDescription);
  const genderEnforcement = gender === 'MALE'
    ? 'GENDER: male only — masculine build and facial features; do not feminize.'
    : gender === 'FEMALE'
      ? 'GENDER: female only — feminine build and facial features; do not masculinize.'
      : '';

  const tailParts = [];
  if (genderEnforcement) tailParts.push(genderEnforcement);
  if (zh || en) tailParts.push(`Reiterate: same art style as above (${en || zh}).`);
  const tail = tailParts.length ? `\n\n---\n\n${tailParts.join(' ')}` : '';

  return `${styleHeader}${imageLayoutInstruction}\n\n---\n\n${fourViewDescription}${tail}`;
}

/**
 * Only generate (and save) the character four-view prompt; do not trigger image generation.
 * Called by the frontend "Generate prompt" button, or asynchronously in the background after character extraction.
 * @returns {{ ok: boolean, polished_prompt?: string, error?: string }}
 */
async function generateCharacterPromptOnly(db, log, cfg, characterId, modelName, style) {
  const charRow = db.prepare(
    'SELECT id, drama_id, name, appearance, description FROM characters WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };

  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull || {});
  mergedCfg = applyStyleOverrideToCfg(mergedCfg, style);

  let appearanceText = '';
  if (charRow.appearance && String(charRow.appearance).trim()) {
    appearanceText = String(charRow.appearance).trim();
  } else if (charRow.description && String(charRow.description).trim()) {
    appearanceText = String(charRow.description).trim();
  } else {
    appearanceText = charRow.name || '';
  }

  const systemPrompt = promptI18n.getRolePolishPrompt(mergedCfg);
  const userPrompt = `Character name: ${charRow.name}\n\nCharacter description: \n${appearanceText}`;

  log.info('[Four-view prompt] Generation started', { character_id: characterId, name: charRow.name });

  let fourViewDescription;
  try {
    fourViewDescription = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      scene_key: 'role_image_polish',
      model: modelName || undefined,
      max_tokens: 4000,
    });
  } catch (err) {
    log.error('[Four-view prompt] Text AI failed, falling back to the appearance description', { error: err.message });
    fourViewDescription = appearanceText;
  }

  const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
  const styleZh = (mergedCfg.style.default_style_zh || '').trim();
  const polishedPrompt = buildFourViewImagePrompt(fourViewDescription, styleEn, styleZh);

  // Save to characters.polished_prompt
  db.prepare('UPDATE characters SET polished_prompt = ?, updated_at = ? WHERE id = ?').run(
    polishedPrompt, new Date().toISOString(), Number(characterId)
  );

  log.info('[Four-view prompt] Generated and saved', { character_id: characterId, length: polishedPrompt.length });
  return { ok: true, polished_prompt: polishedPrompt };
}

async function generateCharacterFourViewImage(db, log, cfg, characterId, modelName, style) {
  const charRow = db.prepare(
    'SELECT id, drama_id, name, appearance, description, polished_prompt, negative_prompt FROM characters WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(charRow.drama_id);
  if (!dramaFull) return { ok: false, error: 'unauthorized' };

  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull);
  mergedCfg = applyStyleOverrideToCfg(mergedCfg, style);
  let imagePrompt;

  if (charRow.polished_prompt && String(charRow.polished_prompt).trim()) {
    // Use the saved prompt directly (the user may have edited it)
    imagePrompt = String(charRow.polished_prompt).trim();
    log.info('[Four-view] Using the saved polished_prompt, skipping the text AI', { character_id: characterId });
  } else {
    // No pre-generated prompt; generate one temporarily (same logic as generateCharacterPromptOnly)
    let appearanceText = '';
    if (charRow.appearance && String(charRow.appearance).trim()) {
      appearanceText = String(charRow.appearance).trim();
    } else if (charRow.description && String(charRow.description).trim()) {
      appearanceText = String(charRow.description).trim();
    } else {
      appearanceText = charRow.name || '';
    }

    const systemPrompt = promptI18n.getRolePolishPrompt(mergedCfg);
    const userPrompt = `Character name: ${charRow.name}\n\nCharacter description: \n${appearanceText}`;

    log.info('[Four-view] Step1: generating the four-view prompt', { character_id: characterId, name: charRow.name });

    let fourViewDescription;
    try {
      fourViewDescription = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
        scene_key: 'role_image_polish',
        model: modelName || undefined,
        max_tokens: 4000,
      });
    } catch (err) {
      log.error('[Four-view] Step1 text AI failed, falling back to the appearance description directly', { error: err.message });
      fourViewDescription = appearanceText;
    }

    const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
    const styleZh = (mergedCfg.style.default_style_zh || '').trim();
    imagePrompt = buildFourViewImagePrompt(fourViewDescription, styleEn, styleZh);

    // Save it as well, for reuse next time
    try {
      db.prepare('UPDATE characters SET polished_prompt = ?, updated_at = ? WHERE id = ?').run(
        imagePrompt, new Date().toISOString(), Number(characterId)
      );
    } catch (_) {}

    log.info('[Four-view] Step1 done, starting Step2 image generation', { character_id: characterId });
  }

  const userNeg = imageClient.resolveAssetUserNegativeForApi(modelName, charRow.negative_prompt);
  const imageGen = imageClient.createAndGenerateImage(db, log, {
    drama_id: charRow.drama_id,
    character_id: charRow.id,
    prompt: imagePrompt,
    model: modelName || undefined,
    size: '1792x1024',
    quality: 'standard',
    provider: 'openai',
    user_negative_prompt: userNeg || undefined,
  });

  log.info('[Four-view] Step2 image generation task submitted', { character_id: characterId, image_gen_id: imageGen?.id });

  return { ok: true, image_generation: imageGen };
}

/**
 * Extract the appearance description back from the character's existing image and update the appearance field.
 */
async function extractAppearanceFromImage(db, log, cfg, characterId) {
  const { generateTextWithVision, resolveEntityImageSource, EXTRACT_PROMPTS } = require('./aiClient');

  const charRow = db.prepare(
    'SELECT id, name, image_url, local_path, extra_images, ref_image FROM characters WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };

  const imgSrc = resolveEntityImageSource(charRow, cfg);
  if (!imgSrc) return { ok: false, error: 'This character has no reference image yet; please upload one first' };

  const { system: systemPrompt, user: userFn } = EXTRACT_PROMPTS.character;
  const userPrompt = userFn(charRow.name);

  const { isRefusalResponse } = require('./aiClient');
  let appearance;
  try {
    appearance = await generateTextWithVision(db, log, 'text', userPrompt, systemPrompt, imgSrc, { max_tokens: 2000 });
  } catch (err) {
    log.error('[extractAppearanceFromImage] AI call failed', { characterId, error: err.message });
    const errMsg = /image|vision|visual|multimodal/i.test(err.message)
      ? `The AI model does not support image recognition; please use a vision-capable model in "AI Config" (e.g. GPT-4o, Gemini 1.5)[original error: ${err.message.slice(0, 120)}]`
      : `AI analysis failed: ${err.message}`;
    return { ok: false, error: errMsg };
  }

  if (isRefusalResponse(appearance)) {
    log.warn('[extractAppearanceFromImage] Model refused to describe a real person', { characterId, result: appearance });
    return { ok: false, error: 'The model refused to describe the facial features of the person in the image due to safety policy. Suggestions: 1) use a Gemini model (fewer restrictions); 2) fill in the appearance description manually; 3) upload a cartoon/illustration-style reference image.' };
  }

  db.prepare('UPDATE characters SET appearance = ?, updated_at = ? WHERE id = ?')
    .run(appearance, new Date().toISOString(), Number(characterId));

  log.info('[extractAppearanceFromImage] Appearance extracted successfully', { characterId, appearance_len: appearance.length });
  return { ok: true, appearance };
}

/**
 * Build an http(s) image URL the asset library can fetch: prefer the character main image if it is already a direct link; otherwise compose storage.base_url + local_path (consistent with the either/or logic of image host vs. Jimeng-returned direct links)
 */
function buildCharacterPublicImageUrlForHub(charRow, cfg) {
  const img = (charRow.image_url || '').toString().trim();
  const lp = (charRow.local_path || '').toString().trim();
  const baseRaw = (cfg?.storage?.base_url || '').toString().trim();
  const publicBase = baseRaw.replace(/\/$/, '');

  if (/^https?:\/\//i.test(img)) {
    return { ok: true, url: img };
  }
  if (!publicBase) {
    return {
      ok: false,
      error:
        'The character main image is not an http(s) direct link and storage.base_url is not configured, so no fetchable asset-library image URL can be built (set the main image to an image-host / Jimeng-returned address, or configure this service\'s public static-asset base_url)',
    };
  }
  if (lp) {
    const pathPart = lp.replace(/^\/+/, '');
    return { ok: true, url: `${publicBase}/${pathPart}` };
  }
  if (img.startsWith('/')) {
    if (publicBase.endsWith('/static') && img.startsWith('/static/')) {
      return { ok: true, url: publicBase + img.slice('/static'.length) };
    }
    const m = publicBase.match(/^(https?:\/\/[^/]+)/i);
    if (m) return { ok: true, url: m[1] + img };
  }
  const fallback = resolveImageUrl(charRow.image_url, charRow.local_path);
  if (/^https?:\/\//i.test(fallback)) return { ok: true, url: fallback };
  return { ok: false, error: 'The character has no image usable by the asset library (needs an http(s) image link or local_path + public base_url)' };
}

function storageRootPath(cfg) {
  const raw = (cfg?.storage?.local_path || './data/storage').toString();
  return path.isAbsolute(raw) ? raw : path.join(process.cwd(), raw);
}

/** Cloud asset library cannot fetch: non-http(s), data:, localhost, common intranet addresses, etc. */
function isNonPublicMaterialHubUrl(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  if (s.startsWith('data:')) return true;
  if (!/^https?:\/\//i.test(s)) return true;
  try {
    const { hostname } = new URL(s);
    const h = String(hostname || '').toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]' || h === '::1') return true;
    if (/^192\.168\./.test(h)) return true;
    if (/^10\./.test(h)) return true;
    const m = /^172\.(\d+)\./.exec(h);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= 16 && n <= 31) return true;
    }
  } catch (_) {
    return true;
  }
  return false;
}

/** Consistent with the image_proxy_cache convention: use the relative path as the key when local_path exists; otherwise use a URL hash to avoid collisions */
function materialHubProxyCacheKey(charRow, imageUrl) {
  const lp = (charRow.local_path || '').toString().trim().replace(/^\/+/, '');
  if (lp) return lp;
  return `sd2char:url:${crypto.createHash('sha256').update(String(imageUrl)).digest('hex').slice(0, 48)}`;
}

function isHubDownloadMediaError(msg) {
  return /DownloadFailed|download media|accessible|拉取|下载|tos: request error|fetch-object/i.test(String(msg || ''));
}

function isHubAuthTokenError(msg) {
  return /无效的\s*token|invalid\s*token|unauthorized|401/i.test(String(msg || ''));
}

function formatSd2HubError(errMsg, hubCtx) {
  let out = String(errMsg || 'Asset library failed to create the asset');
  if (!isHubAuthTokenError(out)) return out;
  const diag = hubCtx?.hubAuthDiag || {};
  const parts = [
    `The Jimeng 2 asset library rejected the current token (${out}).`,
    'In "AI Config" → "Jimeng 2 character auth", re-paste the exact key that passed the curl test and click Save (no Bearer prefix, no extra spaces).',
    'Before saving, you can verify with "List assets"; if listing succeeds but SD2 still fails, the config was not saved or multiple configs exist without a default.',
  ];
  if (diag.db_config_id != null) parts.push(`Current config read: id=${diag.db_config_id}${diag.db_config_name ? `"${diag.db_config_name}"` : ''}。`);
  const fp = diag.token_fingerprint || hubCtx?.tokenFingerprint;
  if (fp) parts.push(`Token fingerprint: ${fp} (compare with the first/last characters of the Bearer key that passed the curl test).`);
  return parts.join('');
}

/**
 * localhost / intranet / relative URLs, etc.: check image_proxy_cache first; on a miss, read the local file and upload it to the image host for the Jimeng asset library to fetch.
 * @param {{ forceLocalProxy?: boolean }} [opts] - when true, skip direct links and force uploading via local_path to the image host (retry when the gateway fails to fetch Volcengine/TOS, etc.)
 */
async function ensurePublicRegisterImageUrlForMaterialHub(db, log, cfg, charRow, imageUrl, opts = {}) {
  const forceLocalProxy = !!opts.forceLocalProxy;
  if (!forceLocalProxy && !isNonPublicMaterialHubUrl(imageUrl)) {
    return { ok: true, url: imageUrl, via: 'direct' };
  }
  const cacheKey = materialHubProxyCacheKey(charRow, imageUrl);
  const cached = await imageClient.getProxyCacheValidated(db, cacheKey, log, `sd2_char_${charRow.id}`);
  if (cached) {
    log.info('[SD2 auth] Using image-host cached URL', { character_id: charRow.id, cache_key: cacheKey });
    return { ok: true, url: cached, via: 'cache' };
  }
  const storagePath = storageRootPath(cfg);
  const localRef = (charRow.local_path || '').toString().trim() || imageUrl;
  const proxyUrl = await uploadService.uploadLocalImageToProxy(storagePath, localRef, log, `sd2_char_${charRow.id}`);
  if (!proxyUrl) {
    return {
      ok: false,
      error:
        'The character image is a local or intranet address; uploading to the relay image host failed (please confirm the file exists under storage.local_path and the image_proxy config works)',
    };
  }
  imageClient.setProxyCache(db, cacheKey, proxyUrl);
  log.info('[SD2 auth] Uploaded to the image host for the asset library to fetch', { character_id: charRow.id, cache_key: cacheKey });
  return { ok: true, url: proxyUrl, via: 'upload' };
}

function readSeedance2AssetJson(text) {
  if (!text) return null;
  try {
    return typeof text === 'string' ? JSON.parse(text) : text;
  } catch (_) {
    return null;
  }
}

function resolveSd2RegisterProvider(cfg, db, log) {
  const hubCtx = jimengMaterialHubService.buildHubContext(cfg, db, log);
  if (hubCtx.token) return { provider: 'hub', hubCtx };
  const arkCtx = modelArkAssetConfigService.buildModelArkContext(db, log);
  if (arkCtx.ready) return { provider: 'model_ark', arkCtx };
  return { provider: null, hubCtx, arkCtx };
}

function sd2ConfigMissingError(hubCtx, arkCtx) {
  const parts = [
    'SD2 auth is not configured; in "AI Config", choose one of the following:',
    '1) Add "Jimeng 2 character auth" (gateway URL + token);',
    '2) Or in "SD2 asset management", click "Save to AI Config" and fill in the AK/SK and default asset group Id.',
  ];
  if (arkCtx?.diag?.missing) {
    parts.push(`(ModelArk config incomplete: missing ${arkCtx.diag.missing})`);
  }
  if (!hubCtx?.token && arkCtx?.diag?.db_model_ark_row_found === false) {
    parts.push('(No saved ModelArk asset library config found)');
  }
  return parts.join('');
}

async function prepareCharacterRegisterImage(db, log, cfg, characterId) {
  const charRow = db.prepare('SELECT * FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  if (!charRow.image_url && !charRow.local_path) {
    return { ok: false, error: 'The character has no portrait image yet' };
  }
  const urlOut = buildCharacterPublicImageUrlForHub(charRow, cfg);
  if (!urlOut.ok) return urlOut;
  const imageUrl = urlOut.url;
  if (String(imageUrl).startsWith('data:')) {
    return { ok: false, error: 'base64 image registration is not supported; please use an upload or an external image link first' };
  }
  const pub = await ensurePublicRegisterImageUrlForMaterialHub(db, log, cfg, charRow, imageUrl);
  if (!pub.ok) return pub;
  return {
    ok: true,
    charRow,
    imageUrl,
    registerImageUrl: pub.url,
    pub,
    assetName: String(charRow.name || 'role').replace(/\s+/g, '').slice(0, 12) || 'role',
  };
}

function buildSeedance2BasePayload(charRow, assetId, created, registerImageUrl, sd2Provider) {
  const now = new Date().toISOString();
  const certifiedLp = seedance2AssetGuards.normalizeStorageRelPath(charRow.local_path || '') || null;
  const certifiedImg = (charRow.image_url || '').toString().trim() || null;
  return {
    hub_asset_id: assetId,
    asset_url: created.asset_url || modelArkAssetConfigService.assetUrlForVideo(created) || null,
    status: created.status || 'processing',
    source_image_url: registerImageUrl,
    certified_local_path: certifiedLp,
    certified_image_url: certifiedImg,
    sd2_provider: sd2Provider,
    character_display: {
      name: charRow.name || '',
      appearance: (charRow.appearance || '').slice(0, 500) || null,
      description: (charRow.description || '').slice(0, 500) || null,
    },
    updated_at: now,
  };
}

async function registerCharacterViaJimengHub(db, log, cfg, characterId, hubCtx, prep) {
  const { charRow, imageUrl, registerImageUrl: initialUrl, pub, assetName } = prep;
  let registerImageUrl = initialUrl;
  const registerUrlLooksPrivate = isNonPublicMaterialHubUrl(imageUrl);
  log.info('[SD2 auth][hub] Request parameter summary', {
    character_id: Number(characterId),
    character_name: charRow.name,
    drama_id: charRow.drama_id,
    resolved_register_image_url: String(registerImageUrl).slice(0, 500),
    hub_gateway: hubCtx.baseUrl,
    hub_auth_diag: hubCtx.hubAuthDiag || null,
    asset_name: assetName,
    register_url_looks_private_host: registerUrlLooksPrivate,
  });

  let createRes = await jimengMaterialHubService.createImageAsset(hubCtx, { url: registerImageUrl, name: assetName }, log);
  if (!createRes.ok && isHubDownloadMediaError(createRes.error) && pub.via === 'direct' && charRow.local_path) {
    const proxyRetry = await ensurePublicRegisterImageUrlForMaterialHub(db, log, cfg, charRow, imageUrl, {
      forceLocalProxy: true,
    });
    if (proxyRetry.ok && proxyRetry.url && proxyRetry.url !== registerImageUrl) {
      registerImageUrl = proxyRetry.url;
      createRes = await jimengMaterialHubService.createImageAsset(hubCtx, { url: registerImageUrl, name: assetName }, log);
    }
  }
  if (!createRes.ok) {
    let errMsg = formatSd2HubError(createRes.error, hubCtx);
    if (isHubDownloadMediaError(createRes.error)) {
      errMsg +=
        ' [Note]The asset library accesses your submitted "image URL" from the cloud. Volcengine/Jimeng temporary links often cannot be fetched by the gateway; this service already tried uploading the local image to the relay image host; if it still fails, check whether the local_path file exists, whether the image host works, or switch to a public direct link such as a Baidu image host.';
    }
    return { ok: false, error: errMsg };
  }
  const created = createRes.data;
  const assetId = created.id;
  if (!assetId) return { ok: false, error: 'The asset library returned no asset id' };

  const basePayload = buildSeedance2BasePayload(charRow, assetId, created, registerImageUrl, 'hub');
  db.prepare('UPDATE characters SET seedance2_asset = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(basePayload),
    basePayload.updated_at,
    Number(characterId)
  );

  const poll = await jimengMaterialHubService.pollAssetUntilSettled(hubCtx, assetId, {
    maxMs: hubCtx.poll_max_ms != null ? Number(hubCtx.poll_max_ms) : 120000,
    intervalMs: hubCtx.poll_interval_ms != null ? Number(hubCtx.poll_interval_ms) : 2000,
    log,
  });
  if (!poll.ok) return { ok: false, error: poll.error };
  const settled = poll.asset || created;
  const nextPayload = {
    ...basePayload,
    asset_url: settled.asset_url ?? basePayload.asset_url,
    status: settled.status || basePayload.status,
    hub_url: settled.url || created.url || null,
    poll_timed_out: !!poll.timedOut,
    updated_at: new Date().toISOString(),
  };
  db.prepare('UPDATE characters SET seedance2_asset = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(nextPayload),
    nextPayload.updated_at,
    Number(characterId)
  );
  log.info('[SD2 auth][hub] Asset registered', { characterId, hub_asset_id: assetId, status: nextPayload.status });
  return { ok: true, seedance2_asset: nextPayload };
}

async function registerCharacterViaModelArk(db, log, cfg, characterId, arkCtx, prep) {
  const { charRow, imageUrl, registerImageUrl: initialUrl, pub, assetName } = prep;
  let registerImageUrl = initialUrl;
  log.info('[SD2 auth][model_ark] Request parameter summary', {
    character_id: Number(characterId),
    character_name: charRow.name,
    drama_id: charRow.drama_id,
    resolved_register_image_url: String(registerImageUrl).slice(0, 500),
    asset_group_id: arkCtx.assetGroupId,
    auth_mode: arkCtx.diag?.auth_mode,
    asset_name: assetName,
  });

  let createRes = await modelArkAssetConfigService.createImageAsset(
    arkCtx,
    { url: registerImageUrl, name: assetName },
    log
  );
  if (!createRes.ok && isHubDownloadMediaError(createRes.error) && pub.via === 'direct' && charRow.local_path) {
    const proxyRetry = await ensurePublicRegisterImageUrlForMaterialHub(db, log, cfg, charRow, imageUrl, {
      forceLocalProxy: true,
    });
    if (proxyRetry.ok && proxyRetry.url && proxyRetry.url !== registerImageUrl) {
      registerImageUrl = proxyRetry.url;
      createRes = await modelArkAssetConfigService.createImageAsset(
        arkCtx,
        { url: registerImageUrl, name: assetName },
        log
      );
    }
  }
  if (!createRes.ok) {
    return {
      ok: false,
      error: `ModelArk failed to create the asset: ${String(createRes.error || '').slice(0, 1500)}`,
    };
  }
  const created = createRes.data;
  const assetId = created.id;
  if (!assetId) return { ok: false, error: 'ModelArk returned no asset Id' };

  const basePayload = buildSeedance2BasePayload(charRow, assetId, created, registerImageUrl, 'model_ark');
  db.prepare('UPDATE characters SET seedance2_asset = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(basePayload),
    basePayload.updated_at,
    Number(characterId)
  );

  const poll = await modelArkAssetConfigService.pollAssetUntilSettled(arkCtx, assetId, { log });
  if (!poll.ok) return { ok: false, error: poll.error };
  const settled = poll.asset || created;
  const nextPayload = {
    ...basePayload,
    asset_url: settled.asset_url ?? basePayload.asset_url,
    status: settled.status || basePayload.status,
    poll_timed_out: !!poll.timedOut,
    updated_at: new Date().toISOString(),
  };
  db.prepare('UPDATE characters SET seedance2_asset = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(nextPayload),
    nextPayload.updated_at,
    Number(characterId)
  );
  log.info('[SD2 auth][model_ark] Asset registered', { characterId, hub_asset_id: assetId, status: nextPayload.status });
  return { ok: true, seedance2_asset: nextPayload };
}

/**
 * Register the character main image as a Seedance 2.0 asset reference.
 * Prefer Jimeng 2 character auth (hub); otherwise use the saved official ModelArk asset library config.
 */
async function registerCharacterJimengMaterialAsset(db, log, cfg, characterId) {
  const route = resolveSd2RegisterProvider(cfg, db, log);
  if (!route.provider) {
    return { ok: false, error: sd2ConfigMissingError(route.hubCtx, route.arkCtx) };
  }
  const prep = await prepareCharacterRegisterImage(db, log, cfg, characterId);
  if (!prep.ok) return prep;
  if (route.provider === 'hub') {
    return registerCharacterViaJimengHub(db, log, cfg, characterId, route.hubCtx, prep);
  }
  return registerCharacterViaModelArk(db, log, cfg, characterId, route.arkCtx, prep);
}

async function refreshCharacterJimengMaterialAsset(db, log, cfg, characterId) {
  const charRow = db.prepare('SELECT id, seedance2_asset FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(characterId));
  if (!charRow) return { ok: false, error: 'character not found' };
  const prev = readSeedance2AssetJson(charRow.seedance2_asset);
  const assetId = prev?.hub_asset_id;
  if (!assetId) {
    return { ok: false, error: 'No asset id obtained yet; please complete SD2 auth first' };
  }

  const provider = String(prev?.sd2_provider || '').toLowerCase() === 'model_ark' ? 'model_ark' : 'hub';
  let settled;
  if (provider === 'model_ark') {
    const arkCtx = modelArkAssetConfigService.buildModelArkContext(db, log);
    if (!arkCtx.ready) {
      return { ok: false, error: 'No valid ModelArk asset library config found; cannot refresh the auth status' };
    }
    const r = await modelArkAssetConfigService.getAsset(arkCtx, assetId, log);
    if (!r.ok) return { ok: false, error: r.error };
    settled = r.data;
  } else {
    const hubCtx = jimengMaterialHubService.buildHubContext(cfg, db, log);
    if (!hubCtx.token) {
      return { ok: false, error: 'Jimeng 2 character auth is not configured: please fill in the token in "AI Config"' };
    }
    const r = await jimengMaterialHubService.getAsset(hubCtx, assetId, log);
    if (!r.ok) return { ok: false, error: r.error };
    settled = r.data;
  }

  const now = new Date().toISOString();
  const nextPayload = {
    ...(prev && typeof prev === 'object' ? prev : {}),
    hub_asset_id: assetId,
    asset_url: settled.asset_url ?? prev?.asset_url ?? modelArkAssetConfigService.assetUrlForVideo(settled) ?? null,
    status: settled.status || prev?.status || 'processing',
    hub_url: settled.url ?? prev?.hub_url ?? null,
    sd2_provider: provider,
    updated_at: now,
  };
  db.prepare('UPDATE characters SET seedance2_asset = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(nextPayload),
    now,
    Number(characterId)
  );
  return { ok: true, seedance2_asset: nextPayload };
}

module.exports = {
  listLibraryItems,
  createLibraryItem,
  getLibraryItem,
  updateLibraryItem,
  deleteLibraryItem,
  applyLibraryItemToCharacter,
  uploadCharacterImage,
  addCharacterToLibrary,
  addCharacterToMaterialLibrary,
  updateCharacter,
  deleteCharacter,
  generateCharacterImage,
  batchGenerateCharacterImages,
  generateCharacterFourViewImage,
  generateCharacterPromptOnly,
  extractAppearanceFromImage,
  registerCharacterJimengMaterialAsset,
  refreshCharacterJimengMaterialAsset,
};

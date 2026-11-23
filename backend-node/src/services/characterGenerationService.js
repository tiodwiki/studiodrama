
const taskService = require('./taskService');
const aiClient = require('./aiClient');
const promptI18n = require('./promptI18n');
const { safeParseAIJSON, extractFirstArray } = require('../utils/safeJson');
const characterLibraryService = require('./characterLibraryService');
const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');

/**
 * Extract 6-layer visual anchors from a character's appearance description and write them to characters.identity_anchors
 * Runs async in the background; does not block the main character generation flow
 */
async function enrichIdentityAnchors(db, log, characterId, appearance) {
  if (!appearance || !String(appearance).trim()) return;
  try {
    const systemPrompt = promptI18n.getIdentityAnchorsPrompt();
    const userPrompt = `Character appearance description:\n${appearance}`;
    const raw = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      scene_key: 'identity_anchors',
      max_tokens: 800,
      temperature: 0.1,
    });
    const anchors = safeParseAIJSON(raw, log);
    if (!anchors || typeof anchors !== 'object') return;
    const colorPalette = anchors.color_anchors ? JSON.stringify(Object.values(anchors.color_anchors)) : null;
    db.prepare(
      'UPDATE characters SET identity_anchors = ?, color_palette = ?, updated_at = ? WHERE id = ?'
    ).run(JSON.stringify(anchors), colorPalette, new Date().toISOString(), characterId);
    log.info('[Anchors] identity_anchors extraction done', { character_id: characterId });
  } catch (err) {
    log.warn('[Anchors] identity_anchors extraction failed', { character_id: characterId, error: err.message });
  }
}

async function processCharacterGeneration(db, cfg, log, taskID, req) {
  taskService.updateTaskStatus(db, taskID, 'processing', 0, 'Generating characters...');
  let outlineText = req.outline || '';

  // Read the drama's style and metadata.aspect_ratio, overriding the global cfg
  let effectiveCfg = cfg;
  const dramaRow = db.prepare('SELECT id, title, description, genre, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(Number(req.drama_id));
  if (!dramaRow) {
    taskService.updateTaskStatus(db, taskID, 'failed', 0, 'Script info does not exist');
    return;
  }
  try {
    let next = { ...cfg, style: { ...(cfg?.style || {}) } };
    if (dramaRow.metadata) {
      const meta = typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
      if (meta && meta.aspect_ratio) {
        next.style.default_image_ratio = meta.aspect_ratio;
      }
    }
    effectiveCfg = mergeCfgStyleWithDrama(next, dramaRow);
  } catch (_) {}

  if (!outlineText) {
    outlineText = promptI18n.formatUserPrompt(
      effectiveCfg,
      'drama_info_template',
      dramaRow.title || '',
      dramaRow.description || '',
      dramaRow.genre || ''
    );
  }
  const userPrompt = promptI18n.formatUserPrompt(effectiveCfg, 'character_request', outlineText);
  const systemPrompt = promptI18n.getCharacterExtractionPrompt(effectiveCfg);
  const temperature = req.temperature != null ? req.temperature : 0.7;

  // Fixed 6000 tokens: enough for about 10-12 characters (roughly 400-500 tokens each)
  // repairTruncatedJsonArray handles extreme truncation cases as a fallback
  const maxTokensForChars = 6000;

  let text;
  try {
    text = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      scene_key: 'role_extraction',
      model: req.model || undefined,
      temperature,
      max_tokens: maxTokensForChars,
    });
  } catch (err) {
    log.error('Character generation AI failed', { error: err.message, task_id: taskID });
    taskService.updateTaskStatus(db, taskID, 'failed', 0, 'AI generation failed: ' + err.message);
    return;
  }

  console.log('[Character generation] Raw AI response:\n' + text);

  let result;
  try {
    const parsed = safeParseAIJSON(text, log);
    result = extractFirstArray(parsed) || [];
  } catch (err) {
    log.error('Character generation parse failed', { error: err.message, task_id: taskID });
    console.error('[Character generation] JSON parsing failed, raw content:\n' + text);
    taskService.updateTaskStatus(db, taskID, 'failed', 0, 'Failed to parse the AI result');
    return;
  }

  const dramaId = Number(req.drama_id);
  const now = new Date().toISOString();

  // When extracting characters from the script again, first clear this episode's linked characters to avoid accumulating on old data; only soft-delete character rows no longer referenced by any episode
  if (req.episode_id) {
    const episodeId = Number(req.episode_id);
    const linkedRows = db.prepare('SELECT character_id FROM episode_characters WHERE episode_id = ?').all(episodeId);
    for (const row of linkedRows) {
      const cid = Number(row.character_id);
      const other = db
        .prepare('SELECT COUNT(*) AS n FROM episode_characters WHERE character_id = ? AND episode_id != ?')
        .get(cid, episodeId);
      if (other && other.n === 0) {
        db.prepare('UPDATE characters SET deleted_at = ? WHERE id = ? AND drama_id = ? AND deleted_at IS NULL').run(
          now,
          cid,
          dramaId
        );
      }
    }
    db.prepare('DELETE FROM episode_characters WHERE episode_id = ?').run(episodeId);
  }

  const characters = [];

  for (const char of result) {
    const name = (char.name || '').trim();
    if (!name) continue;
    const existing = db.prepare('SELECT id, name FROM characters WHERE drama_id = ? AND name = ? AND deleted_at IS NULL').get(dramaId, name);
    if (existing) {
      characters.push({
        id: existing.id,
        drama_id: dramaId,
        name: existing.name,
        role: null,
        description: null,
        personality: null,
        appearance: null,
        voice_style: null,
      });
      continue;
    }
    const info = db.prepare(
      `INSERT INTO characters (drama_id, name, role, description, personality, appearance, voice_style, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      dramaId,
      name,
      char.role ?? null,
      char.description ?? null,
      char.personality ?? null,
      char.appearance ?? null,
      char.voice_style ?? null,
      now,
      now
    );
    const newCharId = info.lastInsertRowid;
    // Extract visual anchors + pre-generate the image prompt async in the background, without blocking the main flow
    if (char.appearance) {
      setImmediate(() => {
        enrichIdentityAnchors(db, log, newCharId, char.appearance).catch(() => {});
        characterLibraryService.generateCharacterPromptOnly(db, log, effectiveCfg, newCharId, undefined, undefined).catch((err) => {
          log.warn('[Character extraction] Pre-generating polished_prompt failed', { character_id: newCharId, error: err.message });
        });
      });
    }
    characters.push({
      id: newCharId,
      drama_id: dramaId,
      name,
      role: char.role ?? null,
      description: char.description ?? null,
      personality: char.personality ?? null,
      appearance: char.appearance ?? null,
      voice_style: char.voice_style ?? null,
    });
  }

  if (req.episode_id && characters.length > 0) {
    const episodeId = Number(req.episode_id);
    for (const c of characters) {
      try {
        db.prepare('INSERT OR IGNORE INTO episode_characters (episode_id, character_id) VALUES (?, ?)').run(episodeId, c.id);
      } catch (_) {}
    }
  }

  taskService.updateTaskResult(db, taskID, { characters, count: characters.length });
  log.info('Character generation completed', { task_id: taskID, drama_id: req.drama_id, character_count: characters.length });
}

function generateCharacters(db, cfg, log, req) {
  const dramaId = String(req.drama_id || '');
  if (!dramaId) throw new Error('drama_id is required');
  const task = taskService.createTask(db, log, 'character_generation', dramaId);
  setImmediate(() => {
    processCharacterGeneration(db, cfg, log, task.id, {
      drama_id: req.drama_id,
      episode_id: req.episode_id,
      outline: req.outline,
      temperature: req.temperature,
      model: req.model,
    }).catch((err) => {
      log.error('processCharacterGeneration fatal', { error: err.message, task_id: task.id });
    });
  });
  return task.id;
}

module.exports = {
  generateCharacters,
  enrichIdentityAnchors,
};

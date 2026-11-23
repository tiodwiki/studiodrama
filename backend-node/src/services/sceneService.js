// Scenes: aligned with Go scene_handler + storyboard_composition
const imageClient = require('./imageClient');
const aiClient = require('./aiClient');
const promptI18n = require('./promptI18n');
const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');

function applySceneStyleOverride(cfg, styleOverride) {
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
function updateScene(db, log, sceneId, req) {
  const row = db.prepare('SELECT id FROM scenes WHERE id = ? AND deleted_at IS NULL').get(Number(sceneId));
  if (!row) return { ok: false, error: 'scene not found' };
  const updates = [];
  const params = [];
  if (req.location != null) { updates.push('location = ?'); params.push(req.location); }
  if (req.time != null) { updates.push('time = ?'); params.push(req.time); }
  if (req.prompt != null) { updates.push('prompt = ?'); params.push(req.prompt); }
  if (req.polished_prompt != null) { updates.push('polished_prompt = ?'); params.push(req.polished_prompt); }
  if (req.polished_prompt_single != null) { updates.push('polished_prompt_single = ?'); params.push(req.polished_prompt_single); }
  if (req.image_url != null) { updates.push('image_url = ?'); params.push(req.image_url); }
  if (req.local_path !== undefined) { updates.push('local_path = ?'); params.push(req.local_path); }
  if (req.extra_images !== undefined) { updates.push('extra_images = ?'); params.push(req.extra_images ?? null); }
  if (req.ref_image !== undefined) { updates.push('ref_image = ?'); params.push(req.ref_image ?? null); }
  if (updates.length === 0) return { ok: true };
  params.push(new Date().toISOString(), sceneId);
  db.prepare('UPDATE scenes SET ' + updates.join(', ') + ', updated_at = ? WHERE id = ?').run(...params);
  log.info('Scene updated', { scene_id: sceneId });
  return { ok: true };
}

function updateScenePrompt(db, log, sceneId, req) {
  const row = db.prepare('SELECT id FROM scenes WHERE id = ? AND deleted_at IS NULL').get(Number(sceneId));
  if (!row) return { ok: false, error: 'scene not found' };
  const prompt = req.prompt != null ? req.prompt : '';
  db.prepare('UPDATE scenes SET prompt = ?, updated_at = ? WHERE id = ?').run(prompt, new Date().toISOString(), Number(sceneId));
  log.info('Scene prompt updated', { scene_id: sceneId });
  return { ok: true };
}

function deleteScene(db, log, sceneId) {
  const now = new Date().toISOString();
  const result = db.prepare('UPDATE scenes SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, Number(sceneId));
  if (result.changes === 0) return { ok: false, error: 'scene not found' };
  log.info('Scene deleted', { scene_id: sceneId });
  return { ok: true };
}

function createScene(db, log, dramaId, req) {
  const now = new Date().toISOString();
  const episodeId = req.episode_id != null ? Number(req.episode_id) : null;
  try {
    const info = db.prepare(
      `INSERT INTO scenes (drama_id, episode_id, location, time, prompt, image_url, local_path, storyboard_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'pending', ?, ?)`
    ).run(
      Number(dramaId),
      episodeId,
      req.location || '',
      req.time || '',
      req.prompt || '',
      req.image_url ?? null,
      req.local_path ?? null,
      now,
      now
    );
    log.info('Scene created', { scene_id: info.lastInsertRowid, drama_id: dramaId, episode_id: episodeId });
    return getSceneById(db, info.lastInsertRowid);
  } catch (e) {
    // Older libraries may not have an episode_id column; fall back to an INSERT without episode_id
    if ((e.message || '').includes('episode_id')) {
      const info = db.prepare(
        `INSERT INTO scenes (drama_id, location, time, prompt, image_url, local_path, storyboard_count, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 'pending', ?, ?)`
      ).run(Number(dramaId), req.location || '', req.time || '', req.prompt || '', req.image_url ?? null, req.local_path ?? null, now, now);
      return getSceneById(db, info.lastInsertRowid);
    }
    throw e;
  }
}

function createSceneForEpisode(db, log, dramaId, episodeId, req) {
  return createScene(db, log, dramaId, { ...req, episode_id: episodeId });
}

function deleteScenesByEpisodeId(db, log, episodeId) {
  const now = new Date().toISOString();
  try {
    const result = db.prepare('UPDATE scenes SET deleted_at = ? WHERE episode_id = ? AND deleted_at IS NULL').run(now, Number(episodeId));
    log.info('Scenes deleted by episode', { episode_id: episodeId, count: result.changes });
    return result.changes;
  } catch (e) {
    if ((e.message || '').includes('episode_id')) return 0;
    throw e;
  }
}

function listByDramaId(db, dramaId) {
  const rows = db.prepare(
    'SELECT * FROM scenes WHERE drama_id = ? AND deleted_at IS NULL ORDER BY id ASC'
  ).all(Number(dramaId));
  return rows.map((row) => ({
    id: row.id,
    drama_id: row.drama_id,
    episode_id: row.episode_id,
    location: row.location,
    time: row.time,
    prompt: row.prompt,
    polished_prompt: row.polished_prompt || null,
    polished_prompt_single: row.polished_prompt_single || null,
    description: row.description || null,
    image_url: row.image_url,
    local_path: row.local_path,
    extra_images: row.extra_images || null,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

function getSceneById(db, id) {
  const row = db.prepare('SELECT * FROM scenes WHERE id = ? AND deleted_at IS NULL').get(id);
  return row ? {
    id: row.id,
    drama_id: row.drama_id,
    location: row.location,
    time: row.time,
    prompt: row.prompt,
    polished_prompt: row.polished_prompt || null,
    polished_prompt_single: row.polished_prompt_single || null,
    image_url: row.image_url,
    local_path: row.local_path,
    extra_images: row.extra_images || null,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at
  } : null;
}

/**
 * Merge the text AI's four-view description + layout instructions + style into a complete image prompt for the image AI
 * Counterpart of the character buildFourViewImagePrompt (style pinned at the top + restated at the end)
 */
function buildSceneFourViewImagePrompt(fourViewDescription, styleEn, styleZh) {
  const imageLayoutInstruction = promptI18n.getSceneGenerateImagePrompt();
  const zh = (styleZh || '').trim();
  const en = (styleEn || '').trim();

  const styleLines = [];
  if (zh) styleLines.push(`[Art style — top priority] Unified across the four panels: ${zh}`);
  if (en && en !== zh) styleLines.push(`MANDATORY ART STYLE (all 4 panels): ${en}.`);
  else if (en && !zh) styleLines.push(`MANDATORY ART STYLE (all 4 panels): ${en}.`);
  const styleHeader = styleLines.length ? `${styleLines.join('\n')}\n\n` : '';

  const tailParts = [];
  if (zh || en) tailParts.push(`Reiterate: same art style as above (${en || zh}). No people, no text.`);
  const tail = tailParts.length ? `\n\n---\n\n${tailParts.join(' ')}` : '';

  return `${styleHeader}${imageLayoutInstruction}\n\n---\n\n${fourViewDescription}${tail}`;
}

/**
 * Merge the text AI's single-image scene description + layout instructions + style into a complete image prompt for the image AI
 */
function buildSceneSingleImagePrompt(description, styleEn, styleZh) {
  const imageLayoutInstruction = promptI18n.getSceneGenerateSingleImagePrompt();
  const zh = (styleZh || '').trim();
  const en = (styleEn || '').trim();

  const styleLines = [];
  if (zh) styleLines.push(`[Art style — top priority] ${zh}`);
  if (en && en !== zh) styleLines.push(`MANDATORY ART STYLE: ${en}.`);
  else if (en && !zh) styleLines.push(`MANDATORY ART STYLE: ${en}.`);
  const styleHeader = styleLines.length ? `${styleLines.join('\n')}\n\n` : '';

  const tailParts = [];
  if (zh || en) tailParts.push(`Reiterate: same art style as above (${en || zh}). No people, no text.`);
  const tail = tailParts.length ? `\n\n---\n\n${tailParts.join(' ')}` : '';

  return `${styleHeader}${imageLayoutInstruction}\n\n---\n\n${description}${tail}`;
}

/**
 * Only generate (and save) the complete four-view scene image prompt to scenes.polished_prompt; do not trigger image generation.
 * Counterpart of the character generateCharacterPromptOnly:
 *   Step 1: the text AI turns location/time/prompt (raw description) into fourViewDescription
 *   Step 2: layout instructions + fourViewDescription + hard requirements are joined into polished_prompt (a complete English image prompt)
 * Called by the "async pre-generate after scene extraction" and "regenerate prompt" buttons.
 */
async function generateScenePromptOnly(db, log, cfg, sceneId, modelName, style) {
  const sceneRow = db.prepare(
    'SELECT id, drama_id, location, time, prompt FROM scenes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(sceneId));
  if (!sceneRow) return { ok: false, error: 'scene not found' };

  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(sceneRow.drama_id);
  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull || {});
  mergedCfg = applySceneStyleOverride(mergedCfg, style);

  const location = (sceneRow.location || '').trim();
  const time = (sceneRow.time || '').trim();
  const rawPrompt = (sceneRow.prompt || '').trim();
  const fourViewCfg = mergedCfg;

  // Build the text AI input (location + time + raw description)
  const sceneDesc = [
    location ? `Scene location: ${location}` : '',
    time ? `Time / period: ${time}` : '',
    rawPrompt ? `Scene description: ${rawPrompt}` : '',
  ].filter(Boolean).join('\n') || location || 'Unknown scene';

  const systemPrompt = promptI18n.getScenePolishPrompt(fourViewCfg);
  const userPrompt = `Based on the scene information below, generate the prompt for a four-panel scene reference image:\n\n${sceneDesc}`;

  log.info('[Scene prompt] Step1: generating the four-view description', { scene_id: sceneId, location, time });

  let fourViewDescription;
  try {
    fourViewDescription = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      model: modelName || undefined,
      max_tokens: 4000,
    });
  } catch (err) {
    log.error('[Scene prompt] Text AI failed', { error: err.message });
    return { ok: false, error: err.message };
  }

  if (!fourViewDescription || !fourViewDescription.trim()) {
    return { ok: false, error: 'AI returned empty content' };
  }

  const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
  const styleZh = (mergedCfg.style.default_style_zh || '').trim();
  const polishedPrompt = buildSceneFourViewImagePrompt(fourViewDescription.trim(), styleEn, styleZh);

  db.prepare('UPDATE scenes SET polished_prompt = ?, updated_at = ? WHERE id = ?').run(
    polishedPrompt, new Date().toISOString(), Number(sceneId)
  );
  log.info('[Scene prompt] Generated and saved', { scene_id: sceneId, length: polishedPrompt.length });
  return { ok: true, polished_prompt: polishedPrompt };
}

/**
 * Only generate (and save) the complete single-image scene prompt to scenes.polished_prompt_single; do not trigger image generation.
 * Counterpart of generateScenePromptOnly (the four-view version).
 */
async function generateSceneSinglePromptOnly(db, log, cfg, sceneId, modelName, style) {
  const sceneRow = db.prepare(
    'SELECT id, drama_id, location, time, prompt FROM scenes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(sceneId));
  if (!sceneRow) return { ok: false, error: 'scene not found' };

  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(sceneRow.drama_id);
  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull || {});
  mergedCfg = applySceneStyleOverride(mergedCfg, style);

  const location = (sceneRow.location || '').trim();
  const time = (sceneRow.time || '').trim();
  const rawPrompt = (sceneRow.prompt || '').trim();

  const sceneDesc = [
    location ? `Scene location: ${location}` : '',
    time ? `Time / period: ${time}` : '',
    rawPrompt ? `Scene description: ${rawPrompt}` : '',
  ].filter(Boolean).join('\n') || location || 'Unknown scene';

  const systemPrompt = promptI18n.getScenePolishPromptSingle(mergedCfg);
  const userPrompt = `Based on the scene information below, generate the prompt for a single scene reference image:\n\n${sceneDesc}`;

  log.info('[Scene single-image prompt] Step1: generating the single-image description', { scene_id: sceneId, location, time });

  let singleViewDescription;
  try {
    singleViewDescription = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      model: modelName || undefined,
      max_tokens: 4000,
    });
  } catch (err) {
    log.error('[Scene single-image prompt] Text AI failed', { error: err.message });
    return { ok: false, error: err.message };
  }

  if (!singleViewDescription || !singleViewDescription.trim()) {
    return { ok: false, error: 'AI returned empty content' };
  }

  const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
  const styleZh = (mergedCfg.style.default_style_zh || '').trim();
  const polishedPrompt = buildSceneSingleImagePrompt(singleViewDescription.trim(), styleEn, styleZh);

  db.prepare('UPDATE scenes SET polished_prompt_single = ?, updated_at = ? WHERE id = ?').run(
    polishedPrompt, new Date().toISOString(), Number(sceneId)
  );
  log.info('[Scene single-image prompt] Generated and saved', { scene_id: sceneId, length: polishedPrompt.length });
  return { ok: true, polished_prompt_single: polishedPrompt };
}

/**
 * Scene four-view generation: a two-step flow
 * Step 1: the text AI turns location/time/prompt into a four-panel scene reference description
 * Step 2: the image AI generates a 16:9 four-panel scene reference image from the description
 * If a polished_prompt (pre-generated complete prompt) already exists, use it directly and skip Step 1
 */
async function generateSceneFourViewImage(db, log, cfg, sceneId, modelName, style) {
  const sceneRow = db.prepare(
    'SELECT id, drama_id, location, time, prompt, polished_prompt FROM scenes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(sceneId));
  if (!sceneRow) return { ok: false, error: 'scene not found' };
  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(sceneRow.drama_id);
  if (!dramaFull) return { ok: false, error: 'unauthorized' };

  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull);
  mergedCfg = applySceneStyleOverride(mergedCfg, style);
  let imagePrompt;

  if (sceneRow.polished_prompt && String(sceneRow.polished_prompt).trim()) {
    imagePrompt = String(sceneRow.polished_prompt).trim();
    log.info('[Scene four-view] Using the saved polished_prompt, skipping the text AI', { scene_id: sceneId });
  } else {
    const location = (sceneRow.location || '').toString().trim();
    const time = (sceneRow.time || '').toString().trim();
    const rawPrompt = (sceneRow.prompt || '').toString().trim();
    const sceneDesc = [
      location ? `Scene location: ${location}` : '',
      time ? `Time / period: ${time}` : '',
      rawPrompt ? `Scene description: ${rawPrompt}` : '',
    ].filter(Boolean).join('\n');
    const inputText = sceneDesc || (location || 'Unknown scene');

    const systemPrompt = promptI18n.getScenePolishPrompt(mergedCfg);
    const userMsg = `Based on the scene information below, generate the prompt for a four-panel scene reference image:\n\n${inputText}`;

    log.info('[Scene four-view] Step1: generating the prompt', { scene_id: sceneId, location, time });

    let fourViewDescription;
    try {
      fourViewDescription = await aiClient.generateText(db, log, 'text', userMsg, systemPrompt, {
        model: modelName || undefined,
        max_tokens: 4000,
      });
    } catch (err) {
      log.error('[Scene four-view] Step1 text AI failed, falling back to the scene description directly', { error: err.message });
      fourViewDescription = inputText;
    }

    const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
    const styleZh = (mergedCfg.style.default_style_zh || '').trim();
    imagePrompt = buildSceneFourViewImagePrompt(fourViewDescription, styleEn, styleZh);

    // Save it along the way for reuse next time
    try {
      db.prepare('UPDATE scenes SET polished_prompt = ?, updated_at = ? WHERE id = ?').run(
        imagePrompt, new Date().toISOString(), Number(sceneId)
      );
    } catch (_) {}

    log.info('[Scene four-view] Step1 done, starting Step2 image generation', { scene_id: sceneId });
  }

  const imageGen = imageClient.createAndGenerateImage(db, log, {
    drama_id: sceneRow.drama_id,
    scene_id: sceneId,
    prompt: imagePrompt,
    model: modelName || undefined,
    size: '1792x1024',
    quality: 'standard',
    provider: 'openai',
  });

  log.info('[Scene four-view] Step2 image generation task submitted', { scene_id: sceneId, image_gen_id: imageGen?.id });

  return { ok: true, image_generation: imageGen };
}

/**
 * Scene single-image generation: a two-step flow
 * Step 1: the text AI turns location/time/prompt into a single-image scene description
 * Step 2: the image AI generates a single scene reference image from the description
 */
async function generateSceneSingleImage(db, log, cfg, sceneId, modelName, style) {
  const sceneRow = db.prepare(
    'SELECT id, drama_id, location, time, prompt, polished_prompt, polished_prompt_single FROM scenes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(sceneId));
  if (!sceneRow) return { ok: false, error: 'scene not found' };
  const dramaFull = db.prepare('SELECT id, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(sceneRow.drama_id);
  if (!dramaFull) return { ok: false, error: 'unauthorized' };

  let mergedCfg = mergeCfgStyleWithDrama(cfg, dramaFull);
  mergedCfg = applySceneStyleOverride(mergedCfg, style);
  let imagePrompt;

  // Note: single-image mode only checks polished_prompt_single; it never reuses polished_prompt (four-panel grid) even when set
  // This keeps legacy data working (in legacy data polished_prompt holds four-panel content, which cannot be used for a single image)
  if (sceneRow.polished_prompt_single && String(sceneRow.polished_prompt_single).trim()) {
    imagePrompt = String(sceneRow.polished_prompt_single).trim();
    log.info('[Scene single-image] Using the saved polished_prompt_single, skipping the text AI', { scene_id: sceneId });
  } else {
    const location = (sceneRow.location || '').toString().trim();
    const time = (sceneRow.time || '').toString().trim();
    const rawPrompt = (sceneRow.prompt || '').toString().trim();
    const sceneDesc = [
      location ? `Scene location: ${location}` : '',
      time ? `Time / period: ${time}` : '',
      rawPrompt ? `Scene description: ${rawPrompt}` : '',
    ].filter(Boolean).join('\n');
    const inputText = sceneDesc || (location || 'Unknown scene');

    const systemPrompt = promptI18n.getScenePolishPromptSingle(mergedCfg);
    const userMsg = `Based on the scene information below, generate the prompt for a single scene reference image:\n\n${inputText}`;

    log.info('[Scene single-image] Step1: generating the prompt', { scene_id: sceneId, location, time });

    let singleViewDescription;
    try {
      singleViewDescription = await aiClient.generateText(db, log, 'text', userMsg, systemPrompt, {
        model: modelName || undefined,
        max_tokens: 4000,
      });
    } catch (err) {
      log.error('[Scene single-image] Step1 text AI failed, falling back to the scene description directly', { error: err.message });
      singleViewDescription = inputText;
    }

    const styleEn = (mergedCfg.style.default_style_en || mergedCfg.style.default_style || '').trim();
    const styleZh = (mergedCfg.style.default_style_zh || '').trim();
    imagePrompt = buildSceneSingleImagePrompt(singleViewDescription, styleEn, styleZh);

    try {
      db.prepare('UPDATE scenes SET polished_prompt_single = ?, updated_at = ? WHERE id = ?').run(
        imagePrompt, new Date().toISOString(), Number(sceneId)
      );
    } catch (_) {}

    log.info('[Scene single-image] Step1 done, starting Step2 image generation', { scene_id: sceneId });
  }

  const imageGen = imageClient.createAndGenerateImage(db, log, {
    drama_id: sceneRow.drama_id,
    scene_id: sceneId,
    prompt: imagePrompt,
    model: modelName || undefined,
    size: '1792x1024',
    quality: 'standard',
    provider: 'openai',
  });

  log.info('[Scene single-image] Step2 image generation task submitted', { scene_id: sceneId, image_gen_id: imageGen?.id });

  return { ok: true, image_generation: imageGen };
}

/**
 * Extract the scene description back out of the scene's existing image and update the prompt field.
 */
async function extractSceneFromImage(db, log, cfg, sceneId) {
  const { generateTextWithVision, resolveEntityImageSource, EXTRACT_PROMPTS } = require('./aiClient');

  const sceneRow = db.prepare(
    'SELECT id, location, time, image_url, local_path, extra_images, ref_image FROM scenes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(sceneId));
  if (!sceneRow) return { ok: false, error: 'scene not found' };

  const imgSrc = resolveEntityImageSource(sceneRow, cfg);
  if (!imgSrc) return { ok: false, error: 'This scene has no reference image yet, please upload one first' };

  const locationLabel = [sceneRow.location, sceneRow.time].filter(Boolean).join(' · ') || 'Scene';
  const { system: systemPrompt, user: userFn } = EXTRACT_PROMPTS.scene;
  const userPrompt = userFn(locationLabel);

  let prompt;
  try {
    prompt = await generateTextWithVision(db, log, 'text', userPrompt, systemPrompt, imgSrc, { max_tokens: 2000 });
  } catch (err) {
    log.error('[extractSceneFromImage] AI call failed', { sceneId, error: err.message });
    const errMsg = /image|vision|visual|multimodal/i.test(err.message)
      ? `The AI model does not support image recognition; please use a vision-capable model in "AI Config" (e.g. GPT-4o, Gemini 1.5) [original error: ${err.message.slice(0, 120)}]`
      : `AI analysis failed: ${err.message}`;
    return { ok: false, error: errMsg };
  }

  db.prepare('UPDATE scenes SET prompt = ?, updated_at = ? WHERE id = ?')
    .run(prompt, new Date().toISOString(), Number(sceneId));

  log.info('[extractSceneFromImage] Scene description extracted', { sceneId, prompt_len: prompt.length });
  return { ok: true, prompt };
}

module.exports = {
  updateScene,
  updateScenePrompt,
  deleteScene,
  createScene,
  createSceneForEpisode,
  deleteScenesByEpisodeId,
  listByDramaId,
  getSceneById,
  generateSceneFourViewImage,
  generateSceneSingleImage,
  generateScenePromptOnly,
  generateSceneSinglePromptOnly,
  extractSceneFromImage,
};

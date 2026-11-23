const aiClient = require('./aiClient');
const promptI18n = require('./promptI18n');
const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');

function listByDramaId(db, dramaId) {
  const rows = db.prepare(
    'SELECT * FROM props WHERE drama_id = ? AND deleted_at IS NULL ORDER BY id ASC'
  ).all(Number(dramaId));
  return rows.map((r) => ({
    id: r.id,
    drama_id: r.drama_id,
    name: r.name,
    type: r.type,
    description: r.description,
    prompt: r.prompt,
    negative_prompt: r.negative_prompt || null,
    image_url: r.image_url,
    local_path: r.local_path,
    extra_images: r.extra_images || null,
    ref_image: r.ref_image || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

function create(db, log, req) {
  const now = new Date().toISOString();
  const episodeId = req.episode_id != null ? Number(req.episode_id) : null;
  const info = db.prepare(
    `INSERT INTO props (drama_id, episode_id, name, type, description, prompt, negative_prompt, image_url, local_path, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.drama_id,
    episodeId,
    req.name || '',
    req.type ?? null,
    req.description ?? null,
    req.prompt ?? null,
    req.negative_prompt ?? null,
    req.image_url ?? null,
    req.local_path ?? null,
    now,
    now
  );
  log.info('Prop created', { prop_id: info.lastInsertRowid });
  return getById(db, info.lastInsertRowid);
}

function getById(db, id) {
  const r = db.prepare('SELECT * FROM props WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!r) return null;
  return {
    id: r.id,
    drama_id: r.drama_id,
    name: r.name,
    type: r.type,
    description: r.description,
    prompt: r.prompt,
    negative_prompt: r.negative_prompt || null,
    image_url: r.image_url,
    local_path: r.local_path,
    extra_images: r.extra_images || null,
    ref_image: r.ref_image || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function update(db, log, id, updates) {
  const existing = getById(db, id);
  if (!existing) return null;
  const set = [];
  const params = [];
  if (updates.name != null) { set.push('name = ?'); params.push(updates.name); }
  if (updates.type != null) { set.push('type = ?'); params.push(updates.type); }
  if (updates.description != null) { set.push('description = ?'); params.push(updates.description); }
  if (updates.prompt != null) { set.push('prompt = ?'); params.push(updates.prompt); }
  if (updates.negative_prompt !== undefined) { set.push('negative_prompt = ?'); params.push(updates.negative_prompt); }
  if (updates.image_url != null) { set.push('image_url = ?'); params.push(updates.image_url); }
  if (updates.local_path !== undefined) { set.push('local_path = ?'); params.push(updates.local_path ?? null); }
  if (updates.extra_images !== undefined) { set.push('extra_images = ?'); params.push(updates.extra_images ?? null); }
  if (updates.ref_image !== undefined) { set.push('ref_image = ?'); params.push(updates.ref_image ?? null); }
  if (set.length === 0) return existing;
  params.push(new Date().toISOString(), id);
  db.prepare('UPDATE props SET ' + set.join(', ') + ', updated_at = ? WHERE id = ?').run(...params);
  log.info('Prop updated', { prop_id: id });
  return getById(db, id);
}

function deleteById(db, log, id) {
  const now = new Date().toISOString();
  const result = db.prepare('UPDATE props SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, id);
  if (result.changes === 0) return false;
  log.info('Prop deleted', { prop_id: id });
  return true;
}

/** Soft-delete the props written for this episode by "extract from script" (props.episode_id), so re-extraction does not accumulate on old data */
function softDeletePropsByEpisodeId(db, log, episodeId) {
  const now = new Date().toISOString();
  try {
    const result = db.prepare(
      'UPDATE props SET deleted_at = ? WHERE episode_id = ? AND deleted_at IS NULL'
    ).run(now, Number(episodeId));
    log.info('Props soft-deleted by episode', { episode_id: episodeId, count: result.changes });
    return result.changes;
  } catch (e) {
    if ((e.message || '').includes('episode_id')) return 0;
    throw e;
  }
}

function associateWithStoryboard(db, log, storyboardId, propIds) {
  db.prepare('DELETE FROM storyboard_props WHERE storyboard_id = ?').run(storyboardId);
  const ins = db.prepare('INSERT OR IGNORE INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)');
  for (const pid of propIds || []) ins.run(storyboardId, pid);
  log.info('Props associated with storyboard', { storyboard_id: storyboardId });
  return true;
}

/**
 * Generate a prop image prompt with the text AI and save it to props.prompt
 * Called by the "async pre-generate after prop extraction" and "regenerate prompt" buttons
 */
async function generatePropPromptOnly(db, log, cfg, propId, modelName, style) {
  const prop = getById(db, propId);
  if (!prop) return { ok: false, error: 'prop not found' };

  const dramaRow = prop.drama_id
    ? db.prepare('SELECT style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(prop.drama_id)
    : null;
  let polishCfg = mergeCfgStyleWithDrama(cfg, dramaRow || {});
  const so = (style && String(style).trim()) || '';
  if (so) {
    polishCfg = {
      ...polishCfg,
      style: {
        ...polishCfg.style,
        default_style_zh: so,
        default_style_en: so,
        default_style: so,
      },
    };
  }

  const descText = [
    prop.name ? `Prop name: ${prop.name}` : '',
    prop.type ? `Prop type: ${prop.type}` : '',
    prop.description ? `Prop description: ${prop.description}` : '',
  ].filter(Boolean).join('\n') || prop.name || '';

  const systemPrompt = promptI18n.getPropPolishPrompt(polishCfg);
  const userPrompt = `Generate a **single English** image prompt for the prop below.\n**Constraints**: the final English text must not contain person names, place names, organization names, lines of dialogue, or any script-specific information (if the "prop name / description" below contains such words, rewrite them as generic object descriptions); write only the visible appearance information given, do not expand on details that were not mentioned.\n\n${descText}`;

  log.info('[Prop prompt] Generating', { prop_id: propId, name: prop.name });

  let generatedPrompt;
  try {
    generatedPrompt = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      scene_key: 'prop_image_polish',
      model: modelName || undefined,
      max_tokens: 800,
    });
  } catch (err) {
    log.error('[Prop prompt] Text AI failed', { error: err.message });
    return { ok: false, error: err.message };
  }

  if (generatedPrompt && generatedPrompt.trim()) {
    db.prepare('UPDATE props SET prompt = ?, updated_at = ? WHERE id = ?').run(
      generatedPrompt.trim(), new Date().toISOString(), Number(propId)
    );
    log.info('[Prop prompt] Generated and saved', { prop_id: propId, length: generatedPrompt.length });
    return { ok: true, prompt: generatedPrompt.trim() };
  }
  return { ok: false, error: 'AI returned empty content' };
}

/**
 * Extract the appearance description back out of the prop's existing image and update the description field.
 */
async function extractPropFromImage(db, log, cfg, propId) {
  const { generateTextWithVision, resolveEntityImageSource, EXTRACT_PROMPTS } = require('./aiClient');

  const prop = db.prepare(
    'SELECT id, name, type, image_url, local_path, extra_images, ref_image FROM props WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(propId));
  if (!prop) return { ok: false, error: 'prop not found' };

  const imgSrc = resolveEntityImageSource(prop, cfg);
  if (!imgSrc) return { ok: false, error: 'This prop has no reference image yet, please upload one first' };

  const propLabel = prop.name || 'Prop';
  const { system: systemPrompt, user: userFn } = EXTRACT_PROMPTS.prop;
  const userPrompt = userFn(propLabel);

  let description;
  try {
    description = await generateTextWithVision(db, log, 'text', userPrompt, systemPrompt, imgSrc, { max_tokens: 2000 });
  } catch (err) {
    log.error('[extractPropFromImage] AI call failed', { propId, error: err.message });
    const errMsg = /image|vision|visual|multimodal/i.test(err.message)
      ? `The AI model does not support image recognition; please use a vision-capable model in "AI Config" (e.g. GPT-4o, Gemini 1.5) [original error: ${err.message.slice(0, 120)}]`
      : `AI analysis failed: ${err.message}`;
    return { ok: false, error: errMsg };
  }

  db.prepare('UPDATE props SET description = ?, updated_at = ? WHERE id = ?')
    .run(description, new Date().toISOString(), Number(propId));

  log.info('[extractPropFromImage] Prop description extracted', { propId, description_len: description.length });
  return { ok: true, description };
}

module.exports = {
  listByDramaId,
  create,
  getById,
  update,
  deleteById,
  softDeletePropsByEpisodeId,
  associateWithStoryboard,
  generatePropPromptOnly,
  extractPropFromImage,
};

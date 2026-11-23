// Aligned with Go application/services/frame_prompt_service.go: generate first-frame/key-frame/last-frame/storyboard-panel/action-sequence prompts
const loadConfig = require('../config').loadConfig;
const promptI18n = require('./promptI18n');
const aiClient = require('./aiClient');
const taskService = require('./taskService');
const { safeParseAIJSON } = require('../utils/safeJson');
const storyboardService = require('./storyboardService');
const angleService = require('./angleService');
const {
  parseNamesFromAnchorLines,
  sanitizeFramePrompt,
} = require('../utils/framePromptSanitize');

/**
 * Expand a storyboard angle value into a full description with perspective meaning, injected into the image prompt context
 * Prefer the structured triple (angle_h/angle_v/angle_s), falling back to legacy text parsing
 */
function expandAngleDescription(angle, isEn, angleH, angleV, angleS) {
  if (angleH && angleV && angleS) {
    return isEn
      ? angleService.toPromptFragment(angleH, angleV, angleS)
      : `Camera angle: ${angleService.toChineseLabel(angleH, angleV, angleS)}`;
  }
  if (angle) {
    if (isEn) return angleService.fromLegacyText(angle, '');
    const { h, v, s } = angleService.parseFromLegacyText(angle, '');
    return `Camera angle: ${angleService.toChineseLabel(h, v, s)}`;
  }
  return null;
}

/** Legacy compatibility: shortcut when only angle text is passed (kept for backward compatibility) */
function expandAngleDescriptionLegacy(angle, isEn) {
  if (!angle) return null;
  const a = String(angle).trim().toLowerCase();
  if (isEn) {
    if (a.includes('low') || a.includes('仰')) {
      return "camera angle: low-angle upward shot, background shows sky/ceiling/treetops from below, strong upward perspective distortion";
    }
    if (a.includes('high') || a.includes('俯')) {
      return "camera angle: high-angle downward shot, bird's eye view perspective, background shows ground/floor/scene from above with downward perspective distortion";
    }
    if (a.includes('side') || a.includes('侧')) {
      return "camera angle: side-angle shot, profile composition, background extends laterally";
    }
    if (a.includes('back') || a.includes('背')) {
      return "camera angle: rear shot from behind character, character's back to camera, background scene stretches ahead into the distance";
    }
    return "camera angle: eye-level horizontal shot, normal perspective, straight-on composition";
  } else {
    if (a.includes('仰') || a.includes('low')) {
      return "camera angle: low-angle upward shot, background shows sky/ceiling/treetops from below, strong upward perspective distortion";
    }
    if (a.includes('俯') || a.includes('high')) {
      return "camera angle: high-angle downward shot, bird's eye view perspective, background shows ground/floor/scene from above with downward perspective distortion";
    }
    if (a.includes('侧') || a.includes('side')) {
      return "camera angle: side-angle shot, profile composition, background extends laterally";
    }
    if (a.includes('背') || a.includes('back')) {
      return "camera angle: rear shot from behind character, character's back to camera, background scene stretches ahead into the distance";
    }
    return "camera angle: eye-level horizontal shot, normal perspective, straight-on composition";
  }
}

const FRAME_TYPES = ['first', 'key', 'last', 'panel', 'action'];

function loadStoryboard(db, storyboardId) {
  const row = db.prepare('SELECT * FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(Number(storyboardId));
  return row
    ? {
        id: row.id,
        description: row.description,
        location: row.location,
        time: row.time,
        dialogue: row.dialogue,
        narration: row.narration,
        action: row.action,
        atmosphere: row.atmosphere,
        result: row.result,
        scene_id: row.scene_id,
        shot_type: row.shot_type,
        angle: row.angle,
        angle_h: row.angle_h,
        angle_v: row.angle_v,
        angle_s: row.angle_s,
        movement: row.movement,
        lighting_style: row.lighting_style,
        depth_of_field: row.depth_of_field,
        layout_description: row.layout_description || null,   // Spatial layout and character placement contract (the core first/last frame consistency lock)
      }
    : null;
}

/**
 * Convert the identity_anchors JSON into a structured description for injection into storyboard prompts
 * Prefer structured anchors; fall back to the appearance text when there are none
 */
function cleanAppearanceForIdentity(appText) {
  if (!appText) return '';
  let t = String(appText).trim();
  // Remove changeable descriptions such as clothing/outfits/accessories (common Chinese and English phrasings) — keep fixed identity traits (face shape, hairstyle, skin, gaze, temperament, etc.)
  const clothingPatterns = [
    /身穿[^，。；\n]*/g,
    /穿着[^，。；\n]*/g,
    /衣着[^，。；\n]*/g,
    /手持[^，。；\n]*/g,
    /戴着[^，。；\n]*/g,
    /围[^，。；\n]*巾/g,
    /服装[^，。；\n]*/g,
    /服饰[^，。；\n]*/g,
    /着装[^，。；\n]*/g,
    / dressed in [^，。；\n]*/gi,
    / wearing [^，。；\n]*/gi,
    / holding [^，。；\n]*/gi,
    /着[^，。；\n]*鞋/g,
  ];
  clothingPatterns.forEach((re) => {
    t = t.replace(re, '');
  });
  // Clean up extra punctuation and spaces, keeping the core description
  t = t.replace(/[，、；]\s*[，、；]+/g, '，').replace(/^[，、；\s]+|[，、；\s]+$/g, '').replace(/\s+/g, ' ').trim();
  return t;
}

function buildCharacterAnchorText(name, anchors, appearance) {
  if (anchors && typeof anchors === 'object' && Object.keys(anchors).length > 0) {
    const parts = [`Character: ${name}`];
    if (anchors.face_shape && anchors.face_shape !== 'unspecified') {
      parts.push(`Face: ${anchors.face_shape}`);
    }
    if (anchors.facial_features && anchors.facial_features !== 'unspecified') {
      parts.push(`Features: ${anchors.facial_features}`);
    }
    if (anchors.hair_style && anchors.hair_style !== 'unspecified') {
      parts.push(`Hair: ${anchors.hair_style}`);
    }
    if (anchors.skin_texture && anchors.skin_texture !== 'unspecified') {
      parts.push(`Skin: ${anchors.skin_texture}`);
    }
    if (anchors.color_anchors && typeof anchors.color_anchors === 'object') {
      const colors = Object.entries(anchors.color_anchors)
        .filter(([, v]) => v && v !== 'unspecified')
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      if (colors) parts.push(`Colors: ${colors}`);
    }
    if (anchors.unique_marks && anchors.unique_marks !== 'none' && anchors.unique_marks !== 'unspecified') {
      parts.push(`Marks: ${anchors.unique_marks}`);
    }
    return parts.join('; ');
  }
  // fallback: clean the appearance text, keeping only fixed identity traits and fully removing clothing/accessory and other changeable descriptions
  const cleaned = cleanAppearanceForIdentity(appearance);
  if (cleaned) {
    return `${name}(${cleaned}) — the above are this character's fixed visual identity anchors; the generated image must strictly build on them, and no appearance details not listed here (hairstyle/color/face shape/temperament, etc.) may be added`;
  }
  return name;
}

function loadStoryboardCharacterNames(db, storyboardId) {
  const sid = Number(storyboardId);
  let ids = [];
  let usedExplicitCharactersColumn = false;

  // storyboards.characters (checked in the frontend) is authoritative; only fall back to storyboard_characters when unconfigured
  try {
    const sbRow = db.prepare('SELECT characters FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(sid);
    if (sbRow?.characters != null && String(sbRow.characters).trim() !== '') {
      const parsed = JSON.parse(sbRow.characters);
      if (Array.isArray(parsed)) {
        usedExplicitCharactersColumn = true;
        for (const item of parsed) {
          if (typeof item === 'object' && item != null && item.id != null) {
            ids.push(Number(item.id));
          } else if (typeof item === 'number' || (typeof item === 'string' && /^\d+$/.test(item))) {
            ids.push(Number(item));
          }
        }
      }
    }
  } catch (_) {}

  if (!usedExplicitCharactersColumn) {
    const links = db.prepare('SELECT character_id FROM storyboard_characters WHERE storyboard_id = ?').all(sid);
    if (links.length) {
      ids = links.map((r) => r.character_id);
    }
  }

  if (!ids.length) {
    if (usedExplicitCharactersColumn) return [];
    // Last resort: try fuzzy matching by name (some old data may only store names)
    try {
      const sbRow = db.prepare('SELECT characters FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(sid);
      if (sbRow?.characters) {
        const raw = String(sbRow.characters);
        // Try to extract a possible name (simple handling)
        const nameMatches = raw.match(/[\u4e00-\u9fa5]{2,4}/g) || [];
        if (nameMatches.length) {
          const namePlaceholders = nameMatches.map(() => '?').join(',');
          const nameRows = db.prepare(
            `SELECT id, name, appearance, identity_anchors FROM characters 
             WHERE name IN (${namePlaceholders}) AND deleted_at IS NULL 
             AND drama_id = (SELECT drama_id FROM episodes WHERE id = (SELECT episode_id FROM storyboards WHERE id = ?))`
          ).all(...nameMatches, sid);
          if (nameRows.length) {
            return nameRows.map((r) => {
              let anchors = null;
              if (r.identity_anchors) { try { anchors = JSON.parse(r.identity_anchors); } catch (_) {} }
              return buildCharacterAnchorText(r.name, anchors, r.appearance);
            });
          }
        }
      }
    } catch (_) {}
    return [];
  }

  const placeholders = ids.map(() => '?').join(',');

  let rows = db.prepare(
    `SELECT id, name, appearance, identity_anchors FROM characters WHERE id IN (${placeholders}) AND deleted_at IS NULL`
  ).all(...ids);

  if (!rows || rows.length === 0) {
    rows = db.prepare(
      `SELECT id, name, appearance, identity_anchors FROM character_libraries WHERE id IN (${placeholders}) AND deleted_at IS NULL`
    ).all(...ids);
  }

  return rows.map((r) => {
    let anchors = null;
    if (r.identity_anchors) {
      try { anchors = JSON.parse(r.identity_anchors); } catch (_) {}
    }
    return buildCharacterAnchorText(r.name, anchors, r.appearance);
  });
}

/** All character names in this drama (for removing unchecked characters from frame prompts) */
function loadDramaCharacterNamesForStoryboard(db, storyboardId) {
  try {
    const rows = db.prepare(
      `SELECT name FROM characters
       WHERE drama_id = (
         SELECT e.drama_id FROM episodes e
         INNER JOIN storyboards s ON s.episode_id = e.id
         WHERE s.id = ? AND s.deleted_at IS NULL AND e.deleted_at IS NULL
       ) AND deleted_at IS NULL`
    ).all(Number(storyboardId));
    return rows.map((r) => String(r.name || '').trim()).filter(Boolean);
  } catch (_) {
    return [];
  }
}

function loadScene(db, sceneId) {
  if (sceneId == null) return null;
  const row = db.prepare('SELECT id, location, time FROM scenes WHERE id = ? AND deleted_at IS NULL').get(Number(sceneId));
  return row ? { id: row.id, location: row.location, time: row.time } : null;
}

function buildStoryboardContext(cfg, sb, scene, characterNames) {
  const parts = [];
  const styleZh = (cfg?.style?.default_style_zh || '').toString().trim();
  const styleEn = (cfg?.style?.default_style_en || cfg?.style?.default_style || '').toString().trim();
  const isEn = promptI18n.isEnglish(cfg);
  if (isEn) {
    if (styleEn) parts.push(`MANDATORY ART STYLE: ${styleEn}`);
    else if (styleZh) parts.push(`MANDATORY ART STYLE: ${styleZh}`);
  } else if (styleZh) {
    parts.push(`[Art style — top priority] ${styleZh}`);
  } else if (styleEn) {
    parts.push(`[Art style — top priority] ${styleEn}`);
  }

  // [Highest-priority spatial contract + absolute scale override] layout_description + era-adaptive scale rule
  if (sb.layout_description && String(sb.layout_description).trim()) {
    const ld = String(sb.layout_description).trim();
    if (isEn) {
      parts.unshift(`【SPATIAL LAYOUT CONTRACT — HIGHEST PRIORITY + CINEMATIC BREATHING ROOM FOR MOVEMENT】
${ld}

【HARD LOCK (must stay 100% consistent)】
- Main character(s) basic screen placement (left/center/right third, facing direction, spatial relationship to key props).
- Realistic physical scale and relative proportions of all major props (only props actually present in the shot; sizes must match the story's era/setting; nothing exaggerated or distorted).
- Overall visual weight balance (character remains the clear focal point; all props stay secondary environmental elements).

【ALLOWED + ENCOURAGED CINEMATIC EVOLUTION (5-15s videos — support declared movement with meaningful change)】
- The last frame MUST show visible, cumulative framing evolution driven by the declared camera_movement over the full clip duration (typically 5-15 seconds). Evolution should be noticeable, not just tiny micro-adjustments.
- Examples (larger duration → larger allowed change):
  - Slow push-in over 8-12s+: last frame noticeably tighter on the character (higher screen occupancy), background more compressed.
  - Handheld / tracking: natural framing drift, slight imperfect composition shifts, and movement-induced offsets are desirable and expected.
  - Pan / orbit / follow: clear natural entry/exit of elements on sides or minor camera drift.
- Hard lock remains: core character placement (no L/R swap), realistic physical sizes of all props, basic spatial relationships, and perspective must stay consistent.
- Goal: First and last frames must read as the same continuous physical scene and take, but with enough visual progression that the 5-15s video generated from them actually feels dynamic and realizes the declared movement, instead of looking nearly static or locked-off.

Violating hard lock = failure. Insufficient evolution that suppresses the movement = also bad result.`);
    } else {
      parts.unshift(`[SPATIAL LAYOUT CONTRACT — highest-priority rule + camera breathing room (follow the core strictly, but cinematic fine-tuning is allowed)]
[Core lock (must be 100% consistent)]
- Each main character's basic screen position (left/center/right third of frame, facing, relative spatial relation to main props).
- The true physical size and relative proportions of all major props (only props actually in this shot, scaled to the script's era; no object may be exaggerated or distorted; ancient scenes must never include smartphones, remote controls, or other modern items).
- The overall visual center of gravity and basic balance (the protagonist is still the visual focus; all props are secondary environmental elements).

[Allowed and recommended cinematic evolution (5–15s video, strongly supports the declared movement)]
- The last frame must evolve framing meaningfully with this shot's movement and video duration (usually 5–15s), not just fine-tune it.
- Examples (the longer the duration, the larger the evolution may be):
  - Slow push-in, 5–10s+: the character should be clearly larger in the last frame than in the first, the background clearly more compressed, the framing tighter.
  - Handheld tracking: natural framing shake, slight imperfect offset, and composition drift from the motion are allowed.
  - Pan / orbit / tracking: the frame may have clear left/right entry/exit changes or natural camera drift.
- Hard lock: main characters' core positions do not swap left/right, main props keep their true sizes and basic relative positions, all objects keep true physical scale and perspective.
- Goal: enough visual difference between first and last frames that the 5–15s video built from them genuinely "moves" and fully realizes the declared camera movement, instead of nearly freezing.

Violating the hard lock = generation failure; too little evolution, so the camera movement fails, is also a poor result.`);
    }
  }

  if (sb.description) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'shot_description_label', sb.description));
  }
  if (scene) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'scene_label', scene.location, scene.time));
  } else if (sb.location || sb.time) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'scene_label', sb.location || '', sb.time || ''));
  }
  const allowedCharNames = parseNamesFromAnchorLines(characterNames);
  if (allowedCharNames.length) {
    const rosterLine = isEn
      ? `【ALLOWED CHARACTERS IN THIS SHOT — ONLY these may appear; NO other people】\n${allowedCharNames.join(', ')}`
      : `[ALLOWED CHARACTERS IN THIS SHOT (only this list; no other characters may appear)]\n${allowedCharNames.join(', ')}`;
    parts.unshift(rosterLine);
  }
  if (characterNames.length) {
    // Strengthen character visual anchor injection (for the first/last frame consistency problem)
    if (isEn) {
      parts.push(`【CHARACTER VISUAL ANCHORS - MUST USE EXACTLY, DO NOT HALLUCINATE】\n${characterNames.join('\n')}`);
    } else {
      parts.unshift(`[CHARACTER VISUAL ANCHORS — highest-priority rule; follow strictly, never invent or add appearance details not provided]\n${characterNames.join('\n')}`);
    }
  }
  if (sb.action) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'action_label', sb.action));
  }
  if (sb.result) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'result_label', sb.result));
  }
  if (sb.dialogue) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'dialogue_label', sb.dialogue));
  }
  if (sb.atmosphere) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'atmosphere_label', sb.atmosphere));
  }
  if (sb.shot_type) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'shot_type_label', sb.shot_type));
  }
  if (sb.angle || (sb.angle_h && sb.angle_v && sb.angle_s)) {
    const isEn = promptI18n.isEnglish(cfg);
    const angleDesc = expandAngleDescription(sb.angle, isEn, sb.angle_h, sb.angle_v, sb.angle_s);
    if (angleDesc) parts.push(angleDesc);
  }
  if (sb.movement) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'movement_label', sb.movement));
  }
  return parts.join('\n');
}

function frameKindSuffix(cfg, frameKind) {
  const isEn = promptI18n.isEnglish(cfg);
  if (isEn) {
    if (frameKind === 'first') return 'first frame, static shot';
    if (frameKind === 'key') return 'key frame, dynamic action';
    return 'last frame, final state';
  }
  if (frameKind === 'first') return 'First frame: static image, initial state before the action begins';
  if (frameKind === 'key') return 'Key frame: action climax moment';
  return 'Last frame: static image, final state after the action completes';
}

function buildFallbackPrompt(cfg, scene, frameKind) {
  const parts = [];
  const isEn = promptI18n.isEnglish(cfg);
  if (scene) {
    const loc = [scene.location, scene.time].filter(Boolean).join(isEn ? ', ' : '，');
    if (loc) parts.push(loc);
  }
  const style = isEn
    ? (cfg?.style?.default_style_en || cfg?.style?.default_style || '').toString().trim()
    : (cfg?.style?.default_style_zh || cfg?.style?.default_style || '').toString().trim();
  if (style) parts.push(style);
  parts.push(frameKindSuffix(cfg, frameKind));
  return parts.join(isEn ? ', ' : '，');
}

function parseFramePromptJSON(log, aiResponse) {
  try {
    const data = safeParseAIJSON(aiResponse, {}, log);
    if (data && typeof data.prompt === 'string') {
      return { prompt: data.prompt, description: data.description || '' };
    }
  } catch (e) {
    log.warn('Frame prompt JSON parse failed', { error: e.message, response_head: (aiResponse || '').slice(0, 200) });
  }
  return null;
}

function saveFramePrompt(db, log, storyboardId, frameType, prompt, description, layout) {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM frame_prompts WHERE storyboard_id = ? AND frame_type = ?').run(Number(storyboardId), frameType);
  db.prepare(
    `INSERT INTO frame_prompts (storyboard_id, frame_type, prompt, description, layout, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(Number(storyboardId), frameType, prompt, description ?? null, layout ?? null, now, now);
  log.info('Frame prompt saved', { storyboard_id: storyboardId, frame_type: frameType });
}

async function generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, frameKind, sanitizeOpts = {}) {
  const context = buildStoryboardContext(cfg, sb, scene, characterNames);
  const allowedCharNames = parseNamesFromAnchorLines(characterNames);
  const allDramaNames = sanitizeOpts.allDramaNames || allowedCharNames;
  const systemKey = frameKind === 'first' ? 'getFirstFramePrompt' : frameKind === 'key' ? 'getKeyFramePrompt' : 'getLastFramePrompt';
  const userKey = frameKind === 'first' ? 'frame_info' : frameKind === 'key' ? 'key_frame_info' : 'last_frame_info';
  const systemPrompt = promptI18n[systemKey](cfg);
  const userPrompt = promptI18n.formatUserPrompt(cfg, userKey, context);

  // ── Debug log: print the full prompt to confirm the angle/view was injected correctly ──
  log.info('[Frame prompt] ===== generateSingleFrame DEBUG =====', {
    frame_kind: frameKind,
    storyboard_id: sb?.id,
    angle: sb?.angle,
    shot_type: sb?.shot_type,
    movement: sb?.movement,
  });
  log.info('[Frame prompt] CONTEXT (character/scene/angle context):\n' + context);
  log.info('[Frame prompt] SYSTEM PROMPT:\n' + systemPrompt);
  log.info('[Frame prompt] USER PROMPT:\n' + userPrompt);
  log.info('[Frame prompt] ==========================================');

  let aiResponse;
  try {
    aiResponse = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
      model: model || undefined,
      max_tokens: 2400,
    });
  } catch (err) {
    log.warn('Frame prompt AI failed, using fallback', { error: err.message });
    const prompt = buildFallbackPrompt(cfg, scene, frameKind);
    const desc =
      frameKind === 'first'
        ? 'Static image at the start of the shot, showing the initial state'
        : frameKind === 'key'
          ? 'Action climax moment, showing the key action'
          : 'Shot-ending image, showing the final state and result';
    return { prompt, description: desc };
  }
  log.info('[Frame prompt] AI RAW RESPONSE:\n' + (aiResponse || '(empty)'));
  const parsed = parseFramePromptJSON(log, aiResponse);
  if (parsed) {
    const cleanedPrompt = sanitizeFramePrompt(parsed.prompt, allowedCharNames, allDramaNames, {
      log,
      source: 'frame_prompt_generation',
      storyboard_id: sb?.id,
      frame_kind: frameKind,
    });
    log.info('[Frame prompt] PARSED RESULT prompt:\n' + cleanedPrompt);
    return { ...parsed, prompt: cleanedPrompt };
  }
  const fallback = buildFallbackPrompt(cfg, scene, frameKind);
  log.warn('[Frame prompt] JSON parse failed, using FALLBACK prompt:\n' + fallback);
  return {
    prompt: fallback,
    description: frameKind === 'last' ? 'Shot-ending image, showing the final state and result' : frameKind === 'key' ? 'Action climax moment, showing the key action' : 'Static image at the start of the shot, showing the initial state',
  };
}

async function processFramePromptGeneration(db, log, taskId, storyboardId, frameType, panelCount, model) {
  let cfg = loadConfig();
  taskService.updateTaskStatus(db, taskId, 'processing', 0, 'Generating frame prompt...');

  const sb = loadStoryboard(db, storyboardId);
  if (!sb) {
    taskService.updateTaskError(db, taskId, 'Storyboard information does not exist');
    log.error('Frame prompt: storyboard not found', { storyboard_id: storyboardId });
    return;
  }

  // Read the project style and aspect_ratio via the storyboard → episode → drama chain
  try {
    const epRow = db.prepare(
      'SELECT drama_id FROM episodes WHERE id = (SELECT episode_id FROM storyboards WHERE id = ? AND deleted_at IS NULL) AND deleted_at IS NULL'
    ).get(Number(storyboardId));
    if (epRow && epRow.drama_id) {
      const dramaRow = db.prepare('SELECT style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(epRow.drama_id);
      if (dramaRow) {
        const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');
        let next = { ...cfg, style: { ...(cfg?.style || {}) } };
        if (dramaRow.metadata) {
          const meta = typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
          if (meta && meta.aspect_ratio) {
            next.style.default_image_ratio = meta.aspect_ratio;
            next.style.default_video_ratio = meta.aspect_ratio;
          }
        }
        cfg = mergeCfgStyleWithDrama(next, dramaRow);
      }
    }
  } catch (_) {}

  const scene = loadScene(db, sb.scene_id);
  const characterNames = loadStoryboardCharacterNames(db, storyboardId);
  const allDramaNames = loadDramaCharacterNamesForStoryboard(db, storyboardId);
  const sanitizeOpts = { allDramaNames };

  // Debug log: confirm whether character visual anchors loaded successfully (for tracking down invented details like "black hair in a ponytail")
  log.info('[Frame prompt] Character visual anchors load result', {
    storyboard_id: storyboardId,
    character_count: characterNames.length,
    characters_preview: characterNames.length ? characterNames.map(c => c.substring(0, 120) + (c.length > 120 ? '...' : '')).join(' | ') : '(no linked characters or load failed)'
  });

  const storyboardIdStr = String(storyboardId);
  let combinedPrompt = '';
  let description = '';
  let layout = '';

  try {
    if (frameType === 'first' || frameType === 'key' || frameType === 'last') {
      const frameKind = frameType;
      const single = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, frameKind, sanitizeOpts);
      saveFramePrompt(db, log, storyboardId, frameType, single.prompt, single.description, '');
      combinedPrompt = single.prompt;
      description = single.description;
    } else if (frameType === 'panel') {
      const count = panelCount || 3;
      layout = `horizontal_${count}`;
      const prompts = [];
      if (count === 3) {
        const first = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'first', sanitizeOpts);
        const key = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
        const last = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'last', sanitizeOpts);
        prompts.push(first.prompt, key.prompt, last.prompt);
        description = 'Storyboard panel combination prompt';
      } else if (count === 4) {
        const first = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'first', sanitizeOpts);
        const key1 = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
        const key2 = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
        const last = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'last', sanitizeOpts);
        prompts.push(first.prompt, key1.prompt, key2.prompt, last.prompt);
        description = 'Storyboard panel combination prompt';
      } else {
        prompts.push((await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'first', sanitizeOpts)).prompt);
        for (let i = 0; i < count - 2; i++) {
          prompts.push((await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts)).prompt);
        }
        prompts.push((await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'last', sanitizeOpts)).prompt);
        description = 'Storyboard panel combination prompt';
      }
      combinedPrompt = prompts.join('\n---\n');
      saveFramePrompt(db, log, storyboardId, frameType, combinedPrompt, description, layout);
    } else if (frameType === 'action') {
      layout = 'horizontal_5';
      const first = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'first', sanitizeOpts);
      const key1 = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
      const key2 = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
      const key3 = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'key', sanitizeOpts);
      const last = await generateSingleFrame(db, log, cfg, sb, scene, characterNames, model, 'last', sanitizeOpts);
      combinedPrompt = [first.prompt, key1.prompt, key2.prompt, key3.prompt, last.prompt].join('\n---\n');
      description = 'Action sequence combination prompt';
      saveFramePrompt(db, log, storyboardId, frameType, combinedPrompt, description, layout);
    } else {
      taskService.updateTaskError(db, taskId, 'Unsupported frame type');
      log.error('Frame prompt: unsupported frame_type', { frame_type: frameType });
      return;
    }

    taskService.updateTaskResult(db, taskId, {
      storyboard_id: storyboardIdStr,
      frame_type: frameType,
      response: { frame_type: frameType, single_frame: combinedPrompt ? { prompt: combinedPrompt, description } : undefined, layout: layout || undefined },
    });
    log.info('Frame prompt generation completed', { task_id: taskId, storyboard_id: storyboardId, frame_type: frameType });
  } catch (err) {
    log.error('Frame prompt generation error', { task_id: taskId, error: err.message });
    taskService.updateTaskError(db, taskId, err.message || 'Generation failed');
  }
}

function generateFramePrompt(db, log, storyboardId, frameType, panelCount, model) {
  const sid = Number(storyboardId);
  const sb = db.prepare('SELECT id FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(sid);
  if (!sb) {
    throw new Error('Storyboard does not exist');
  }
  const validTypes = FRAME_TYPES.includes(frameType);
  if (!validTypes) {
    throw new Error('Unsupported frame_type, options: first, key, last, panel, action');
  }
  const task = taskService.createTask(db, log, 'frame_prompt_generation', String(storyboardId));
  setImmediate(() => {
    processFramePromptGeneration(db, log, task.id, storyboardId, frameType, panelCount || 0, model);
  });
  log.info('Frame prompt task created', { task_id: task.id, storyboard_id: storyboardId, frame_type: frameType });
  return task.id;
}

module.exports = {
  generateFramePrompt,
  saveFramePrompt,
  loadStoryboard,
  loadStoryboardCharacterNames,
  loadDramaCharacterNamesForStoryboard,
  loadScene,
  buildCharacterAnchorText,
  getFramePrompts: (db, storyboardId) => storyboardService.getFramePrompts(db, storyboardId),
  generateSingleFrameExported: generateSingleFrame,
  expandAngleDescription,
  regenerateLayoutDescription,
};

/**
 * Regenerate/optimize a single storyboard's layout_description (spatial layout contract) in one click
 * Automatically references the neighbouring shots to keep continuity
 * @returns {string} the new layout_description text
 */
async function regenerateLayoutDescription(db, log, storyboardId) {
  const sid = Number(storyboardId);
  const sb = db.prepare('SELECT * FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(sid);
  if (!sb) throw new Error('Storyboard does not exist');

  // Get the neighbouring shots (for continuity)
  let prevSb = null, nextSb = null;
  if (sb.episode_id != null && sb.storyboard_number != null) {
    prevSb = db.prepare(`
      SELECT storyboard_number, action, result, layout_description
      FROM storyboards
      WHERE episode_id = ? AND storyboard_number < ? AND deleted_at IS NULL
      ORDER BY storyboard_number DESC LIMIT 1
    `).get(sb.episode_id, sb.storyboard_number);

    nextSb = db.prepare(`
      SELECT storyboard_number, action, result, layout_description
      FROM storyboards
      WHERE episode_id = ? AND storyboard_number > ? AND deleted_at IS NULL
      ORDER BY storyboard_number ASC LIMIT 1
    `).get(sb.episode_id, sb.storyboard_number);
  }

  // Character info (for placement description)
  const characterNames = loadStoryboardCharacterNames(db, sid);

  const cfg = require('../config').loadConfig();
  const systemPrompt = promptI18n.getRegenerateLayoutDescriptionPrompt(cfg);

  const userLines = [
    `CURRENT_SHOT #${sb.storyboard_number || sid}`,
    sb.action ? `ACTION: ${sb.action}` : null,
    sb.result ? `RESULT: ${sb.result}` : null,
    sb.dialogue ? `DIALOGUE: ${sb.dialogue}` : null,
    sb.shot_type ? `SHOT_TYPE: ${sb.shot_type}` : null,
    characterNames.length ? `CHARACTERS: ${characterNames.join('；')}` : null,
    prevSb ? `PREV_SHOT #${prevSb.storyboard_number} LAYOUT: ${prevSb.layout_description || '(none)'}` : 'PREV_SHOT: (first shot)',
    nextSb ? `NEXT_SHOT #${nextSb.storyboard_number} LAYOUT: ${nextSb.layout_description || '(none)'}` : 'NEXT_SHOT: (last shot)',
    'Follow the system prompt strictly and output only the optimized layout_description text.',
  ].filter(Boolean);

  const userPrompt = userLines.join('\n');

  log.info('[Layout regeneration] Started', { storyboard_id: sid, has_prev: !!prevSb, has_next: !!nextSb });

  const raw = await aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
    max_tokens: 300,
    temperature: 0.35,
  });

  let newLayout = (raw || '').trim()
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

  // Minimal cleanup: strip obvious prefixes
  newLayout = newLayout.replace(/^(布局描述|layout_description|空间布局|画面布局)[:：]\s*/i, '').trim();

  if (!newLayout || newLayout.length < 8) {
    throw new Error('The layout description returned by the AI is too short or invalid');
  }

  // Write back to the database
  const now = new Date().toISOString();
  db.prepare('UPDATE storyboards SET layout_description = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(newLayout, now, sid);

  log.info('[Layout regeneration] Done', { storyboard_id: sid, new_layout_preview: newLayout.slice(0, 80) });

  return newLayout;
}

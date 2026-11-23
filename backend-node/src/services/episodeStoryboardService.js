// Aligned with Go StoryboardService.GenerateStoryboard + processStoryboardGeneration
const taskService = require('./taskService');
const aiClient = require('./aiClient');
const promptI18n = require('./promptI18n');
const { syncStoryboardCharacters } = require('./imageService');
const safeJson = require('../utils/safeJson');
const { safeParseAIJSON, extractJsonCandidate, repairTruncatedJsonArray, extractFirstArray } = safeJson;
const loadConfig = require('../config').loadConfig;
const angleService = require('./angleService');

/**
 * Storyboard-specific generateText wrapper:
 * 1. Carries max_tokens:16384 by default, so the model outputs more and needs fewer truncated continuations.
 * 2. If the API reports a parameter error because max_tokens exceeds the limit, aiClient uniformly degrades and retries
 *    (retrying at the limit when one is given, otherwise dropping max_tokens); this wrapper no longer needs to handle it itself.
 * 3. All attempts are logged.
 */
const DEFAULT_STORYBOARD_MAX_TOKENS = 16384;

/** Normalize the shot number (the AI may return the string "1"; it must match the Set dedup key) */
function normalizeStoryboardShotNumber(rawOrSb) {
  const raw =
    rawOrSb != null && typeof rawOrSb === 'object'
      ? rawOrSb.shot_number ?? rawOrSb.storyboard_number
      : rawOrSb;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** When the same episode has multiple rows with the same storyboard_number, keep the one with the largest id (usually the most recently inserted) */
function dedupeStoryboardRowsByNumber(rows) {
  const byNum = new Map();
  const extras = [];
  for (const r of rows || []) {
    const num = normalizeStoryboardShotNumber(r.storyboard_number ?? r);
    if (num > 0) {
      const prev = byNum.get(num);
      if (!prev || Number(r.id) > Number(prev.id)) byNum.set(num, r);
    } else {
      extras.push(r);
    }
  }
  return [...byNum.values(), ...extras].sort(
    (a, b) =>
      normalizeStoryboardShotNumber(a.storyboard_number) - normalizeStoryboardShotNumber(b.storyboard_number) ||
      Number(a.id) - Number(b.id)
  );
}

async function generateTextForStoryboard(db, log, userPrompt, systemPrompt, options = {}) {
  const { model, streamCallback, temperature = 0.7 } = options;

  // The degrade-and-retry when max_tokens exceeds the provider limit is handled uniformly inside aiClient.generateText
  log.info('Storyboard generateText', { model: model || '(default)', max_tokens: DEFAULT_STORYBOARD_MAX_TOKENS });
  return aiClient.generateText(db, log, 'text', userPrompt, systemPrompt, {
    scene_key: 'storyboard_extraction',
    model: model || undefined,
    temperature,
    max_tokens: DEFAULT_STORYBOARD_MAX_TOKENS,
    streamCallback,
  });
}

function rowToScene(r) {
  if (!r) return null;
  return {
    id: r.id,
    drama_id: r.drama_id,
    location: r.location,
    time: r.time,
    prompt: r.prompt,
    storyboard_count: r.storyboard_count ?? 1,
    image_url: r.image_url,
    local_path: r.local_path,
    status: r.status || 'pending',
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

/** Normalize to numeric seconds: the frontend left side uses {{ shot.duration }}s, the right side uses Math.round(duration); this avoids "5s" becoming 5ss, or non-numbers producing NaN */
function normalizeDuration(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const s = String(v).trim().replace(/s$/i, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

const _SB_PROMPT_LOG_CHUNK = 14000;

/**
 * Debug: print the full storyboard system / user prompts (possibly very long, written to the log in chunks).
 * Set the env var before starting the backend: DEBUG_STORYBOARD_PROMPTS=1
 */
function logDebugStoryboardPrompts(log, tag, userPrompt, systemPrompt) {
  const on = String(process.env.DEBUG_STORYBOARD_PROMPTS || '').trim();
  if (on !== '1' && on.toLowerCase() !== 'true') return;
  const sp = systemPrompt != null ? String(systemPrompt) : '';
  const up = userPrompt != null ? String(userPrompt) : '';
  log.info(`[StoryboardPrompt:${tag}] system_prompt_bytes=${sp.length} user_prompt_bytes=${up.length}`);
  for (let i = 0; i < sp.length; i += _SB_PROMPT_LOG_CHUNK) {
    log.info(`[StoryboardPrompt:${tag}] system_part_${Math.floor(i / _SB_PROMPT_LOG_CHUNK) + 1}\n${sp.slice(i, i + _SB_PROMPT_LOG_CHUNK)}`);
  }
  for (let i = 0; i < up.length; i += _SB_PROMPT_LOG_CHUNK) {
    log.info(`[StoryboardPrompt:${tag}] user_part_${Math.floor(i / _SB_PROMPT_LOG_CHUNK) + 1}\n${up.slice(i, i + _SB_PROMPT_LOG_CHUNK)}`);
  }
}

/** Convert the lighting_style enum to a lighting hint (fallback) */
function lightingStyleHintZh(code) {
  const m = {
    natural: 'Natural window light or ambient scattered light',
    front: 'Soft frontal light, even facial lighting',
    side: 'Side light at about 45 degrees, sculpting contours',
    backlit: 'Backlit rim light, hair edges glowing',
    top: 'Top light darkening the eye sockets',
    under: 'Bottom or foot light, unconventional atmosphere',
    soft: 'Soft light, low contrast, gentle transitions',
    dramatic: 'Dramatic high contrast, clear key/fill separation',
    golden_hour: 'Golden hour, warm low sun',
    blue_hour: 'Blue hour, cool ambient light',
    night: 'Night scene, artificial point lights',
    neon: 'Neon mixed color temperatures',
  };
  return m[String(code || '').trim()] || 'Clear key light direction, side or window light';
}

/** Build a cinematic "camera chain" from the duration and existing movement field (at least two steps, emphasizing that the camera is moving) */
function buildCameraMotionChain(movement, shotType, durationSec) {
  const dur = Math.max(1, Number(durationSec) || 5);
  const mv = String(movement || '').trim();
  const st = String(shotType || '').trim();
  const parts = [];
  if (dur >= 12) {
    parts.push('Hold a static shot for about 1 second to establish the space');
    if (/跟|追随|尾随|follow|track/i.test(mv)) parts.push('Track the subject\'s movement from behind-side');
    else if (/摇|pan|tilt/i.test(mv)) parts.push(`${mv || 'gentle pan'} to expand the frame\'s information`);
    else parts.push('Slow dolly in toward the action core');
    parts.push('Slide laterally out from behind a foreground obstruction or door frame to widen the view, revealing depth and environmental details');
  } else if (dur >= 8) {
    parts.push('Static shot');
    parts.push(mv && !/^(fixed|static|固定|定镜)/i.test(mv) ? mv : 'slow dolly from far to near');
    parts.push('Slight lateral move or gentle pan to make the background depth and environmental details readable');
  } else if (dur >= 5) {
    parts.push('Start with a static shot');
    parts.push(mv || 'slow dolly or short tracking shot to strengthen the movement line');
  } else {
    parts.push(mv || 'short tracking shot or slight push-in');
  }
  if ((st.includes('远') || st.includes('全景') || /wide|long shot/i.test(st)) && !parts.some((p) => /推|移|跟|摇|push|dolly|move|track|pan|tilt/i.test(p))) {
    parts.push('Slow dolly toward the event center');
  }
  const chain = [...new Set(parts)].filter(Boolean).join(', ');
  return chain || 'Static shot, slow dolly';
}

/** Omni storyboard: cinematic high-density single line when the model did not return universal_segment_text (video timeline + camera chain) */
function buildFallbackUniversalSeedanceLine(sb, d, styleHint) {
  const act = (d.action || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const res = (d.result || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const emo = (d.emotion || sb.emotion || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  const atm = (sb.atmosphere || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const shotBits = [d.shotType, d.angle].filter(Boolean).join(', ').trim();
  const loc = [sb.location, sb.time].filter(Boolean).join(', ').trim() || 'narrative space';
  const dur = Math.max(1, Number(d.durationSec) || normalizeDuration(sb.duration) || 5);
  const lightZh = lightingStyleHintZh(d.lightingStyle);
  const dof = d.depthOfField === 'extreme_shallow' ? 'Shallow depth of field, foreground clearly blurred' : d.depthOfField === 'shallow' ? 'Shallow depth of field, background softened' : d.depthOfField === 'deep' ? 'Deep focus, foreground and background both sharp' : d.depthOfField === 'medium' ? 'Moderate depth of field' : 'Depth of field follows the shot size';
  const shotNum = Math.max(1, Number(d.shotNumber) || 1);
  const link = shotNum <= 1 ? 'Opening mood foundation' : 'Continuing the previous shot\'s momentum and eyeline';
  const motionCore =
    act ||
    'Complete a perceptible action-phase change within the shot duration, including blocking or a shift in body weight; avoid single-pose staging';
  const emoParen = emo ? `(${emo})` : '(focused and engaged)';
  const fg = atm ? `${atm.slice(0, 42)} blurred layers related to the subject` : 'close-up details or desktop objects related to the action';
  const mg = act ? 'the core zone of the subject\'s action and expression' : 'the subject occupies the narrative center of the frame';
  const bg = loc ? `${loc} environmental extension and atmosphere layers` : 'environmental depth and spatial atmosphere';
  const lightBlock = `[${lightZh}; combined with ${loc}, make the color temperature concrete by picking one value in the 4500K-5600K range; light-to-dark ratio about 2:1 to 3:1; ${dof}]`;
  const camChain = buildCameraMotionChain(d.movement, d.shotType, dur);
  const narrDyn = `Within about ${dur} seconds — in ${loc}, @Character1${act ? ` in sequence: ${act}` : ' keeps advancing the in-scene action'}, ${res ? `ending the phase with: ${res}` : 'action and eyeline advance in phases over time'}; the camera follows the character\'s movement line with "${camChain}", reading out spatial depth and the passage of time`;
  const lensBlock = `Camera chain: ${camChain}; shot size and camera position: ${shotBits || 'Medium shot, eye level'}, rule of thirds or diagonal (ending momentum: [${res || 'eyeline or body movement line points to the next beat, momentum tapering off to connect to the next shot'}])`;
  const sfx = `Ambient layer-[ambient sound bed and distant details consistent with ${loc}] Action layer-[physical contact sounds synced with the action] Emotional layer-[no melody, only spatial reverb and subtle material sounds to build emotional tension]`;
  const styleTail = (styleHint && String(styleHint).trim()) || 'cinematic narrative lighting and color';
  const dia = (d.dialogue || '').trim().replace(/"/g, "'");
  let line = `Subject: @Character1${emoParen}[Facing: face the in-scene subject along the axis, or choose frame-left / frame-right and stay consistent] is ${motionCore} (connection to the previous shot: ${link}) Narrative dynamics: ${narrDyn} Space: foreground-[${fg}] midground-[${mg}] background-[${bg}] Lighting: ${lightBlock} Camera: ${lensBlock}`;
  if (dia) line += ` Dialogue: at second 1, @Character1: "${dia.slice(0, 120)}"`;
  line += ` Sound effects: ${sfx} ${styleTail} [No BGM][No subtitles]`;
  return line.replace(/\r?\n/g, ' ');
}

function getStoryboardsForEpisode(db, episodeId) {
  const rows = dedupeStoryboardRowsByNumber(
    db.prepare(
      'SELECT * FROM storyboards WHERE episode_id = ? AND deleted_at IS NULL ORDER BY storyboard_number ASC, id ASC'
    ).all(episodeId)
  );
  return rows.map((r) => {
    let background = null;
    if (r.scene_id != null) {
      const sceneRow = db.prepare('SELECT * FROM scenes WHERE id = ? AND deleted_at IS NULL').get(r.scene_id);
      if (sceneRow) background = rowToScene(sceneRow);
    }
    return {
      id: r.id,
      episode_id: r.episode_id,
      scene_id: r.scene_id,
      storyboard_number: r.storyboard_number,
      title: r.title,
      description: r.description,
      location: r.location,
      time: r.time,
      duration: normalizeDuration(r.duration),
      dialogue: r.dialogue,
      narration: r.narration ?? null,
      action: r.action,
      result: r.result,
      atmosphere: r.atmosphere,
      image_prompt: r.image_prompt,
      video_prompt: r.video_prompt,
      shot_type: r.shot_type,
      angle: r.angle,
      angle_h: r.angle_h ?? null,
      angle_v: r.angle_v ?? null,
      angle_s: r.angle_s ?? null,
      movement: r.movement,
      segment_index: r.segment_index ?? 0,
      segment_title: r.segment_title ?? null,
      creation_mode: r.creation_mode === 'universal' ? 'universal' : 'classic',
      universal_segment_text: r.universal_segment_text ?? null,
      characters: (() => {
        if (!r.characters) return [];
        if (typeof r.characters !== 'string') return Array.isArray(r.characters) ? r.characters : [];
        try { return JSON.parse(r.characters); } catch (_) { return []; }
      })(),
      composed_image: r.composed_image,
      video_url: r.video_url,
      audio_local_path: r.audio_local_path ?? null,
      narration_audio_local_path: r.narration_audio_local_path ?? null,
      status: r.status || 'pending',
      created_at: r.created_at,
      updated_at: r.updated_at,
      background,
    };
  });
}

function extractInitialPose(action) {
  if (!action || typeof action !== 'string') return '';
  // Transition words that start a new action phase (Chinese for stored text, English for new text)
  const processWords = [
    '然后', '接着', '接下来', '随后', '紧接着',
    '向下', '向上', '向前', '向后', '向左', '向右',
    '开始', '继续', '逐渐', '慢慢', '快速', '突然', '猛然',
    'then', 'next', 'after that', 'afterwards', 'immediately after',
    'down', 'up', 'forward', 'backward', 'left', 'right',
    'start', 'continue', 'gradually', 'slowly', 'quickly', 'suddenly', 'abruptly',
  ];
  let result = action;
  for (const word of processWords) {
    const idx = result.indexOf(word);
    if (idx > 0) {
      result = result.slice(0, idx);
      break;
    }
  }
  return result.replace(/[，。,.]\s*$/, '').trim();
}

function generateImagePrompt(sb, style) {
  const parts = [];
  // Scene location and time
  if (sb.location) {
    let locationDesc = sb.location;
    if (sb.time) locationDesc += ', ' + sb.time;
    parts.push(locationDesc);
  }
  // Camera angle: prefer the structured triple (English labels), fall back to legacy text
  if (sb.angle_h && sb.angle_v && sb.angle_s) {
    parts.push(angleService.toChineseLabel(sb.angle_h, sb.angle_v, sb.angle_s));
  } else if (sb.angle || sb.shot_type) {
    const { h, v, s } = angleService.parseFromLegacyText(sb.angle || '', sb.shot_type || '');
    parts.push(angleService.toChineseLabel(h, v, s));
  }
  // On-screen action (take the action's starting state)
  if (sb.action) {
    const initialPose = extractInitialPose(sb.action);
    if (initialPose) parts.push(initialPose);
  }
  // Emotion
  if (sb.emotion) parts.push(sb.emotion);
  // Style (English prompt token, kept in English for image AI compatibility)
  const styleText = style && String(style).trim();
  if (styleText) parts.push(styleText);
  parts.push('First frame: static image');
  return parts.join('，');
}

function generateVideoPrompt(sb, style, videoRatio) {
  const parts = [];
  // Scene and title
  if (sb.scene_description) {
    parts.push('Scene: ' + sb.scene_description);
  } else if (sb.location) {
    const scene = sb.time ? sb.location + '，' + sb.time : sb.location;
    parts.push('Scene: ' + scene);
  }
  if (sb.title) parts.push('Shot title: ' + sb.title);
  // Character appearance (#38): when missing, the video model has no way to know the character's look, so each generation randomizes it
  if (sb.character_appearances) {
    parts.push('Character appearance: ' + String(sb.character_appearances).replace(/\r?\n/g, '; '));
  }
  // Action and dialogue (core narrative)
  if (sb.action) parts.push('Action: ' + sb.action);
  if (sb.dialogue) parts.push('Dialogue: ' + sb.dialogue);
  if (sb.narration) parts.push('Narration: ' + sb.narration);
  if (sb.result) parts.push('Result: ' + sb.result);
  // Shot and camera movement
  const shotType = sb.shot_type || sb.camera_shot_type;
  if (shotType) parts.push('Shot size: ' + shotType);
  // Structured angle: English label + English description
  if (sb.angle_h && sb.angle_v && sb.angle_s) {
    const chLabel = angleService.toChineseLabel(sb.angle_h, sb.angle_v, sb.angle_s);
    const angleFragment = angleService.toPromptFragment(sb.angle_h, sb.angle_v, sb.angle_s);
    parts.push(`Camera angle: ${chLabel} (${angleFragment})`);
  } else {
    const angle = sb.angle ?? sb.camera_angle;
    if (angle) parts.push('Camera angle: ' + angle);
  }
  const movement = sb.movement ?? sb.camera_movement;
  if (movement) parts.push('Camera movement: ' + movement);
  // Atmosphere and emotion
  if (sb.atmosphere) parts.push('Atmosphere: ' + sb.atmosphere);
  if (sb.emotion) parts.push('Emotion: ' + sb.emotion);
  if (sb.emotion_intensity != null && sb.emotion_intensity !== '') {
    parts.push('Emotion intensity: ' + String(sb.emotion_intensity));
  }
  // Sound
  if (sb.bgm_prompt) parts.push('Music: ' + sb.bgm_prompt);
  if (sb.sound_effect) parts.push('Sound effects: ' + sb.sound_effect);
  // Duration
  const durationSec = normalizeDuration(sb.duration) || 5;
  parts.push('Duration: ' + durationSec + 's');
  // Style (English token, kept in English for video AI compatibility) and aspect ratio
  if (style) parts.push('Style: ' + style);
  if (videoRatio) parts.push('=VideoRatio: ' + videoRatio);
  return parts.length ? parts.join('. ') : 'Video scene';
}

/**
 * Extract character appearance text from the AI storyboard's characters field (#38).
 * @param {Array} sbCharacters the character list returned by the AI, elements are {id,name} / id / name
 * @param {Object<string,string>} [appearanceMap] mapping from id or `name:NAME` → "NAME" appearance
 * @returns {string} one character's appearance text per line; empty string when no information is available
 */
function buildCharacterAppearancesFromAiCharacters(sbCharacters, appearanceMap) {
  if (!appearanceMap || !Array.isArray(sbCharacters) || sbCharacters.length === 0) return '';
  const lines = [];
  const seen = new Set();
  for (const item of sbCharacters) {
    let line = null;
    if (item != null && typeof item === 'object') {
      line = (item.id != null ? appearanceMap[String(item.id)] : null)
        || (item.name ? appearanceMap['name:' + String(item.name).trim()] : null);
    } else if (item != null) {
      const key = String(item).trim();
      line = appearanceMap[key] || appearanceMap['name:' + key];
    }
    if (line && !seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join('\n');
}

/**
 * This drama's character appearance map (#38): id / `name:NAME` → "NAME" appearance.
 * AI storyboards only carry character ids and names, so appearances must be added to the video prompt before insertion,
 * otherwise the video model has no way to know the characters' looks and each generation is random.
 */
function buildDramaCharacterAppearanceMap(characters) {
  const map = {};
  for (const c of characters || []) {
    const appearance = String(c.appearance || '').trim();
    if (!appearance) continue;
    const line = c.name ? `「${c.name}」${appearance}` : appearance;
    map[String(c.id)] = line;
    if (c.name) map['name:' + String(c.name).trim()] = line;
  }
  return map;
}

/**
 * Compute the insertion fields for a single storyboard object from the AI output (shared by INSERT/UPDATE).
 * Writes sb.location / sb.time in place (split from scene_description).
 */
function deriveStoryboardFieldsFromAi(sb, style, videoRatio, opts = {}) {
  const universalOmni = !!opts.universalOmni;
  const angleValFn = (x) => x.angle ?? x.camera_angle ?? null;
  const shotNumber = normalizeStoryboardShotNumber(sb);
  const title = sb.title ?? '';
  const shotType = sb.shot_type ?? '';
  const movement = sb.movement ?? sb.camera_movement ?? '';
  const angle = angleValFn(sb);
  const action = sb.action ?? '';
  const dialogue = sb.dialogue ?? '';
  const narration = sb.narration ?? '';
  const result = sb.result ?? '';
  const emotion = sb.emotion ?? '';
  const segmentIndex = sb.segment_index != null ? Number(sb.segment_index) : 0;
  const segmentTitle = sb.segment_title ?? null;
  const lightingStyle = sb.lighting_style ?? null;
  const depthOfField = sb.depth_of_field ?? null;
  let durationSec = normalizeDuration(sb.duration) || 5;
  const targetClip = opts.targetClipDuration != null ? Number(opts.targetClipDuration) : 0;
  if (Number.isFinite(targetClip) && targetClip > 0) {
    durationSec = Math.max(durationSec, Math.round(targetClip));
  }
  durationSec = Math.min(120, Math.max(1, Math.round(durationSec)));
  sb.duration = durationSec;
  if (!sb.location && sb.scene_description) {
    const sceneDesc = String(sb.scene_description).trim();
    const sepIdx = sceneDesc.search(/[，,、]/);
    if (sepIdx > 0) {
      sb.location = sceneDesc.slice(0, sepIdx).trim();
      if (!sb.time) sb.time = sceneDesc.slice(sepIdx + 1).trim();
    } else {
      sb.location = sceneDesc;
    }
  }
  const { h: angleH, v: angleV, s: angleS } = (angle || shotType)
    ? angleService.parseFromLegacyText(angle || '', shotType || '')
    : { h: null, v: null, s: null };
  const description = `[Shot type] ${shotType}\n[Camera movement] ${movement}\n[Action] ${action}\n[Dialogue] ${dialogue}\n[Narration] ${narration}\n[Result] ${result}\n[Emotion] ${emotion}`;
  const sbWithAngles = { ...sb, angle_h: angleH, angle_v: angleV, angle_s: angleS };
  const imagePrompt = generateImagePrompt(sbWithAngles, style);
  // Character appearance injection (#38): the video prompt must carry character appearances, otherwise the video model randomly generates character looks each time
  const characterAppearances = buildCharacterAppearancesFromAiCharacters(sb.characters, opts.characterAppearances);
  const videoPrompt = generateVideoPrompt(
    characterAppearances ? { ...sbWithAngles, character_appearances: characterAppearances } : sbWithAngles,
    style,
    videoRatio
  );
  const sceneId = sb.scene_id != null ? Number(sb.scene_id) : null;
  const charactersJson = Array.isArray(sb.characters) ? JSON.stringify(sb.characters) : (sb.characters ? JSON.stringify([].concat(sb.characters)) : '[]');
  const propIds = Array.isArray(sb.props) ? sb.props.map(Number).filter(Number.isFinite) : [];
  let universalSegmentText = '';
  if (sb.universal_segment_text != null && String(sb.universal_segment_text).trim()) {
    universalSegmentText = String(sb.universal_segment_text).trim().replace(/\r?\n/g, ' ');
  }
  if (universalOmni && !universalSegmentText) {
    universalSegmentText = buildFallbackUniversalSeedanceLine(
      sb,
      {
        shotNumber,
        durationSec,
        shotType,
        movement,
        angle,
        action,
        dialogue,
        result,
        emotion,
        lightingStyle,
        depthOfField,
      },
      style
    );
  }
  const creationMode = universalOmni ? 'universal' : 'classic';
  if (!universalOmni) universalSegmentText = null;
  return {
    shotNumber,
    title,
    shotType,
    movement,
    angle,
    action,
    dialogue,
    narration,
    result,
    emotion,
    segmentIndex,
    segmentTitle,
    lightingStyle,
    depthOfField,
    description,
    imagePrompt,
    videoPrompt,
    sceneId,
    charactersJson,
    angleH,
    angleV,
    angleS,
    propIds,
    creationMode,
    universalSegmentText,
  };
}

/** Overwrite existing rows with the finally parsed storyboard objects (fixes missing narration and other fields when streaming incrementally inserted first) */
function updateStoryboardRowFromDerived(db, existingId, episodeIdNum, d, sb, now) {
  db.prepare(
    `UPDATE storyboards SET
      scene_id = ?, title = ?, description = ?, location = ?, time = ?, duration = ?,
      dialogue = ?, narration = ?, action = ?, result = ?, atmosphere = ?,
      image_prompt = ?, video_prompt = ?, characters = ?,
      shot_type = ?, angle = ?, angle_h = ?, angle_v = ?, angle_s = ?, movement = ?,
      lighting_style = ?, depth_of_field = ?, segment_index = ?, segment_title = ?,
      creation_mode = ?, universal_segment_text = ?,
      updated_at = ?
     WHERE id = ? AND episode_id = ? AND deleted_at IS NULL`
  ).run(
    d.sceneId,
    d.title || null,
    d.description,
    sb.location ?? null,
    sb.time ?? null,
    sb.duration ?? 5,
    d.dialogue || null,
    d.narration || null,
    d.action || null,
    d.result || null,
    sb.atmosphere ?? null,
    d.imagePrompt,
    d.videoPrompt,
    d.charactersJson,
    d.shotType || null,
    d.angle,
    d.angleH,
    d.angleV,
    d.angleS,
    d.movement || null,
    d.lightingStyle,
    d.depthOfField,
    d.segmentIndex,
    d.segmentTitle,
    d.creationMode || 'classic',
    d.universalSegmentText != null ? d.universalSegmentText : null,
    now,
    existingId,
    episodeIdNum
  );
  try {
    db.prepare('DELETE FROM storyboard_props WHERE storyboard_id = ?').run(existingId);
    if (d.propIds.length > 0) {
      const insProp = db.prepare('INSERT OR IGNORE INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)');
      for (const pid of d.propIds) insProp.run(existingId, pid);
    }
  } catch (_) {}
}

/**
 * Insert a single storyboard object into the DB, for incremental streaming saves.
 * Return the inserted id, or null on error (no exception thrown).
 */
function insertOneStoryboard(db, episodeIdNum, sb, style, videoRatio, now, deriveOpts = {}) {
  const d = deriveStoryboardFieldsFromAi(sb, style, videoRatio, deriveOpts);
  const shotNumber = d.shotNumber;
  try {
    db.prepare(
      `INSERT INTO storyboards (episode_id, scene_id, storyboard_number, title, description, location, time, duration, dialogue, narration, action, result, atmosphere, image_prompt, video_prompt, characters, shot_type, angle, angle_h, angle_v, angle_s, movement, lighting_style, depth_of_field, segment_index, segment_title, creation_mode, universal_segment_text, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).run(
      episodeIdNum, d.sceneId, shotNumber, d.title || null, d.description,
      sb.location ?? null, sb.time ?? null, sb.duration ?? 5,
      d.dialogue || null, d.narration || null, d.action || null, d.result || null, sb.atmosphere ?? null,
      d.imagePrompt, d.videoPrompt, d.charactersJson,
      d.shotType || null, d.angle, d.angleH, d.angleV, d.angleS,
      d.movement || null, d.lightingStyle, d.depthOfField, d.segmentIndex, d.segmentTitle,
      d.creationMode || 'classic',
      d.universalSegmentText != null ? d.universalSegmentText : null,
      now, now
    );
    const newId = db.prepare('SELECT last_insert_rowid() as id').get().id;
    if (d.propIds.length > 0) {
      try {
        const insProp = db.prepare('INSERT OR IGNORE INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)');
        for (const pid of d.propIds) insProp.run(newId, pid);
      } catch (_) {}
    }
    return newId;
  } catch (_) {
    return null;
  }
}

/**
 * During streaming output, try to parse and save not-yet-saved storyboards from the accumulated text.
 * savedNums: the Set of saved storyboard_numbers, used for dedup.
 */
function tryIncrementalSave(db, log, episodeIdNum, accumulated, savedNums, style, videoRatio, deriveOpts = {}) {
  try {
    let cleaned = accumulated.trim()
      .replace(/^```json\s*/gm, '').replace(/^```\s*/gm, '').replace(/```\s*$/gm, '').trim();
    // Escape raw newlines inside string fields to prevent JSON.parse from reporting "Unterminated string"
    cleaned = safeJson.escapeNewlinesInStrings(cleaned);
    let candidate = extractJsonCandidate(cleaned);
    if (!candidate) return;

    // If the AI wraps the array in an object (e.g. doubao's {"storyboards":[...]}), extract the inner array
    const innerArray = safeJson.extractWrappedArrayStr(candidate);
    const arrayCandidate = innerArray || candidate;

    // Strategy A: truncation repair (find the top-level elements that are fully closed)
    let parsed = null;
    const repaired = repairTruncatedJsonArray(arrayCandidate);
    if (repaired) {
      try { parsed = JSON.parse(repaired); } catch (_) {}
      // Strategy B: truncation repair + jsonrepair
      if (!parsed && safeJson._jsonrepair) {
        try { parsed = JSON.parse(safeJson._jsonrepair(repaired)); } catch (_) {}
      }
    }
    // Strategy C: repair the whole thing directly with jsonrepair
    if (!parsed && safeJson._jsonrepair) {
      try { parsed = JSON.parse(safeJson._jsonrepair(arrayCandidate)); } catch (_) {}
    }
    if (!parsed) return;
    const items = Array.isArray(parsed) ? parsed : extractFirstArray(parsed);
    if (!items || items.length === 0) return;
    const now = new Date().toISOString();
    let newCount = 0;
    for (const sb of items) {
      const shotNumber = normalizeStoryboardShotNumber(sb);
      if (shotNumber > 0 && savedNums.has(shotNumber)) continue;
      const id = insertOneStoryboard(db, episodeIdNum, sb, style, videoRatio, now, deriveOpts);
      if (id !== null) {
        savedNums.add(shotNumber);
        newCount++;
      }
    }
    if (newCount > 0) {
      log.info('Storyboard incremental save', { episode_id: episodeIdNum, new_count: newCount, total_saved: savedNums.size });
    }
  } catch (_) { /* Silently ignore streaming parse errors and wait for the final full parse */ }
}

/**
 * @param {Set|null} skipShotNumbers - the set of storyboard_numbers already saved via incremental streaming; skip duplicate inserts
 */
function saveStoryboards(db, log, episodeId, storyboards, cfg, styleOverride, skipShotNumbers = null, deriveOpts = {}) {
  const episodeIdNum = Number(episodeId);
  if (storyboards.length === 0) {
    throw new Error('AI storyboard generation failed: 0 storyboards returned');
  }
  const style = (styleOverride && String(styleOverride).trim()) || cfg?.style?.default_style || '';
  const videoRatio = cfg?.style?.default_video_ratio || '16:9';
  const now = new Date().toISOString();

  // Only delete old data in non-incremental mode (in incremental mode it was already deleted before streaming started)
  if (skipShotNumbers === null) {
    const existing = db.prepare('SELECT id FROM storyboards WHERE episode_id = ? AND deleted_at IS NULL').all(episodeIdNum);
    if (existing.length > 0) {
      db.prepare('UPDATE storyboards SET deleted_at = ? WHERE episode_id = ?').run(now, episodeIdNum);
    }
  }

  const saved = [];
  const processedInSave = new Set();
  for (const sb of storyboards) {
    const shotNumber = normalizeStoryboardShotNumber(sb);
    if (shotNumber > 0 && processedInSave.has(shotNumber)) {
      log.warn('Duplicate storyboard_number in final AI batch, skipping extra row', {
        episode_id: episodeIdNum,
        storyboard_number: shotNumber,
      });
      continue;
    }

    // Storyboards already saved by incremental streaming: must UPDATE the row again with the **final complete JSON** (otherwise the first shot often lacks narration and other fields from the streaming phase and is never fixed)
    if (skipShotNumbers && skipShotNumbers.has(shotNumber)) {
      const existing = db.prepare(
        'SELECT * FROM storyboards WHERE episode_id = ? AND storyboard_number = ? AND deleted_at IS NULL'
      ).get(episodeIdNum, shotNumber);
      if (existing) {
        const d = deriveStoryboardFieldsFromAi(sb, style, videoRatio, deriveOpts);
        updateStoryboardRowFromDerived(db, existing.id, episodeIdNum, d, sb, now);
        log.info('Storyboard merged from final parse after incremental save', {
          episode_id: episodeIdNum,
          storyboard_id: existing.id,
          storyboard_number: shotNumber,
        });
        const refreshed = db.prepare(
          'SELECT * FROM storyboards WHERE id = ? AND deleted_at IS NULL'
        ).get(existing.id);
        let propIds = [];
        try {
          const propLinks = db.prepare('SELECT prop_id FROM storyboard_props WHERE storyboard_id = ?').all(refreshed.id);
          propIds = propLinks.map((p) => p.prop_id);
        } catch (_) {}
        saved.push({
          id: refreshed.id,
          episode_id: episodeIdNum,
          scene_id: refreshed.scene_id,
          storyboard_number: shotNumber,
          title: refreshed.title,
          description: refreshed.description,
          location: refreshed.location,
          time: refreshed.time,
          duration: refreshed.duration,
          dialogue: refreshed.dialogue,
          narration: refreshed.narration ?? null,
          action: refreshed.action,
          result: refreshed.result,
          atmosphere: refreshed.atmosphere,
          image_prompt: refreshed.image_prompt,
          video_prompt: refreshed.video_prompt,
          shot_type: refreshed.shot_type,
          angle: refreshed.angle,
          movement: refreshed.movement,
          segment_index: refreshed.segment_index ?? 0,
          segment_title: refreshed.segment_title ?? null,
          creation_mode: refreshed.creation_mode === 'universal' ? 'universal' : 'classic',
          universal_segment_text: refreshed.universal_segment_text ?? null,
          characters: (() => { try { return JSON.parse(refreshed.characters || '[]'); } catch (_) { return []; } })(),
          prop_ids: propIds,
          status: refreshed.status,
          created_at: refreshed.created_at,
          updated_at: refreshed.updated_at,
        });
        if (shotNumber > 0) processedInSave.add(shotNumber);
        continue;
      }
      // Shot number registered during streaming but no row in the DB (race condition / error): do not INSERT a duplicate row
      if (shotNumber > 0) {
        log.warn('Incremental shot missing in DB at final save, skipping insert', {
          episode_id: episodeIdNum,
          storyboard_number: shotNumber,
        });
        continue;
      }
    }

    const d = deriveStoryboardFieldsFromAi(sb, style, videoRatio, deriveOpts);

    try {
      db.prepare(
        `INSERT INTO storyboards (episode_id, scene_id, storyboard_number, title, description, location, time, duration, dialogue, narration, action, result, atmosphere, image_prompt, video_prompt, characters, shot_type, angle, angle_h, angle_v, angle_s, movement, lighting_style, depth_of_field, segment_index, segment_title, creation_mode, universal_segment_text, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      ).run(
        episodeIdNum, d.sceneId, shotNumber, d.title || null, d.description,
        sb.location ?? null, sb.time ?? null, sb.duration ?? 5,
        d.dialogue || null, d.narration || null, d.action || null, d.result || null, sb.atmosphere ?? null,
        d.imagePrompt, d.videoPrompt, d.charactersJson,
        d.shotType || null, d.angle, d.angleH, d.angleV, d.angleS,
        d.movement || null, d.lightingStyle, d.depthOfField, d.segmentIndex, d.segmentTitle,
        d.creationMode || 'classic',
        d.universalSegmentText != null ? d.universalSegmentText : null,
        now, now
      );
    } catch (e) {
      if ((e.message || '').includes('shot_type') || (e.message || '').includes('angle') || (e.message || '').includes('movement') || (e.message || '').includes('result') || (e.message || '').includes('segment') || (e.message || '').includes('narration')) {
        db.prepare(
          `INSERT INTO storyboards (episode_id, scene_id, storyboard_number, title, description, location, time, duration, dialogue, action, atmosphere, image_prompt, video_prompt, characters, creation_mode, universal_segment_text, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        ).run(
          episodeIdNum, d.sceneId, shotNumber, d.title || null, d.description,
          sb.location ?? null, sb.time ?? null, sb.duration ?? 5,
          d.dialogue || null, d.action || null, sb.atmosphere ?? null,
          d.imagePrompt, d.videoPrompt, d.charactersJson,
          d.creationMode || 'classic',
          d.universalSegmentText != null ? d.universalSegmentText : null,
          now, now
        );
      } else {
        throw e;
      }
    }
    const id = db.prepare('SELECT last_insert_rowid() as id').get().id;
    if (d.propIds.length > 0) {
      try {
        const insProp = db.prepare('INSERT OR IGNORE INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)');
        for (const pid of d.propIds) insProp.run(id, pid);
      } catch (_) {}
    }
    saved.push({
      id,
      episode_id: episodeIdNum,
      scene_id: d.sceneId,
      storyboard_number: shotNumber,
      title: d.title || null,
      description: d.description,
      location: sb.location ?? null,
      time: sb.time ?? null,
      duration: sb.duration ?? 5,
      dialogue: d.dialogue || null,
      narration: d.narration || null,
      action: d.action || null,
      result: d.result || null,
      atmosphere: sb.atmosphere ?? null,
      image_prompt: d.imagePrompt,
      video_prompt: d.videoPrompt,
      shot_type: d.shotType || null,
      angle: d.angle,
      movement: d.movement || null,
      segment_index: d.segmentIndex,
      segment_title: d.segmentTitle,
      creation_mode: d.creationMode || 'classic',
      universal_segment_text: d.universalSegmentText != null ? d.universalSegmentText : null,
      characters: Array.isArray(sb.characters) ? sb.characters : [],
      prop_ids: d.propIds,
      status: 'pending',
      created_at: now,
      updated_at: now,
    });
    if (shotNumber > 0) processedInSave.add(shotNumber);
  }
  log.info('Storyboards saved', { episode_id: episodeId, count: saved.length });
  return saved;
}

/**
 * Build the continuation prompt: when the first response is truncated, carry the complete list of generated storyboards + trailing details as context,
 * and ask the AI to continue generating the remaining storyboards from lastShotNum+1.
 * Key: all generated storyboards' shot_number + segment_title + title must be listed,
 * to prevent the AI from regenerating the same content because it does not know which plot points are already covered.
 */
function buildContinuationPrompt(originalUserPrompt, alreadySaved, lastShotNum, attempt, includeNarration, universalOmni = false) {
  const narrLine = includeNarration
    ? '\n- Each new storyboard must have a non-empty string narration (at least one line of narration, consistent with the first task; it must not be left empty)'
    : '';
  const uniLine = universalOmni
    ? '\n- Each new storyboard must have creation_mode:"universal" and a non-empty universal_segment_text (single line: must include the "Narrative dynamics" timeline + a "Camera" chain of at least two steps such as static shot / slow dolly / lateral slide out from behind an obstruction; write the video momentum by duration seconds, no still-frame-style description; same as the first-round requirements)'
    : '';
  // Summary of all generated storyboards (one per line, only shot_number + segment + title)
  const allSummary = alreadySaved.map((sb) => {
    const num = sb.shot_number ?? sb.storyboard_number ?? 0;
    const seg = (sb.segment_title || '').replace(/"/g, '\\"');
    const title = (sb.title || '').replace(/"/g, '\\"');
    return `  ${num}. [${seg}] ${title}`;
  }).join('\n');

  // Details of the last 5 storyboards (for continuity)
  const lastCtx = alreadySaved.slice(-5).map((sb) => {
    const num = sb.shot_number ?? sb.storyboard_number ?? 0;
    const title = (sb.title || '').replace(/"/g, '\\"');
    const loc = (sb.location || '').replace(/"/g, '\\"');
    const action = (sb.action || '').slice(0, 120).replace(/"/g, '\\"');
    return `  {"shot_number": ${num}, "title": "${title}", "location": "${loc}", "action": "${action}"}`;
  }).join(',\n');

  return `[Continuation instruction — attempt ${attempt}]
The previous storyboard generation was cut off by the length limit at shot_number ${lastShotNum}; ${alreadySaved.length} storyboards have been generated.

━━━ Complete list of generated storyboards (never repeat the following) ━━━
${allSummary}
━━━ End of list ━━━

All of the above plot points are already covered; do not repeat them. Details of the last few storyboards are provided for continuity reference:
[
${lastCtx}
]

Please continue generating the remaining storyboards from shot_number ${lastShotNum + 1} until all scenes in the script are covered.
Requirements:
- Return only the new storyboards (JSON array), with shot_number incrementing from ${lastShotNum + 1}
- The format must be exactly the same as before, with the same fields${narrLine}${uniLine}
- Never repeat any plot point or scene from the generated list
- Do not output any explanatory text; output JSON directly

Original script and task description:
${originalUserPrompt}`;
}

async function processStoryboardGeneration(db, log, cfg, taskId, episodeId, model, style, userPrompt, systemPrompt, includeNarration, universalOmni, targetClipDurationSec = null) {
  // The incremental-save state is placed outside try so catch can use it for partial recovery
  const episodeIdNum = Number(episodeId);
  const streamSavedNums = new Set();
  const streamStyle = (style && String(style).trim()) || cfg?.style?.default_style || '';
  const streamVideoRatio = cfg?.style?.default_video_ratio || '16:9';
  // Character appearance map (#38): incremental streaming insertion needs it too, otherwise the video prompt loses character appearances
  const streamEpisode = db.prepare('SELECT drama_id FROM episodes WHERE id = ? AND deleted_at IS NULL').get(episodeIdNum);
  const characterAppearances = streamEpisode?.drama_id
    ? buildDramaCharacterAppearanceMap(
        db.prepare('SELECT id, name, appearance FROM characters WHERE drama_id = ? AND deleted_at IS NULL ORDER BY name ASC').all(streamEpisode.drama_id)
      )
    : {};
  const deriveOpts = {
    universalOmni: !!universalOmni,
    targetClipDuration: targetClipDurationSec != null && Number(targetClipDurationSec) > 0 ? Number(targetClipDurationSec) : null,
    characterAppearances,
  };
  let streamThrottle = 0;

  try {
    taskService.updateTaskStatus(db, taskId, 'processing', 10, 'Generating storyboards...');
    log.info('Processing storyboard generation', { task_id: taskId, episode_id: episodeId });
    log.info('Storyboard prompt preview', {
      user_prompt_len: userPrompt ? userPrompt.length : 0,
      system_prompt_len: systemPrompt ? systemPrompt.length : 0,
      user_prompt_head: userPrompt ? userPrompt.slice(0, 200) : '',
    });
    logDebugStoryboardPrompts(log, `task-${taskId}-initial`, userPrompt, systemPrompt);

    // Delete old storyboards early to make room for incremental streaming saves
    const deleteNow = new Date().toISOString();
    db.prepare('UPDATE storyboards SET deleted_at = ? WHERE episode_id = ? AND deleted_at IS NULL').run(deleteNow, episodeIdNum);

    // Do not use json_mode: response_format:json_object requires returning a JSON object instead of an array, which makes the model wrap it as
    // {"storyboards":[...]} or produce garbled keys; extractFirstArray instead handles any wrapping format uniformly.
    const text = await generateTextForStoryboard(db, log, userPrompt, systemPrompt, {
      model: model || undefined,
      // Trigger an incremental parse roughly every 400 accumulated characters, trying to save completed storyboards early
      streamCallback: (accumulated) => {
        if (accumulated.length - streamThrottle < 400) return;
        streamThrottle = accumulated.length;
        tryIncrementalSave(db, log, episodeIdNum, accumulated, streamSavedNums, streamStyle, streamVideoRatio, deriveOpts);
        // Update the task progress synchronously (based on the number of saved storyboards)
        if (streamSavedNums.size > 0) {
          taskService.updateTaskStatus(db, taskId, 'processing', 30,
            `Parsed ${streamSavedNums.size} storyboards, generating...`);
        }
      },
    });

    taskService.updateTaskStatus(db, taskId, 'processing', 50, 'Storyboard generation done, parsing results...');

    log.info('AI raw response received', {
      task_id: taskId,
      text_type: typeof text,
      text_length: text ? String(text).length : 0,
      text_preview: text ? String(text).slice(0, 2000) : '(empty)',
    });

    let storyboards = [];
    const parseMeta = {};
    try {
      const parsed = safeParseAIJSON(text, null, log, parseMeta);
      storyboards = extractFirstArray(parsed) || [];
    } catch (e) {
      log.error('Parse storyboard JSON failed', {
        error: e.message,
        task_id: taskId,
        text_type: typeof text,
        text_length: text ? String(text).length : 0,
        raw_text: text ? String(text).slice(0, 2000) : '(empty)',
      });

      // On parse failure, if incremental streaming already saved some storyboards, treat it as a partial success from truncation
      if (streamSavedNums.size > 0) {
        const partialBoards = getStoryboardsForEpisode(db, episodeIdNum);
        if (partialBoards.length > 0) {
          const totalDuration = partialBoards.reduce((s, sb) => s + (Number(sb.duration) || 0), 0);
          log.warn('Parse failed but partial storyboards already saved incrementally, treating as truncated success', {
            task_id: taskId, recovered_count: partialBoards.length, parse_error: e.message,
          });
          taskService.updateTaskResult(db, taskId, {
            storyboards: partialBoards,
            total: partialBoards.length,
            total_duration: totalDuration,
            duration_minutes: Math.ceil((totalDuration + 59) / 60),
            truncated: true,
            error_message: `AI output has JSON format defects (${e.message}); recovered ${partialBoards.length} storyboards`,
          });
          return;
        }
      }

      taskService.updateTaskError(db, taskId, 'Failed to parse storyboard results: ' + (e.message || ''));
      return;
    }

    if (storyboards.length === 0) {
      // The final parse is empty, but streaming already saved content; fall back to the incremental result as well
      if (streamSavedNums.size > 0) {
        const partialBoards = getStoryboardsForEpisode(db, episodeIdNum);
        if (partialBoards.length > 0) {
          const totalDuration = partialBoards.reduce((s, sb) => s + (Number(sb.duration) || 0), 0);
          log.warn('Final parse returned 0 items but incremental saves exist, using those', {
            task_id: taskId, recovered_count: partialBoards.length,
          });
          taskService.updateTaskResult(db, taskId, {
            storyboards: partialBoards,
            total: partialBoards.length,
            total_duration: totalDuration,
            duration_minutes: Math.ceil((totalDuration + 59) / 60),
            truncated: true,
          });
          return;
        }
      }
      log.error('AI returned 0 storyboards', { task_id: taskId });
      taskService.updateTaskError(db, taskId, 'AI storyboard generation failed: 0 storyboards returned');
      return;
    }

    if (parseMeta.truncated) {
      log.warn('Storyboard JSON was truncated by AI (max_tokens limit), will attempt continuation', {
        task_id: taskId, episode_id: episodeId,
        rescued_count: storyboards.length,
        raw_text_length: text ? String(text).length : 0,
      });
    }
    log.info('Storyboard initial parse', { task_id: taskId, episode_id: episodeId, count: storyboards.length, truncated: parseMeta.truncated || false });

    // ── Auto-continuation: if the AI output is truncated, continue up to 3 times until complete ──────────────────
    const MAX_CONTINUATION = 3;
    let contAttempt = 0;
    while (parseMeta.truncated && storyboards.length > 0 && contAttempt < MAX_CONTINUATION) {
      contAttempt++;
      const lastShot = Math.max(...storyboards.map(s => Number(s.shot_number ?? s.storyboard_number) || 0));
      log.info('Storyboard continuation start', { task_id: taskId, attempt: contAttempt, last_shot: lastShot, current_count: storyboards.length });
      taskService.updateTaskStatus(db, taskId, 'processing', 50 + contAttempt * 5,
        `Generated ${storyboards.length} storyboards, continuing the remaining part (attempt ${contAttempt})...`);

      const contPrompt = buildContinuationPrompt(userPrompt, storyboards, lastShot, contAttempt, !!includeNarration, !!universalOmni);
      logDebugStoryboardPrompts(log, `task-${taskId}-continuation-${contAttempt}`, contPrompt, systemPrompt);
      streamThrottle = 0; // Reset the throttle so continuation passages can also be saved incrementally

      // Wait 3 seconds before sending the continuation request: avoids "socket hang up" when the server connection from the just-finished streaming request has not been released yet
      await new Promise(r => setTimeout(r, 3000));

      let contText;
      try {
        contText = await generateTextForStoryboard(db, log, contPrompt, systemPrompt, {
          model: model || undefined,
          streamCallback: (accumulated) => {
            if (accumulated.length - streamThrottle < 400) return;
            streamThrottle = accumulated.length;
            tryIncrementalSave(db, log, episodeIdNum, accumulated, streamSavedNums, streamStyle, streamVideoRatio, deriveOpts);
          },
        });
      } catch (e) {
        log.warn('Continuation request failed', { task_id: taskId, attempt: contAttempt, error: e.message });
        break;
      }

      const contMeta = {};
      let contItems = [];
      try {
        const contParsed = safeParseAIJSON(contText, null, log, contMeta);
        contItems = extractFirstArray(contParsed) || [];
      } catch (e) {
        log.warn('Continuation parse failed', { task_id: taskId, attempt: contAttempt, error: e.message });
        break;
      }

      if (contItems.length === 0) {
        log.warn('Continuation returned 0 items', { task_id: taskId, attempt: contAttempt });
        break;
      }

      // Dedup by shot_number to prevent the AI from repeating already-generated storyboards
      const existingNums = new Set(storyboards.map((s) => normalizeStoryboardShotNumber(s)));
      const newItems = contItems.filter((s) => !existingNums.has(normalizeStoryboardShotNumber(s)));
      if (newItems.length === 0) {
        log.warn('Continuation returned only duplicate items', { task_id: taskId, attempt: contAttempt });
        break;
      }

      storyboards = [...storyboards, ...newItems];
      parseMeta.truncated = contMeta.truncated || false;
      log.info('Storyboard continuation done', {
        task_id: taskId, attempt: contAttempt,
        new_items: newItems.length, total_count: storyboards.length, still_truncated: parseMeta.truncated,
      });
    }
    // ── Continuation done ────────────────────────────────────────────────────────────

    const totalDuration = storyboards.reduce((sum, sb) => sum + (Number(sb.duration) || 0), 0);
    if (parseMeta.truncated) {
      log.warn('Storyboard still truncated after max continuations', {
        task_id: taskId, final_count: storyboards.length, continuation_attempts: contAttempt,
      });
    }
    log.info('Storyboard generated', { task_id: taskId, episode_id: episodeId, count: storyboards.length, total_duration_seconds: totalDuration, truncated: parseMeta.truncated || false, continuation_attempts: contAttempt });

    taskService.updateTaskStatus(db, taskId, 'processing', 70, 'Saving storyboards...');

    // Pass streamSavedNums: incrementally saved items are read directly from the DB, skipping duplicate INSERTs
    const saved = saveStoryboards(db, log, episodeId, storyboards, cfg, style, streamSavedNums, deriveOpts);

    // ── Storyboard character completion (string matching, no AI, very fast) ──────────────────────────────────
    taskService.updateTaskStatus(db, taskId, 'processing', 75, 'Validating storyboard character links...');
    let totalCharAdded = 0;
    for (const sb of saved) {
      if (!sb?.id) continue;
      const { added } = syncStoryboardCharacters(db, log, sb.id);
      totalCharAdded += added.length;
    }
    if (totalCharAdded > 0) {
      log.info('[Storyboard] Character completion done', { episode_id: episodeId, total_added: totalCharAdded });
    }

    taskService.updateTaskStatus(db, taskId, 'processing', 90, 'Updating episode duration...');

    const durationMinutes = Math.ceil((totalDuration + 59) / 60);
    db.prepare('UPDATE episodes SET duration = ?, updated_at = ? WHERE id = ?').run(durationMinutes, new Date().toISOString(), Number(episodeId));
    log.info('Episode duration updated', { episode_id: episodeId, duration_seconds: totalDuration, duration_minutes: durationMinutes });

    const resultData = {
      storyboards: saved,
      total: saved.length,
      total_duration: totalDuration,
      duration_minutes: durationMinutes,
      truncated: parseMeta.truncated || false,
    };
    taskService.updateTaskResult(db, taskId, resultData);
    log.info('Storyboard generation completed', { task_id: taskId, episode_id: episodeId });
  } catch (err) {
    log.error('Storyboard generation failed', { error: err.message, task_id: taskId });

    // If the connection is interrupted (ECONNRESET, etc.) but some storyboards were already saved via incremental streaming, treat it as a partial success rather than a total failure
    if (streamSavedNums.size > 0) {
      try {
        const partialBoards = getStoryboardsForEpisode(db, episodeIdNum);
        if (partialBoards.length > 0) {
          const totalDuration = partialBoards.reduce((s, sb) => s + (Number(sb.duration) || 0), 0);
          log.warn('Partial storyboards recovered after error, treating as truncated success', {
            task_id: taskId, recovered_count: partialBoards.length, error: err.message,
          });
          taskService.updateTaskResult(db, taskId, {
            storyboards: partialBoards,
            total: partialBoards.length,
            total_duration: totalDuration,
            duration_minutes: Math.ceil((totalDuration + 59) / 60),
            truncated: true,
            error_message: `Connection interrupted (${err.message}); recovered ${partialBoards.length} storyboards`,
          });
          return;
        }
      } catch (_) {}
    }

    taskService.updateTaskError(db, taskId, (err.message || 'Failed to generate storyboards'));
  }
}

function generateStoryboard(db, log, episodeId, model, style, storyboardCount, videoDuration, aspectRatio, includeNarration, universalOmni) {
  const cfg = loadConfig();
  const episode = db.prepare(
    'SELECT id, script_content, description, drama_id FROM episodes WHERE id = ? AND deleted_at IS NULL'
  ).get(Number(episodeId));
  if (!episode) {
    throw new Error('Episode does not exist or access is not permitted');
  }

  // Get the episode style and ratio (if unspecified, get the full prompt from drama metadata / style)
  const drama = db.prepare('SELECT style, metadata FROM dramas WHERE id = ?').get(episode.drama_id);
  const { resolvedStreamStyleFromDrama } = require('../utils/dramaStyleMerge');
  const finalStyle = resolvedStreamStyleFromDrama(style, drama);

  // Image ratio + per-shot duration: prefer passed values, then read from drama.metadata, finally fall back to the global config
  let dramaAspectRatio = null;
  let videoClipDuration = null;
  try {
    if (drama && drama.metadata) {
      const meta = typeof drama.metadata === 'string' ? JSON.parse(drama.metadata) : drama.metadata;
      if (meta && meta.aspect_ratio) dramaAspectRatio = meta.aspect_ratio;
      if (meta && meta.video_clip_duration) videoClipDuration = Number(meta.video_clip_duration) || null;
    }
  } catch (_) {}
  const imageRatio = aspectRatio || dramaAspectRatio || cfg?.style?.default_video_ratio || '16:9';

  // Compute the suggested per-shot duration (seconds):
  // The project's metadata video_clip_duration (e.g. 15 seconds/segment) takes priority over "total duration ÷ shot count",
  // otherwise, when the frontend passes both total duration and shot count, each shot gets squeezed too short (contradicting the "seconds per segment" config).
  // Only use total duration ÷ shot count when there is no project config; otherwise null.
  let effectiveShotDuration = null;
  const impliedFromTotal =
    videoDuration && storyboardCount
      ? Math.round(Number(videoDuration) / Number(storyboardCount))
      : null;
  if (videoClipDuration && Number(videoClipDuration) > 0) {
    effectiveShotDuration = Number(videoClipDuration);
  } else if (impliedFromTotal && impliedFromTotal > 0) {
    effectiveShotDuration = impliedFromTotal;
  } else {
    effectiveShotDuration = null;
  }

  let scriptContent = (episode.script_content && String(episode.script_content).trim())
    ? String(episode.script_content)
    : (episode.description && String(episode.description).trim())
      ? String(episode.description)
      : '';
  if (!scriptContent) {
    throw new Error('Script content is empty; please generate the episode content first');
  }

  const characters = db.prepare(
    'SELECT id, name FROM characters WHERE drama_id = ? AND deleted_at IS NULL ORDER BY name ASC'
  ).all(episode.drama_id);
  let characterList = 'No characters';
  if (characters.length > 0) {
    characterList = '[' + characters.map((c) => `{"id": ${c.id}, "name": "${(c.name || '').replace(/"/g, '\\"')}"}`).join(', ') + ']';
  }

  const scenes = db.prepare(
    'SELECT id, location, time FROM scenes WHERE drama_id = ? AND deleted_at IS NULL ORDER BY location ASC, time ASC'
  ).all(episode.drama_id);
  let sceneList = 'No scenes';
  if (scenes.length > 0) {
    sceneList = '[' + scenes.map((s) => `{"id": ${s.id}, "location": "${(s.location || '').replace(/"/g, '\\"')}", "time": "${(s.time || '').replace(/"/g, '\\"')}"}`).join(', ') + ']';
  }

  const props = db.prepare(
    'SELECT id, name, type FROM props WHERE drama_id = ? AND deleted_at IS NULL ORDER BY id ASC'
  ).all(episode.drama_id);
  let propList = 'No props';
  if (props.length > 0) {
    propList = '[' + props.map((p) => `{"id": ${p.id}, "name": "${(p.name || '').replace(/"/g, '\\"')}"${p.type ? `, "type": "${p.type.replace(/"/g, '\\"')}"` : ''}}`).join(', ') + ']';
  }

  const scriptLabel = promptI18n.formatUserPrompt(cfg, 'script_content_label');
  const taskLabel = promptI18n.formatUserPrompt(cfg, 'task_label');
  const taskInstruction = promptI18n.formatUserPrompt(cfg, 'task_instruction');
  
  // Handle storyboard count and duration constraints
  let extraConstraint = '';
  // Lenient check: whenever there is a value (including numeric strings), try to convert it and add the constraint
  if (storyboardCount) {
    const countVal = Number(storyboardCount);
    if (Number.isFinite(countVal) && countVal > 0) {
      const countLabel = promptI18n.formatUserPrompt(cfg, 'storyboard_count_constraint', countVal);
      if (countLabel) extraConstraint += `\n${countLabel}`;
    }
  }
  if (videoDuration) {
    const durationVal = Number(videoDuration);
    if (Number.isFinite(durationVal) && durationVal > 0) {
      const durationLabel = promptI18n.formatUserPrompt(cfg, 'video_duration_constraint', durationVal);
      if (durationLabel) extraConstraint += `\n${durationLabel}`;
    }
  }
  // When both total duration and count are specified, add a per-shot duration note (do not squeeze shots short with total ÷ count when it matches the project's "seconds per segment")
  if (storyboardCount && videoDuration && effectiveShotDuration) {
    const isEn = promptI18n.isEnglish(cfg);
    const clipFromProject = videoClipDuration && Number(videoClipDuration) > 0;
    const implied =
      impliedFromTotal && impliedFromTotal > 0 ? impliedFromTotal : Math.round(Number(videoDuration) / Number(storyboardCount));
    if (clipFromProject) {
      const clip = Number(videoClipDuration);
      if (isEn) {
        extraConstraint += `\nEach shot "duration" field: prioritize **~${clip}s per shot** (project clip-length setting); ±1s OK. Total ~${Number(videoDuration)}s and ~${Number(storyboardCount)} shots are overall planning hints—do NOT force every shot to ~${implied}s (total÷count) when it conflicts with the project clip length.`;
      } else {
        extraConstraint += `\nFor each shot, please set **duration** primarily to the project's "about **${clip} seconds** per segment" (adjustable by ±1 second). The total runtime of about ${Number(videoDuration)} seconds and about ${Number(storyboardCount)} shots are overall planning references; **do not** mechanically make every shot too short just to hit "total duration ÷ shot count" (about ${implied}s), unless a shot's dialogue and action genuinely require a very short shot.`;
      }
    } else if (isEn) {
      extraConstraint += `\nEach shot target duration: approximately ${effectiveShotDuration}s (= total ${Number(videoDuration)}s ÷ ${Number(storyboardCount)} shots). Set each shot's duration field to this value, adjusting ±1s for dialogue/action length.`;
    } else {
      extraConstraint += `\nTarget duration per shot: about ${effectiveShotDuration} seconds (= total duration ${Number(videoDuration)}s ÷ ${Number(storyboardCount)} shots). Set each shot's duration field to this value, adjusting by ±1 second as the dialogue/action length requires.`;
    }
  }

  log.info('Storyboard generation params', {
    storyboard_count: storyboardCount,
    video_duration: videoDuration,
    video_clip_duration: videoClipDuration,
    effective_shot_duration: effectiveShotDuration,
  });

  const charListLabel = promptI18n.formatUserPrompt(cfg, 'character_list_label');
  const charConstraint = promptI18n.formatUserPrompt(cfg, 'character_constraint');
  const sceneListLabel = promptI18n.formatUserPrompt(cfg, 'scene_list_label');
  const sceneConstraint = promptI18n.formatUserPrompt(cfg, 'scene_constraint');
  const propListLabel = promptI18n.formatUserPrompt(cfg, 'prop_list_label');
  const propConstraint = promptI18n.formatUserPrompt(cfg, 'prop_constraint');
  const suffix = promptI18n.getStoryboardUserPromptSuffix(cfg, effectiveShotDuration);

  let userPrompt =
    `${scriptLabel}\n${scriptContent}\n\n${taskLabel}\n${taskInstruction}${extraConstraint}\n\n${charListLabel}\n${characterList}\n\n${charConstraint}\n\n${sceneListLabel}\n${sceneList}\n\n${sceneConstraint}\n\n${propListLabel}\n${propList}\n\n${propConstraint}\n\n${suffix}`;

  const wantNarration = includeNarration === true || includeNarration === 1 || String(includeNarration).toLowerCase() === 'true';
  if (wantNarration) {
    userPrompt += promptI18n.getStoryboardNarrationExtraInstructions(cfg);
  }

  let systemPrompt = promptI18n.getStoryboardSystemPrompt(cfg);

  // When the user specifies a storyboard count, append a highest-priority override instruction after the system prompt,
  // so the "target count" takes priority over the default "one action, one shot; do not merge" principle
  if (storyboardCount && Number(storyboardCount) > 0) {
    const targetCount = Number(storyboardCount);
    const isEn = systemPrompt.includes('[Role]');
    if (isEn) {
      systemPrompt += `\n\n[HIGHEST PRIORITY — USER SPECIFIED COUNT]
The user requires exactly ${targetCount} shots (±10% tolerance is acceptable).
This requirement OVERRIDES the "one action = one shot, no merging" rule above.
You MUST merge related consecutive actions into fewer shots OR split key moments into more shots to reach this target.
Do NOT produce a shot count far from ${targetCount} under any circumstance.`;
    } else {
      systemPrompt += `\n\n[Highest priority — user-specified storyboard count]
The user requires exactly ${targetCount} storyboards (±10% tolerance is allowed, i.e. ${Math.floor(targetCount * 0.9)}–${Math.ceil(targetCount * 1.1)} are acceptable).
This requirement takes priority over all principles above, including the "one action, one shot; do not merge" rule.
- If there are many actions and natural splitting exceeds the target count, merge related consecutive small actions into one shot
- If there are few actions and natural splitting falls short of the target count, split important scenes or emotional turns into multiple shots
- Never produce a storyboard plan whose count differs greatly from ${targetCount}`;
    }
  }

  if (wantNarration) {
    const isEn = systemPrompt.includes('[Role]');
    if (isEn) {
      systemPrompt += `\n\n[HIGHEST PRIORITY — NARRATION / VO MODE]
The user enabled narrator voice-over for the whole episode. Every shot object MUST include non-empty "narration" (≥1 sentence). Shot 1 MUST have an opening VO hook (time/place/mood). Shots 1 and 2 MUST NOT both have empty narration. Empty "narration" is NOT allowed in this mode.`;
    } else {
      systemPrompt += `\n\n[Highest priority — narration is enabled]
The user has enabled narration for the whole film: each storyboard's narration must be a non-empty string (at least one line). Shot 1 must have opening narration. Shots 1 and 2 must not both have empty narration. Narration must not be empty in this mode.`;
    }
  }

  const wantUniversalOmni =
    universalOmni === true ||
    universalOmni === 1 ||
    String(universalOmni || '').toLowerCase() === 'true';
  if (wantUniversalOmni) {
    systemPrompt += promptI18n.getStoryboardUniversalOmniModeSuffix(cfg);
  }

  const task = taskService.createTask(db, log, 'storyboard_generation', String(episodeId));
  log.info('Generating storyboard asynchronously', {
    task_id: task.id,
    episode_id: episodeId,
    drama_id: episode.drama_id,
    script_length: scriptContent.length,
    character_count: characters.length,
    scene_count: scenes.length,
    storyboard_count: storyboardCount,
    video_duration: videoDuration,
    universal_omni_storyboard: wantUniversalOmni,
  });

  setImmediate(() => {
    // Passing imageRatio overrides both default_video_ratio and default_image_ratio,
    // ensuring storyboard image/video prompts and scene extraction prompts all use the project-set ratio
    const runCfg = { ...cfg, style: { ...(cfg?.style || {}), default_video_ratio: imageRatio, default_image_ratio: imageRatio } };
    // If model is null, pass undefined and let generateText find the default config as a fallback
    const clipSec =
      videoClipDuration && Number(videoClipDuration) > 0 ? Number(videoClipDuration) : null;
    processStoryboardGeneration(
      db,
      log,
      runCfg,
      task.id,
      String(episodeId),
      model || undefined,
      finalStyle,
      userPrompt,
      systemPrompt,
      wantNarration,
      wantUniversalOmni,
      clipSec
    );
  });

  return { task_id: task.id, status: 'pending', message: 'Storyboard generation task created, processing in the background...' };
}


/**
 * The id list of characters bound to a storyboard (#38).
 * Authoritative order matches universalSegmentPromptBundle: storyboards.characters JSON → storyboard_characters link table.
 */
function loadStoryboardCharacterIds(db, storyboardId) {
  const sid = Number(storyboardId);
  if (!Number.isFinite(sid) || sid <= 0) return [];
  const ids = [];
  let usedExplicit = false;
  try {
    const sbRow = db.prepare('SELECT characters FROM storyboards WHERE id = ? AND deleted_at IS NULL').get(sid);
    if (sbRow && sbRow.characters != null && String(sbRow.characters).trim() !== '') {
      const parsed = JSON.parse(sbRow.characters);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item != null && typeof item === 'object' && item.id != null) ids.push(Number(item.id));
          else if (typeof item === 'number' || (typeof item === 'string' && /^\d+$/.test(item))) ids.push(Number(item));
        }
        usedExplicit = ids.length > 0;
      }
    }
  } catch (_) {}
  if (!usedExplicit) {
    try {
      const links = db.prepare('SELECT character_id FROM storyboard_characters WHERE storyboard_id = ? ORDER BY id ASC').all(sid);
      for (const link of links) ids.push(Number(link.character_id));
    } catch (_) {}
  }
  return [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))];
}

/** Read character appearances by id list: this drama's characters first, falling back to the character library character_libraries when missing */
function loadCharacterAppearanceRows(db, ids) {
  const uniq = [...new Set((ids || []).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
  if (uniq.length === 0) return [];
  const placeholders = uniq.map(() => '?').join(',');
  let rows = [];
  try {
    rows = db.prepare(
      `SELECT id, name, appearance FROM characters WHERE id IN (${placeholders}) AND deleted_at IS NULL`
    ).all(...uniq);
  } catch (_) {
    rows = [];
  }
  if (rows.length === 0) {
    try {
      rows = db.prepare(
        `SELECT id, name, description AS appearance FROM character_libraries WHERE id IN (${placeholders}) AND deleted_at IS NULL`
      ).all(...uniq);
    } catch (_) {
      rows = [];
    }
  }
  return rows;
}

/**
 * Storyboard character appearance text (#38): one character per line; characters without appearance info are skipped.
 * For injection into video prompts, fixing "the protagonist's look is specified but each video generation randomizes it".
 */
function buildCharacterAppearanceText(db, storyboardId) {
  const rows = loadCharacterAppearanceRows(db, loadStoryboardCharacterIds(db, storyboardId));
  const lines = [];
  const seen = new Set();
  for (const r of rows) {
    const appearance = String(r.appearance || '').trim();
    if (!appearance) continue;
    const name = String(r.name || '').trim();
    const key = name || `#${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(name ? `「${name}」${appearance}` : appearance);
  }
  return lines.join('\n');
}

function rebuildVideoPromptForStoryboard(db, log, storyboardId) {
  const sbId = Number(storyboardId);
  if (!Number.isFinite(sbId) || sbId <= 0) return null;

  const row = db.prepare(
    `SELECT s.*, e.drama_id
     FROM storyboards s
     JOIN episodes e ON e.id = s.episode_id AND e.deleted_at IS NULL
     WHERE s.id = ? AND s.deleted_at IS NULL`
  ).get(sbId);
  if (!row) return null;

  const loadConfig = require('../config').loadConfig;
  const cfg = loadConfig();
  const drama = row.drama_id
    ? db.prepare('SELECT style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(row.drama_id)
    : null;
  const { resolvedStreamStyleFromDrama } = require('../utils/dramaStyleMerge');
  const finalStyle = resolvedStreamStyleFromDrama('', drama) || cfg?.style?.default_style || '';

  let dramaAspectRatio = null;
  try {
    if (drama?.metadata) {
      const meta = typeof drama.metadata === 'string' ? JSON.parse(drama.metadata) : drama.metadata;
      if (meta?.aspect_ratio) dramaAspectRatio = meta.aspect_ratio;
    }
  } catch (_) {}

  const videoRatio = dramaAspectRatio || cfg?.style?.default_video_ratio || '16:9';

  const characterAppearances = buildCharacterAppearanceText(db, sbId);

  const sbForPrompt = {
    ...row,
    character_appearances: characterAppearances,
  };

  const videoPrompt = generateVideoPrompt(sbForPrompt, finalStyle, videoRatio);
  const now = new Date().toISOString();
  db.prepare('UPDATE storyboards SET video_prompt = ?, updated_at = ? WHERE id = ?').run(videoPrompt, now, sbId);

  if (log?.info) {
    log.info('[Storyboard] video_prompt rebuilt with the latest rules', {
      id: sbId,
      len: videoPrompt.length,
      has_character_appearances: !!characterAppearances,
    });
  }

  const storyboardService = require('./storyboardService');
  return storyboardService.getStoryboardById(db, sbId);
}

function copyStoryboardAssetLinks(db, fromSbId, toSbId) {
  const from = Number(fromSbId);
  const to = Number(toSbId);
  const now = new Date().toISOString();
  try {
    const chars = db.prepare('SELECT character_id FROM storyboard_characters WHERE storyboard_id = ?').all(from);
    const insC = db.prepare(
      'INSERT OR IGNORE INTO storyboard_characters (storyboard_id, character_id, created_at) VALUES (?, ?, ?)'
    );
    for (const c of chars) insC.run(to, c.character_id, now);
  } catch (_) {}
  try {
    const props = db.prepare('SELECT prop_id FROM storyboard_props WHERE storyboard_id = ?').all(from);
    const insP = db.prepare('INSERT OR IGNORE INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)');
    for (const p of props) insP.run(to, p.prop_id);
  } catch (_) {}
}

function durationForSplitSegment(type, text) {
  const w = charSpeechWeight(text);
  if (type === 'narration') return Math.min(12, Math.max(6, Math.round(w + 2)));
  return Math.min(10, Math.max(5, Math.round(w)));
}

function buildSplitPlansFromStoryboard(row) {
  const dialogueEntries = parseDialogueToEntries(row.dialogue);
  const narrationText = row.narration != null ? String(row.narration).trim() : '';
  const segmentCount = dialogueEntries.length + (narrationText ? 1 : 0);
  if (segmentCount < 2) {
    throw new Error('The current storyboard has only one dialogue or narration segment; no need to split');
  }
  if (dialogueEntries.length === 0 && narrationText) {
    throw new Error('Only narration exists; cannot split by dialogue');
  }

  const allSpeakers = dialogueEntries.map((d) => d.speaker).filter(Boolean);
  const plans = [];

  for (const { speaker, text } of dialogueEntries) {
    const who = speaker || 'Character';
    const others = allSpeakers.filter((n) => n && n !== who);
    const closed = others.length ? others.join(', ') : 'the other person';
    const isReporter = /记者|reporter/i.test(who) || who === '小雅' || who === 'Xiao Ya';
    plans.push({
      type: 'dialogue',
      speaker: who,
      dialogue: `${who}：${text}`,
      narration: null,
      title: `${(row.title || 'Storyboard').trim()} · ${who} dialogue`,
      duration: durationForSplitSegment('dialogue', text),
      action: isReporter
        ? `Interview scene: ${who} faces the other person and asks questions; only ${who} speaks with lip movement, ${closed} listens with mouth closed and no lip movement.`
        : `The camera focuses on ${who}; only ${who} speaks with lip-sync, ${closed} keeps their mouth closed throughout with no lip movement.`,
      result: isReporter ? `${closed} stays silent and listens.` : `${who} finishes the lines with vivid emotion.`,
      shot_type: isReporter ? row.shot_type || 'medium' : 'close-up',
      movement: isReporter ? row.movement || 'static' : 'push in',
    });
  }

  if (narrationText) {
    const focus =
      inferPrimaryOnScreenCharacter(
        { action: row.action, result: row.result, title: row.title, dialogue: row.dialogue },
        allSpeakers
      ) || allSpeakers[allSpeakers.length - 1] || 'Character';
    plans.push({
      type: 'narration',
      speaker: null,
      dialogue: null,
      narration: narrationText,
      title: `${(row.title || 'Storyboard').trim()} · Off-screen narration`,
      duration: durationForSplitSegment('narration', narrationText),
      action: `${focus} stays still in frame, lips closed, no lip movement, listening to the off-screen documentary narration.`,
      result: `${focus} keeps a tough, confident expression, with no lip movement.`,
      shot_type: 'close-up',
      movement: row.movement || 'static',
    });
  }

  return plans;
}

function persistSplitStoryboardRow(db, episodeId, storyboardNumber, baseRow, plan, now) {
  const info = db.prepare(
    `INSERT INTO storyboards (
      episode_id, scene_id, storyboard_number, title, description, layout_description,
      location, time, duration, dialogue, narration, action, result, atmosphere,
      image_prompt, characters, shot_type, angle, angle_h, angle_v, angle_s,
      movement, lighting_style, depth_of_field, segment_index, segment_title,
      creation_mode, universal_segment_text, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).run(
    episodeId,
    baseRow.scene_id ?? null,
    storyboardNumber,
    plan.title,
    baseRow.description ?? null,
    baseRow.layout_description ?? null,
    baseRow.location ?? null,
    baseRow.time ?? null,
    plan.duration,
    plan.dialogue,
    plan.narration,
    plan.action,
    plan.result,
    baseRow.atmosphere ?? null,
    baseRow.image_prompt ?? null,
    baseRow.characters ?? null,
    plan.shot_type ?? baseRow.shot_type ?? null,
    baseRow.angle ?? null,
    baseRow.angle_h ?? null,
    baseRow.angle_v ?? null,
    baseRow.angle_s ?? null,
    plan.movement ?? baseRow.movement ?? null,
    baseRow.lighting_style ?? null,
    baseRow.depth_of_field ?? null,
    baseRow.segment_index ?? null,
    baseRow.segment_title ?? null,
    baseRow.creation_mode === 'universal' ? 'universal' : 'classic',
    null,
    now,
    now
  );
  return info.lastInsertRowid;
}

function updateStoryboardAsSplitSegment(db, sbId, baseRow, plan, now) {
  db.prepare(
    `UPDATE storyboards SET
      title = ?, duration = ?, dialogue = ?, narration = ?, action = ?, result = ?,
      shot_type = ?, movement = ?, universal_segment_text = NULL,
      video_prompt = NULL, video_url = NULL, audio_local_path = NULL,
      narration_audio_local_path = NULL, status = 'pending', updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`
  ).run(
    plan.title,
    plan.duration,
    plan.dialogue,
    plan.narration,
    plan.action,
    plan.result,
    plan.shot_type ?? baseRow.shot_type ?? null,
    plan.movement ?? baseRow.movement ?? null,
    now,
    sbId
  );
}

/**
 * Split into multiple storyboards by dialogue/narration (each with only one speaker or only narration), solving multi-character same-shot audio bleed.
 * @returns {{ source_id, storyboard_ids, created_count, plans_summary }}
 */
function splitStoryboardByAudio(db, log, storyboardId) {
  const sbId = Number(storyboardId);
  if (!Number.isFinite(sbId) || sbId <= 0) throw new Error('Invalid storyboard id');

  const row = db
    .prepare('SELECT * FROM storyboards WHERE id = ? AND deleted_at IS NULL')
    .get(sbId);
  if (!row) throw new Error('Storyboard does not exist');

  const plans = buildSplitPlansFromStoryboard(row);
  const extraCount = plans.length - 1;
  const now = new Date().toISOString();
  const episodeId = row.episode_id;
  const baseNumber = Number(row.storyboard_number) || 0;

  if (extraCount > 0) {
    db.prepare(
      `UPDATE storyboards SET storyboard_number = storyboard_number + ?, updated_at = ?
       WHERE episode_id = ? AND storyboard_number > ? AND deleted_at IS NULL`
    ).run(extraCount, now, episodeId, baseNumber);
  }

  const storyboardIds = [];
  updateStoryboardAsSplitSegment(db, sbId, row, plans[0], now);
  storyboardIds.push(sbId);

  for (let i = 1; i < plans.length; i++) {
    const newNum = baseNumber + i;
    const newId = persistSplitStoryboardRow(db, episodeId, newNum, row, plans[i], now);
    copyStoryboardAssetLinks(db, sbId, newId);
    storyboardIds.push(newId);
  }

  for (const id of storyboardIds) {
    rebuildVideoPromptForStoryboard(db, log, id);
  }

  const summary = plans.map((p) => `${p.duration}s ${p.title}`).join('；');
  if (log?.info) {
    log.info('[Storyboard] Split by dialogue done', { source_id: sbId, storyboard_ids: storyboardIds, plans: summary });
  }

  const storyboardService = require('./storyboardService');
  return {
    source_id: sbId,
    storyboard_ids: storyboardIds,
    created_count: extraCount,
    plans_summary: summary,
    storyboards: storyboardIds.map((id) => storyboardService.getStoryboardById(db, id)),
  };
}

module.exports = {
  normalizeStoryboardShotNumber,
  dedupeStoryboardRowsByNumber,
  getStoryboardsForEpisode,
  generateStoryboard,
  /** "Video prompt" assembly consistent with storyboard insertion (reused for classic-mode polish, etc.) */
  composeStoryboardVideoPrompt: generateVideoPrompt,
  /** Insertion-field computation for AI storyboard objects (including character appearance injection, for tests and reuse) */
  deriveStoryboardFieldsFromAi,
  /** Batch insertion (same deriveOpts channel as the background task, for tests and reuse) */
  saveStoryboards,
  rebuildVideoPromptForStoryboard,
  splitStoryboardByAudio,
};

/**
 * Universal segment (Omni / Seedance multi-image reference) user-message builder: shared by "Generate" and "Polish".
 * @param {import('better-sqlite3').Database} db
 * @param {number} sbId
 * @param {object} reqBody optional duration, force_without_reference_images (when true, skip validating whether scene/character/prop reference images were uploaded, still build the prompt)
 * @param {{ universalSegmentOverride?: string | undefined }} opts if passed, overrides the library's universal text written to CURRENT_UNIVERSAL_SEGMENT
 * @returns {{ ok:true, userPrompt:string, durationLabel:string, durationSec:number, sbId:number, episodeId:number, storyboardNumber:number } | { ok:false, code:'not_found'|'bad_request', message:string }}
 */
function buildUniversalSegmentUserPromptBundle(db, sbId, reqBody, opts = {}) {
  const bodyIn = reqBody && typeof reqBody === 'object' ? reqBody : {};
  const forceWithoutReferenceImages = !!bodyIn.force_without_reference_images;

  const sb = db.prepare(
    `SELECT id, episode_id, storyboard_number, scene_id, title, description, location, time,
      action, dialogue, narration, result, atmosphere,
      image_prompt, polished_prompt, video_prompt, universal_segment_text,
      shot_type, angle, angle_h, angle_v, angle_s, movement, lighting_style, depth_of_field,
      characters, local_path, duration, segment_index, segment_title
     FROM storyboards WHERE id = ? AND deleted_at IS NULL`
  ).get(sbId);
  if (!sb) return { ok: false, code: 'not_found', message: 'Storyboard does not exist' };

  let dramaId = null;
  let dramaRow = null;
  try {
    const epRow = db.prepare('SELECT drama_id FROM episodes WHERE id = ? AND deleted_at IS NULL').get(sb.episode_id);
    dramaId = epRow?.drama_id ?? null;
    if (dramaId) {
      dramaRow = db.prepare('SELECT title, genre, style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(dramaId);
    }
  } catch (_) {}

  let styleZh = '';
  let styleEn = '';
  try {
    const loadConfig = require('../config').loadConfig;
    const { mergeCfgStyleWithDrama } = require('../utils/dramaStyleMerge');
    let cfg = loadConfig();
    cfg = mergeCfgStyleWithDrama(cfg, dramaRow || {});
    styleEn = (cfg?.style?.default_style_en || cfg?.style?.default_style || '').trim();
    styleZh = (cfg?.style?.default_style_zh || '').trim();
  } catch (_) {}

  const chunk = (k, v) => {
    const s = v != null && String(v).trim() ? String(v).trim() : '';
    return s ? `${k}: ${s}` : null;
  };

  const universalForLine =
    opts.universalSegmentOverride !== undefined ? opts.universalSegmentOverride : sb.universal_segment_text;

  const lines = [
    chunk('TITLE', sb.title),
    chunk('DESCRIPTION', sb.description),
    chunk('LOCATION', sb.location),
    chunk('TIME', sb.time),
    chunk('ACTION', sb.action),
    chunk('DIALOGUE', sb.dialogue),
    chunk('NARRATION', sb.narration),
    chunk('RESULT', sb.result),
    chunk('ATMOSPHERE', sb.atmosphere),
    chunk('IMAGE_PROMPT', sb.image_prompt),
    chunk('POLISHED_IMAGE_PROMPT', sb.polished_prompt),
    chunk('VIDEO_PROMPT', sb.video_prompt),
    chunk('SHOT_TYPE', sb.shot_type),
    chunk('ANGLE', sb.angle),
    chunk('ANGLE_H', sb.angle_h),
    chunk('ANGLE_V', sb.angle_v),
    chunk('ANGLE_S', sb.angle_s),
    chunk('MOVEMENT', sb.movement),
    chunk('LIGHTING', sb.lighting_style),
    chunk('DEPTH_OF_FIELD', sb.depth_of_field),
    chunk('CURRENT_UNIVERSAL_SEGMENT', universalForLine),
  ].filter(Boolean);

  const hasMediaRef = (row) =>
    row && (String(row.local_path || '').trim() !== '' || String(row.image_url || '').trim() !== '');

  let sceneRow = null;
  let sceneBlock = '';
  if (sb.scene_id) {
    try {
      sceneRow = db
        .prepare('SELECT location, time, prompt, image_url, local_path FROM scenes WHERE id = ? AND deleted_at IS NULL')
        .get(sb.scene_id);
      if (sceneRow) {
        const scBits = [
          chunk('SCENE_LOCATION', sceneRow.location),
          chunk('SCENE_TIME', sceneRow.time),
          chunk('SCENE_PROMPT', sceneRow.prompt),
          hasMediaRef(sceneRow) ? 'SCENE_HAS_REFERENCE_IMAGE: yes' : 'SCENE_HAS_REFERENCE_IMAGE: no',
        ].filter(Boolean);
        sceneBlock = scBits.join('\n');
      }
    } catch (_) {}
  }

  const charOrderEntries = [];
  const charKeySeen = new Set();
  const pushCharEntry = (key, nameHint) => {
    if (!key || charKeySeen.has(key)) return;
    charKeySeen.add(key);
    charOrderEntries.push({
      key,
      nameHint: nameHint != null && String(nameHint).trim() ? String(nameHint).trim() : '',
    });
  };
  /** Matches the frontend collectSbOmniReferenceAbsoluteUrls / video API reference-image order: use only the storyboard characters JSON order for this drama's characters, to avoid appending storyboard_characters and misaligning slots with the UI's @ImageN. */
  let charOrderFromDramaJson = false;
  try {
    if (sb.characters) {
      const parsed = JSON.parse(sb.characters);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const cid = typeof item === 'object' && item != null ? item.id : item;
          const idNum = Number(cid);
          if (!Number.isFinite(idNum)) continue;
          const nm =
            typeof item === 'object' && item != null && item.name != null ? String(item.name).trim() : '';
          pushCharEntry(`drama:${idNum}`, nm);
        }
        if (charOrderEntries.length > 0) charOrderFromDramaJson = true;
      }
    }
    if (!charOrderFromDramaJson) {
      const libLinks = db
        .prepare('SELECT character_id FROM storyboard_characters WHERE storyboard_id = ? ORDER BY id ASC')
        .all(sbId);
      for (const link of libLinks) {
        const lid = Number(link.character_id);
        if (!Number.isFinite(lid)) continue;
        pushCharEntry(`lib:${lid}`, '');
      }
    }
  } catch (_) {}

  const charNamesOrdered = [];
  const nameSeen = new Set();
  for (const ent of charOrderEntries) {
    let row = null;
    if (ent.key.startsWith('drama:')) {
      row = db.prepare('SELECT name FROM characters WHERE id = ? AND deleted_at IS NULL').get(Number(ent.key.slice(6)));
    } else if (ent.key.startsWith('lib:')) {
      row = db.prepare('SELECT name FROM character_libraries WHERE id = ? AND deleted_at IS NULL').get(Number(ent.key.slice(4)));
    }
    const nm = (row?.name || ent.nameHint || '').trim();
    if (nm && !nameSeen.has(nm)) {
      nameSeen.add(nm);
      charNamesOrdered.push(nm);
    }
  }
  const charNames = charNamesOrdered.join(', ');

  let propRows = [];
  try {
    propRows =
      db
        .prepare(
          `SELECT p.id, p.name, p.local_path, p.image_url FROM storyboard_props sp
         JOIN props p ON p.id = sp.prop_id AND p.deleted_at IS NULL
         WHERE sp.storyboard_id = ?
         ORDER BY sp.prop_id ASC`
        )
        .all(sbId) || [];
  } catch (_) {
    propRows = [];
  }
  const propNamesOrdered = [];
  const propSeen = new Set();
  for (const r of propRows) {
    const n = r?.name != null && String(r.name).trim() ? String(r.name).trim() : '';
    if (n && !propSeen.has(n)) {
      propSeen.add(n);
      propNamesOrdered.push(n);
    }
  }
  const propNames = propNamesOrdered;

  let prevDesc = '(first shot)';
  let nextDesc = '(last shot)';
  if (sb.episode_id != null && sb.storyboard_number != null) {
    const prevShot = db
      .prepare(
        'SELECT action, location, time FROM storyboards WHERE episode_id = ? AND storyboard_number < ? AND deleted_at IS NULL ORDER BY storyboard_number DESC LIMIT 1'
      )
      .get(sb.episode_id, sb.storyboard_number);
    const nextShot = db
      .prepare(
        'SELECT action, location, time FROM storyboards WHERE episode_id = ? AND storyboard_number > ? AND deleted_at IS NULL ORDER BY storyboard_number ASC LIMIT 1'
      )
      .get(sb.episode_id, sb.storyboard_number);
    if (prevShot) {
      prevDesc =
        (prevShot.action || [prevShot.location, prevShot.time].filter(Boolean).join(' ')).slice(0, 160).trim() ||
        '(first shot)';
    }
    if (nextShot) {
      nextDesc =
        (nextShot.action || [nextShot.location, nextShot.time].filter(Boolean).join(' ')).slice(0, 160).trim() ||
        '(last shot)';
    }
  }

  const slots = [];
  const pushSlot = (kind, summary) => {
    const num = slots.length + 1;
    const brief = String(summary || '').trim() || kind;
    slots.push({ num, tag: `@Image${num}`, kind, summary: brief });
  };
  if (sceneRow && hasMediaRef(sceneRow)) {
    pushSlot('scene', String(sceneRow.location || '').trim() || 'Scene environment');
  }
  for (const ent of charOrderEntries) {
    let row = null;
    if (ent.key.startsWith('drama:')) {
      row = db
        .prepare('SELECT name, local_path, image_url FROM characters WHERE id = ? AND deleted_at IS NULL')
        .get(Number(ent.key.slice(6)));
    } else if (ent.key.startsWith('lib:')) {
      row = db
        .prepare('SELECT name, local_path, image_url FROM character_libraries WHERE id = ? AND deleted_at IS NULL')
        .get(Number(ent.key.slice(4)));
    }
    if (!hasMediaRef(row)) continue;
    const cn = String(row.name || ent.nameHint || 'Character').trim();
    pushSlot('character', cn);
  }
  for (const pr of propRows) {
    if (!hasMediaRef(pr)) continue;
    pushSlot('prop', String(pr.name || 'Prop').trim());
  }

  const charSlots = slots.filter((s) => s.kind === 'character');
  const sceneFirst = slots.length > 0 && slots[0].kind === 'scene';
  const charBindingBlock =
    charSlots.length > 0
      ? [
          sceneFirst
            ? 'CHARACTER_IMAGE_BINDING (@Image1 is scene/environment only; characters map from @Image2 in order to the names below; never bind a person to @Image1):'
            : 'CHARACTER_IMAGE_BINDING (the first reference image is not a scene; follow IMAGE_SLOT_MAP; characters map one-to-one to the @ImageN below):',
          ...charSlots.map((s) =>
            sceneFirst
              ? `"${s.summary}" → ${s.tag} (appearance/action bound to ${s.tag}; example: profile of ${s.tag}; never write "@Image1's ${s.summary}")`
              : `"${s.summary}" → ${s.tag} (appearance/action bound to ${s.tag}; example: profile of ${s.tag})`
          ),
        ].join('\n')
      : slots.length === 0 && forceWithoutReferenceImages
        ? [
            'CHARACTER_IMAGE_BINDING (no-image forced mode):',
            '- No parsed @Image slots yet; ORDERED_CHARACTER_NAMES is only for understanding the plot, never write @Name to refer to a reference image.',
            '- If @ImageN appears in the output, it is only a placeholder aligned with the future image-upload order; do not bind specific appearances to the wrong number.',
          ].join('\n')
        : [
            'CHARACTER_IMAGE_BINDING: currently no "character" reference slots; if a character appears and @Image1 is the scene, do not write character appearance on @Image1.',
          ].join('\n');

  if (slots.length === 0 && !forceWithoutReferenceImages) {
    return {
      ok: false,
      code: 'bad_request',
      message: 'Please upload at least one reference image for the scene, a character, or a prop before generating, so it matches @Image1, @Image2, and the API reference order',
    };
  }

  let imageSlotMapBlock;
  let line3Required;
  if (slots.length === 0) {
    imageSlotMapBlock = [
      'IMAGE_SLOT_MAP (no-image forced mode: no scene/character/prop reference images uploaded yet; the video API currently has no actual reference-image slots. If the body still writes @ImageN, it is only a placeholder aligned with the future image-upload order; verify before delivery):',
      '(Parse result: no slots with bound images — prioritize writing camera movement, pacing, and emotion from the script and storyboard fields; @ImageN may be omitted, or placeholders reserved from @Image1; do not invent details that contradict the script.)',
    ].join('\n');
    line3Required =
      'No reference images have been uploaded yet; write the camera movement and timeline for the whole segment from the script and storyboard fields; if @ImageN is written it is only a placeholder for later images — do not bind specific faces to an image whose number is not yet fixed; do not invent plot that contradicts the script.';
  } else {
    imageSlotMapBlock = [
      'IMAGE_SLOT_MAP (reference image order when submitting video in universal mode; the body may only use the placeholders below, matching the API):',
      ...slots.map((s) => `${s.tag} = ${s.kind}「${s.summary}」`),
    ].join('\n');
    line3Required =
      slots[0].kind === 'scene'
        ? 'Environment, lighting and set dressing are a qualitative reference for @Image1. If @Image1 is a grid or multi-panel collage, do not reproduce its panels or side-by-side layout in the finished video; only extract the unified indoor space and lighting meaning; the shot must be a single continuous take.'
        : 'This segment unfolds with the first reference image @Image1 as the visual anchor.';
  }

  const charCount = charNamesOrdered.length;
  const propCount = propNames.length;

  let projectClipSec = 5;
  if (dramaRow?.metadata) {
    try {
      const m = typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
      const v = Number(m?.video_clip_duration);
      if (Number.isFinite(v) && v > 0) projectClipSec = Math.min(120, Math.max(1, v));
    } catch (_) {}
  }
  const body = bodyIn;
  const bodyDurRaw = body.duration != null && body.duration !== '' ? Number(body.duration) : NaN;
  const sbDurRaw = sb.duration != null ? Number(sb.duration) : NaN;
  const durationSec = Number.isFinite(bodyDurRaw) && bodyDurRaw > 0
    ? Math.min(120, Math.max(1, bodyDurRaw))
    : Number.isFinite(sbDurRaw) && sbDurRaw > 0
      ? Math.min(120, Math.max(1, sbDurRaw))
      : projectClipSec;
  const durationLabel = Number.isInteger(durationSec) ? String(durationSec) : String(Math.round(durationSec * 10) / 10);

  const genreHint = (dramaRow?.genre && String(dramaRow.genre).trim()) || '';
  const dramaTitle = (dramaRow?.title && String(dramaRow.title).trim()) || '';
  const styleHintBlock = [
    `STYLE_HINT:`,
    chunk('DRAMA_TITLE', dramaTitle),
    chunk('DRAMA_GENRE', genreHint),
    chunk('STYLE_ZH', styleZh),
    chunk('STYLE_EN', styleEn),
  ]
    .filter(Boolean)
    .join('\n');

  const refContract = [
    'REFERENCE_RULE:',
    ...(slots.length === 0
      ? [
          '- Currently in no-image forced mode: the video API has no reference images yet; @ImageN may be omitted, and if written it is only a placeholder before images are added — verify against the actual upload order before delivery.',
          '- Never refer to reference images as @Scene, @Name, @PropName, or similar; when images exist, always use @ImageN (matching the MAP).',
        ]
      : [
          '- When binding to a reference image, write only the @ImageN listed in IMAGE_SLOT_MAP (Arabic digits, e.g. @Image1, @Image2).',
          '- Never refer to reference images as @Scene, @Name, @LinWei, @PropName, or similar; when an image must be referenced, always use @ImageN.',
          '- If @Image1 is the "scene": write only environment/lighting/set dressing; character appearance and actions follow CHARACTER_IMAGE_BINDING from @Image2. If the first reference image is a character, follow the MAP.',
          '- If the scene reference is a four-panel/nine-panel or other collage: see SCENE_REFERENCE_LAYOUT; the finished video must be a single continuous take — do not mimic the collage layout.',
        ]),
    '- Keep one ASCII space between each @ImageN and the following text (post-processing also fixes this, but the model should write it correctly).',
    '- ORDERED_CHARACTER_NAMES is only for understanding the plot; never use it as an image placeholder.',
    `Reference slots with images: ${slots.length}; bound characters (incl. imageless): ${charCount}; bound props (incl. imageless): ${propCount}`,
  ].join('\n');

  const assetLine = `ORDERED_CHARACTER_NAMES (plot understanding only): ${charNames || 'none'}\nORDERED_PROP_NAMES: ${propNames.join(', ') || 'none'}`;

  if (lines.length === 0 && !sceneBlock && !charNames && !propNames.length) {
    return { ok: false, code: 'bad_request', message: 'This storyboard has no usable information yet; please fill in action, dialogue, video prompt, or bind a scene/character first' };
  }

  const hasSceneSlot = slots.some((s) => s.kind === 'scene');
  const sceneLayoutBlock = hasSceneSlot
    ? [
        'SCENE_REFERENCE_LAYOUT (the scene reference image may be a multi-panel / multi-view collage, for content and space reference only; the finished video must not mimic the collage):',
        '- The scene slot (usually @Image1) is often a four-panel, nine-panel, or divided multi-view scene image: extract only furniture, decor, color tone, spatial relationships, and lighting; do not prompt the model to generate "split-screen, grid, multi-panel side-by-side, or replicate the reference image grid".',
        '- Every "Shot k: Tk seconds:" line must state: single continuous take, no grid split-screen in the finished video; the reference collage is only for understanding space and light.',
      ].join('\n')
    : '';

  let episodeScript = '';
  let episodeTableTitle = '';
  try {
    const ep = db.prepare('SELECT script_content, title FROM episodes WHERE id = ? AND deleted_at IS NULL').get(sb.episode_id);
    if (ep) {
      episodeTableTitle = (ep.title && String(ep.title).trim()) || '';
      episodeScript = ep.script_content != null ? String(ep.script_content) : '';
    }
  } catch (_) {}
  const SCRIPT_CAP = 20000;
  if (episodeScript.length > SCRIPT_CAP) {
    episodeScript = `${episodeScript.slice(0, SCRIPT_CAP)}\n...[EPISODE_SCRIPT_TRUNCATED]`;
  }

  const mHeuristic = Math.min(8, Math.max(1, Math.round(durationSec / 5)));
  let shotPacingBlock = '';
  try {
    const all = db
      .prepare(
        'SELECT id, storyboard_number, segment_index, segment_title FROM storyboards WHERE episode_id = ? AND deleted_at IS NULL ORDER BY storyboard_number ASC'
      )
      .all(sb.episode_id);
    const ix = all.findIndex((r) => Number(r.id) === Number(sb.id));
    const totalShots = all.length || 1;
    const posTag =
      ix <= 0 ? 'first_in_episode' : ix === all.length - 1 ? 'last_in_episode' : 'middle_of_episode';
    const prevSeg = ix > 0 ? String(all[ix - 1].segment_title || '').trim() : '';
    const nextSeg = ix >= 0 && ix < all.length - 1 ? String(all[ix + 1].segment_title || '').trim() : '';
    const currSeg = String(sb.segment_title || '').trim();
    const segChange = ix > 0 && currSeg && prevSeg && currSeg !== prevSeg;
    shotPacingBlock = [
      'SHOT_PACING_AND_POSITION:',
      `TOTAL_CLIP_SECONDS: ${durationLabel} (this database storyboard = the full length of one finished-video API call; the M beats below are only beat splits within the same timeline)`,
      `M_HEURISTIC_ONLY: about ${mHeuristic} (do not copy as the final M; decide an integer M from 1–8 based on the script climax, dialogue density, transitions, camera positions, movement, etc.)`,
      `SHOT_ORDER: ${ix >= 0 ? ix + 1 : '?'} / ${totalShots}`,
      `SHOT_POSITION_TAG: ${posTag}`,
      chunk('SEGMENT_TITLE_PREV', prevSeg || null),
      chunk('SEGMENT_TITLE_CURRENT', currSeg || null),
      chunk('SEGMENT_TITLE_NEXT', nextSeg || null),
      segChange
        ? 'BOUNDARY_HINT: the segment title changed from the previous shot → high chance of a transition / new narrative block → you may raise M or spend the first seconds on space/emotion setup before the conflict.'
        : 'BOUNDARY_HINT: same-segment continuation → M can stay conservative; if the ACTION has long dialogue and few camera positions, M=1 is fine but fill the single line with time flow.',
    ].join('\n');
  } catch (_) {
    shotPacingBlock = [
      'SHOT_PACING_AND_POSITION:',
      `TOTAL_CLIP_SECONDS: ${durationLabel}`,
      `M_HEURISTIC_ONLY: about ${mHeuristic}`,
    ].join('\n');
  }

  let neighborDetailBlock = '';
  try {
    const prevFull = db
      .prepare(
        `SELECT storyboard_number, title, segment_title, action, dialogue, narration, shot_type, movement, atmosphere
         FROM storyboards WHERE episode_id = ? AND storyboard_number < ? AND deleted_at IS NULL ORDER BY storyboard_number DESC LIMIT 1`
      )
      .get(sb.episode_id, sb.storyboard_number);
    const nextFull = db
      .prepare(
        `SELECT storyboard_number, title, segment_title, action, dialogue, narration, shot_type, movement, atmosphere
         FROM storyboards WHERE episode_id = ? AND storyboard_number > ? AND deleted_at IS NULL ORDER BY storyboard_number ASC LIMIT 1`
      )
      .get(sb.episode_id, sb.storyboard_number);
    const fmtN = (row, tag) => {
      if (!row) return `${tag}: (none)`;
      const bits = [
        `${tag}:`,
        chunk('N_NUM', row.storyboard_number),
        chunk('N_TITLE', row.title),
        chunk('N_SEGMENT', row.segment_title),
        chunk('N_ACTION', row.action),
        chunk('N_DIALOGUE', row.dialogue),
        chunk('N_NARRATION', row.narration),
        chunk('N_SHOT_TYPE', row.shot_type),
        chunk('N_MOVEMENT', row.movement),
        chunk('N_ATMOSPHERE', row.atmosphere),
      ].filter(Boolean);
      return bits.join('\n');
    };
    neighborDetailBlock = [fmtN(prevFull, 'NEIGHBOR_PREV_DETAIL'), '', fmtN(nextFull, 'NEIGHBOR_NEXT_DETAIL')].join('\n');
  } catch (_) {}

  const multiBeatContract = [
    'MULTI_BEAT_OUTPUT (multi-beat copy within one finished-video API call):',
    '- Total lines = 3 + M. M is the number of beats you choose (timeline beats), an integer 1–8.',
    '- Line 1: "Visual style and type:" …',
    `- Line 2: must be "Generate a video made of the following M shots." (replace M with your integer; it must match the actual count of "Shot 1…Shot M" lines below).`,
    '- Line 3: must equal LINE3_REQUIRED verbatim (see below).',
    '- Lines 4 through (3+M): "Shot 1: T1 seconds:", "Shot 2: T2 seconds:", … "Shot M: TM seconds:" in order; after the colon on each line, write the seconds first, then the motion picture and camera movement for that sub-period.',
    `- Constraint: T1+T2+…+TM must exactly equal TOTAL_CLIP_SECONDS (same value as ${durationLabel}); each Tk>0; beat numbers are consecutive with no gaps.`,
    '- If M=1: a single "Shot 1: TOTAL seconds:" line fills the whole segment; if M>1: each line covers only its own sub-period, and lines connect into a continuous timeline — avoid plot jumps or repeating an action the previous line already completed.',
    '- No extra explanation lines, markdown, or English sub-headings; never write "beats" as multiple independent finished-video API calls.',
  ].join('\n');

  const userPrompt = [
    `TOTAL_CLIP_SECONDS: ${durationLabel}`,
    `DURATION_SECONDS: ${durationLabel}`,
    multiBeatContract,
    shotPacingBlock,
    neighborDetailBlock || null,
    'LINE3_REQUIRED (line 3 must match the full sentence below exactly, including punctuation):',
    line3Required,
    `EPISODE_SCRIPT:\n${episodeScript || '(This episode script is empty; infer pacing only from the storyboard and neighbouring shots, do not invent large new plot sections)'}`,
    chunk('EPISODE_TABLE_TITLE', episodeTableTitle),
    imageSlotMapBlock,
    sceneLayoutBlock || null,
    charBindingBlock,
    styleHintBlock,
    refContract,
    assetLine,
    sceneBlock || null,
    `CONTEXT_PREV_SHORT: ${prevDesc}`,
    `CONTEXT_NEXT_SHORT: ${nextDesc}`,
    '--- STORYBOARD FIELDS ---',
    ...lines,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    ok: true,
    userPrompt,
    durationLabel,
    durationSec,
    sbId,
    episodeId: Number(sb.episode_id) || 0,
    storyboardNumber: Number(sb.storyboard_number) || 0,
  };
}

module.exports = { buildUniversalSegmentUserPromptBundle };

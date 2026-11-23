/**
 * angleService.js
 * Structured angle service: 8 directions x 4 pitch levels x 3 shot sizes = 96 angle combinations
 * Each combination produces a precise English shot description fragment for image generation prompts.
 *
 * Field notes (extended storyboards table fields):
 *   angle_h  TEXT  horizontal direction (front/front_left/left/back_left/back/back_right/right/front_right)
 *   angle_v  TEXT  pitch angle (worm/low/eye_level/high)
 *   angle_s  TEXT  shot size (close_up/medium/wide)
 */

// ─── Enum definitions ────────────────────────────────────────────────────────────────

/** Horizontal direction: 8 directions */
const HORIZONTAL = {
  front:       'front',        // front
  front_left:  'front_left',   // front-left diagonal (45 deg)
  left:        'left',         // straight side profile
  back_left:   'back_left',    // back-left diagonal (135 deg)
  back:        'back',         // straight back
  back_right:  'back_right',   // back-right diagonal
  right:       'right',        // straight right side
  front_right: 'front_right',  // front-right diagonal
};

/** Pitch angle: 4 levels */
const ELEVATION = {
  worm:      'worm',      // extreme low-angle upward shot (worm's-eye view)
  low:       'low',       // low-angle upward shot
  eye_level: 'eye_level', // eye level
  high:      'high',      // high-angle downward shot (bird's-eye view)
};

/** Shot size: 3 levels */
const SHOT_SIZE = {
  close_up: 'close_up', // close-up
  medium:   'medium',   // medium shot
  wide:     'wide',     // long / wide shot
};

// ─── English prompt fragment generation ─────────────────────────────────────────────────────

/**
 * Horizontal direction descriptions
 */
const HORIZONTAL_DESC = {
  front:       'shooting from the front',
  front_left:  'shooting from front-left at 45-degree angle',
  left:        'shooting from the left side, profile view',
  back_left:   'shooting from back-left at 135-degree angle',
  back:        'shooting from behind, character\'s back to camera',
  back_right:  'shooting from back-right at 135-degree angle',
  right:       'shooting from the right side, profile view',
  front_right: 'shooting from front-right at 45-degree angle',
};

/**
 * Pitch angle descriptions
 */
const ELEVATION_DESC = {
  worm:      'extreme low-angle worm\'s eye view, camera near ground pointing sharply upward, strong upward perspective distortion, background shows sky/ceiling',
  low:       'low-angle upward shot, camera below eye-line, slight upward tilt, empowering perspective',
  eye_level: 'eye-level shot, neutral perspective, natural horizontal framing',
  high:      'high-angle bird\'s eye view, camera above looking down, background shows floor/ground with downward perspective distortion',
};

/**
 * Shot size descriptions (with composition notes)
 */
const SHOT_SIZE_DESC = {
  close_up: 'close-up shot (face/bust framing), subject fills most of frame, shallow depth of field, background softly blurred',
  medium:   'medium shot (waist-up to full body), character and immediate surroundings visible, moderate depth of field',
  wide:     'wide shot (full body with environment), subject small relative to scene, deep depth of field, environment context prominent',
};

/**
 * Build the complete English shot description fragment
 * @param {string} h - horizontal direction (a HORIZONTAL enum value)
 * @param {string} v - pitch angle (an ELEVATION enum value)
 * @param {string} s - shot size (a SHOT_SIZE enum value)
 * @returns {string} English prompt fragment
 */
function toPromptFragment(h, v, s) {
  const hDesc = HORIZONTAL_DESC[h] || HORIZONTAL_DESC.front;
  const vDesc = ELEVATION_DESC[v] || ELEVATION_DESC.eye_level;
  const sDesc = SHOT_SIZE_DESC[s] || SHOT_SIZE_DESC.medium;
  return `${sDesc}, ${vDesc}, ${hDesc}`;
}

// ─── Legacy text parsing (backward compatible) ────────────────────────────────────────────────────

/**
 * Legacy keyword -> enum value mapping (loose matching). Chinese keywords are kept so older stored values still parse.
 */
const ZH_H_MAP = [
  { keys: ['背后', '背面', '从背', 'back'],                          val: 'back' },
  { keys: ['前左', '左前', 'front-left', 'front_left'],              val: 'front_left' },
  { keys: ['前右', '右前', 'front-right', 'front_right'],            val: 'front_right' },
  { keys: ['左侧', '正侧', '侧面', 'side', 'left'],                  val: 'left' },
  { keys: ['右侧', 'right'],                                          val: 'right' },
  { keys: ['后左', '左后', 'back-left', 'back_left'],                val: 'back_left' },
  { keys: ['后右', '右后', 'back-right', 'back_right'],              val: 'back_right' },
  { keys: ['正面', '前方', '面向', 'front'],                         val: 'front' },
];

const ZH_V_MAP = [
  { keys: ['虫眼', '极低', 'worm'],               val: 'worm' },
  { keys: ['仰', 'low angle', 'low-angle'],       val: 'low' },
  { keys: ['俯', 'high angle', 'bird'],            val: 'high' },
  { keys: ['平视', 'eye-level', 'eye level'],     val: 'eye_level' },
];

const ZH_S_MAP = [
  { keys: ['特写', '近景', 'close'],              val: 'close_up' },
  { keys: ['全景', '远景', '大全', 'wide', 'long shot', 'establishing'], val: 'wide' },
  { keys: ['中景', '半身', 'medium'],             val: 'medium' },
];

function matchMap(text, map) {
  const t = text.toLowerCase();
  for (const entry of map) {
    if (entry.keys.some(k => t.includes(k.toLowerCase()))) {
      return entry.val;
    }
  }
  return null;
}

/**
 * Parse the structured triplet out of the legacy free-text angle field
 * @param {string} angleText - legacy angle field value (e.g. "high-angle medium shot", "side low")
 * @param {string} shotType  - legacy shot_type field value (can help judge the shot size)
 * @returns {{ h: string, v: string, s: string }}
 */
function parseFromLegacyText(angleText, shotType = '') {
  const combined = `${angleText || ''} ${shotType || ''}`;

  const h = matchMap(combined, ZH_H_MAP) || 'front';
  const v = matchMap(combined, ZH_V_MAP) || 'eye_level';
  const s = matchMap(combined, ZH_S_MAP) || 'medium';

  return { h, v, s };
}

/**
 * Generate the complete English prompt fragment directly from legacy angle text (shortcut)
 * @param {string} angleText
 * @param {string} shotType
 * @returns {string}
 */
function fromLegacyText(angleText, shotType = '') {
  const { h, v, s } = parseFromLegacyText(angleText, shotType);
  return toPromptFragment(h, v, s);
}

/**
 * Convert the structured angle triplet into a short label (for frontend display). The function name is kept for compatibility; labels are now English.
 * @param {string} h
 * @param {string} v
 * @param {string} s
 * @returns {string}
 */
function toChineseLabel(h, v, s) {
  const hLabel = { front:'Front', front_left:'Front-left', left:'Left side', back_left:'Back-left', back:'Back', back_right:'Back-right', right:'Right side', front_right:'Front-right' }[h] || 'Front';
  const vLabel = { worm:'Worm\'s-eye up', low:'Low-angle up', eye_level:'Eye level', high:'High-angle down' }[v] || 'Eye level';
  const sLabel = { close_up:'Close-up', medium:'Medium shot', wide:'Long shot' }[s] || 'Medium shot';
  return `${sLabel}·${vLabel}·${hLabel}`;
}

/**
 * List all 96 angle combinations (for the admin display)
 * @returns {Array<{ h, v, s, label, prompt_fragment }>}
 */
function listAllAngles() {
  const result = [];
  for (const h of Object.values(HORIZONTAL)) {
    for (const v of Object.values(ELEVATION)) {
      for (const s of Object.values(SHOT_SIZE)) {
        result.push({
          h, v, s,
          label: toChineseLabel(h, v, s),
          prompt_fragment: toPromptFragment(h, v, s),
        });
      }
    }
  }
  return result;
}

// ─── Camera movement ────────────────────────────────────────────────────────────────

/** Camera movement enum values */
const MOVEMENT = {
  static:    'static',    // static
  push:      'push',      // push in
  pull:      'pull',      // pull out
  pan:       'pan',       // pan
  tilt:      'tilt',      // tilt (up/down)
  tracking:  'tracking',  // tracking
  crane_up:  'crane_up',  // crane up
  crane_dn:  'crane_dn',  // crane down
  orbit:     'orbit',     // orbit
  handheld:  'handheld',  // handheld
};

/** Camera movement -> English prompt */
const MOVEMENT_DESC = {
  static:   'static locked shot, no camera movement, tripod-mounted',
  push:     'slow push-in dolly shot, camera gradually moves closer to subject',
  pull:     'pull-back dolly shot, camera gradually moves away from subject',
  pan:      'horizontal pan shot, camera sweeps laterally from side to side',
  tilt:     'vertical tilt shot, camera pivots up or down',
  tracking: 'tracking shot, camera follows subject movement, smooth motion',
  crane_up: 'crane up shot, camera rises vertically, revealing wider scene',
  crane_dn: 'crane down shot, camera descends vertically',
  orbit:    'orbiting arc shot, camera circles around subject',
  handheld: 'handheld shot, subtle natural camera shake, documentary feel',
};

/** Legacy keyword -> movement enum (Chinese keywords kept for older stored values) */
const ZH_MOVEMENT_MAP = [
  { keys: ['固定', '不动', 'static', 'locked'],                      val: 'static'   },
  { keys: ['推镜', '推进', '推', 'push in', 'dolly in', 'push'],    val: 'push'     },
  { keys: ['拉镜', '拉出', '拉', 'pull back', 'dolly out', 'pull'], val: 'pull'     },
  { keys: ['横移', '横摇', '摇镜', '摇', 'pan'],                    val: 'pan'      },
  { keys: ['纵摇', '上摇', '下摇', 'tilt'],                         val: 'tilt'     },
  { keys: ['跟镜', '跟拍', '跟随', 'track'],                        val: 'tracking' },
  { keys: ['升镜', '向上', 'crane up'],                              val: 'crane_up' },
  { keys: ['降镜', '向下', 'crane down'],                            val: 'crane_dn' },
  { keys: ['环绕', '绕', 'orbit', 'arc'],                           val: 'orbit'    },
  { keys: ['手持', 'handheld'],                                      val: 'handheld' },
];

/**
 * Convert a movement description or enum value into an English prompt fragment
 * @param {string} movement - a legacy description or an enum value
 * @returns {string|null}
 */
function movementToPrompt(movement) {
  if (!movement) return null;
  const m = String(movement).trim();
  // Try a direct enum match first
  if (MOVEMENT_DESC[m]) return MOVEMENT_DESC[m];
  // Then try the legacy keyword match
  const lower = m.toLowerCase();
  for (const entry of ZH_MOVEMENT_MAP) {
    if (entry.keys.some(k => lower.includes(k.toLowerCase()))) {
      return MOVEMENT_DESC[entry.val] || null;
    }
  }
  return null;
}

// ─── Lighting styles ────────────────────────────────────────────────────────────────

/** Lighting style enum values */
const LIGHTING = {
  natural:      'natural',       // natural light
  front:        'front',         // front light
  side:         'side',          // side light
  backlit:      'backlit',       // backlight
  top:          'top',           // top light
  under:        'under',         // under light
  soft:         'soft',          // soft light
  dramatic:     'dramatic',      // dramatic light (chiaroscuro)
  golden_hour:  'golden_hour',   // golden hour
  blue_hour:    'blue_hour',     // blue hour
  night:        'night',         // night scene / low-key light
  neon:         'neon',          // neon / cyberpunk
};

/** Lighting style -> English prompt */
const LIGHTING_DESC = {
  natural:     'natural ambient lighting, soft and even illumination',
  front:       'flat front lighting, even illumination, minimal shadows',
  side:        'dramatic side lighting, strong contrast between light and shadow',
  backlit:     'backlit, rim lighting, subject silhouetted with halo edge light',
  top:         'harsh overhead top lighting, strong downward shadows',
  under:       'unsettling underlighting, upward low-key light source',
  soft:        'soft diffused lighting, gentle shadows, flattering luminosity',
  dramatic:    'high contrast chiaroscuro lighting, deep shadows, cinematic noir',
  golden_hour: 'warm golden hour sunlight, long low shadows, amber glow',
  blue_hour:   'cool blue hour twilight, moody atmospheric dusk light',
  night:       'low key night lighting, isolated artificial light sources, deep shadows',
  neon:        'vivid neon lighting, colored artificial lights, cyberpunk atmosphere',
};

/** Legacy lighting keywords -> enum (Chinese keywords kept for older stored values) */
const ZH_LIGHTING_MAP = [
  { keys: ['自然光', '日光', 'natural'],          val: 'natural'     },
  { keys: ['顺光', '正面光', 'front light'],      val: 'front'       },
  { keys: ['侧光', 'side light'],                 val: 'side'        },
  { keys: ['逆光', '背光', 'backlit', 'back light'], val: 'backlit'  },
  { keys: ['顶光', '头顶光', 'top light'],        val: 'top'         },
  { keys: ['底光', '脚灯', 'under light'],        val: 'under'       },
  { keys: ['柔光', '散射', 'soft light'],         val: 'soft'        },
  { keys: ['戏剧', '明暗', '强对比', 'dramatic', 'chiaroscuro'], val: 'dramatic' },
  { keys: ['黄金时段', '黄昏', '金色光', 'golden hour'], val: 'golden_hour' },
  { keys: ['蓝调', '傍晚', 'blue hour'],          val: 'blue_hour'   },
  { keys: ['夜景', '夜晚', '低调', 'night'],      val: 'night'       },
  { keys: ['霓虹', '赛博', 'neon', 'cyberpunk'],  val: 'neon'        },
];

function lightingToPrompt(lighting) {
  if (!lighting) return null;
  const l = String(lighting).trim();
  if (LIGHTING_DESC[l]) return LIGHTING_DESC[l];
  const lower = l.toLowerCase();
  for (const entry of ZH_LIGHTING_MAP) {
    if (entry.keys.some(k => lower.includes(k.toLowerCase()))) {
      return LIGHTING_DESC[entry.val] || null;
    }
  }
  return null;
}

// ─── Depth of field ─────────────────────────────────────────────────────────────────────

/** Depth of field enum values */
const DEPTH_OF_FIELD = {
  extreme_shallow: 'extreme_shallow', // extremely shallow depth of field
  shallow:         'shallow',         // shallow depth of field
  medium:          'medium',          // medium depth of field
  deep:            'deep',            // deep depth of field (full focus)
};

/** Depth of field -> English prompt */
const DOF_DESC = {
  extreme_shallow: 'extreme shallow depth of field, razor-thin focus plane, heavy creamy bokeh background',
  shallow:         'shallow depth of field, subject in sharp focus, background softly blurred with bokeh',
  medium:          'moderate depth of field, subject and near surroundings in focus',
  deep:            'deep focus, everything sharp from foreground to background, wide depth of field',
};

/** Legacy depth-of-field keywords -> enum (Chinese keywords kept for older stored values) */
const ZH_DOF_MAP = [
  { keys: ['极浅', '大光圈', 'extreme shallow', 'razor thin'],   val: 'extreme_shallow' },
  { keys: ['浅Depth of field', '浅', 'shallow', 'bokeh'],                  val: 'shallow'         },
  { keys: ['中Depth of field', '适中', 'medium dof'],                      val: 'medium'          },
  { keys: ['深Depth of field', '全焦', '超焦', 'deep focus', 'deep dof'],  val: 'deep'            },
];

function dofToPrompt(dof) {
  if (!dof) return null;
  const d = String(dof).trim();
  if (DOF_DESC[d]) return DOF_DESC[d];
  const lower = d.toLowerCase();
  for (const entry of ZH_DOF_MAP) {
    if (entry.keys.some(k => lower.includes(k.toLowerCase()))) {
      return DOF_DESC[entry.val] || null;
    }
  }
  return null;
}

/**
 * Build the complete camera parameter description (shot size / pitch / direction + movement + lighting + depth of field)
 */
function toCinematicFragment(h, v, s, movement, lighting, dof) {
  const parts = [toPromptFragment(h, v, s)];
  const mvDesc  = movementToPrompt(movement);
  const ltDesc  = lightingToPrompt(lighting);
  const dofDesc = dofToPrompt(dof);
  if (mvDesc)  parts.push(mvDesc);
  if (ltDesc)  parts.push(ltDesc);
  if (dofDesc) parts.push(dofDesc);
  return parts.join(', ');
}

// ─── Fast inference (no AI, keyword matching on existing fields) ────────────────────────────────

/**
 * Quickly infer movement / lighting_style / depth_of_field from a storyboard's existing fields
 * Used to bulk-fill older storyboards, and as a fallback when the AI did not output the field for a new storyboard.
 * @param {object} sb - storyboard object (with atmosphere, time, angle_s, shot_type, movement, etc.)
 * @returns {{ movement: string|null, lighting_style: string|null, depth_of_field: string|null }}
 */
function inferPhotographyParams(sb) {
  const atm  = (sb.atmosphere || '').toLowerCase();
  const time = (sb.time || '').toLowerCase();
  const desc = (sb.description || '').toLowerCase();
  const action = (sb.action || '').toLowerCase();
  const combined = `${atm} ${time} ${desc} ${action}`;

  // ── Lighting inference (in priority order) ──
  let lighting = null;
  if (/霓虹|赛博|neon|cyberpunk/.test(combined))                              lighting = 'neon';
  else if (/逆光|背光|backlit|轮廓光|rim light/.test(combined))               lighting = 'backlit';
  else if (/戏剧|明暗|强对比|chiaroscuro|dramatic|noir/.test(combined))       lighting = 'dramatic';
  else if (/黄金时段|黄昏|金色光|夕阳|落日|golden/.test(combined))            lighting = 'golden_hour';
  else if (/蓝调|蓝光|暮色|blue hour|twilight/.test(combined))                lighting = 'blue_hour';
  else if (/夜晚|夜景|深夜|午夜|night/.test(combined))                        lighting = 'night';
  else if (/顶光|头顶|top light/.test(combined))                              lighting = 'top';
  else if (/底光|脚灯|underlight/.test(combined))                             lighting = 'under';
  else if (/侧光|side light|侧面光/.test(combined))                           lighting = 'side';
  else if (/柔光|散射|soft light|soft/.test(combined))                        lighting = 'soft';
  else if (/顺光|正面光|front light/.test(combined))                          lighting = 'front';
  else if (/自然光|日光|阳光|natural light|sunlight/.test(combined))          lighting = 'natural';
  else if (/白天|清晨|午后|daytime|morning|afternoon/.test(combined))         lighting = 'natural';

  // ── Depth of field inference (by shot size) ──
  let dof = null;
  const angleS = sb.angle_s || '';
  const shotType = (sb.shot_type || '').toLowerCase();
  if (angleS === 'close_up' || /特写|close.?up|extreme close/.test(shotType)) {
    dof = 'shallow';
  } else if (angleS === 'wide' || /大远景|远景|long shot|wide shot/.test(shotType)) {
    dof = 'deep';
  } else if (angleS === 'medium' || /中景|medium shot/.test(shotType)) {
    dof = 'medium';
  }

  // ── Movement inference (fall back from a legacy movement value to the enum) ──
  let movement = null;
  const rawMovement = (sb.movement || '').trim();
  if (rawMovement) {
    // Use it directly when it is already an enum value, otherwise try the legacy mapping
    movement = MOVEMENT_DESC[rawMovement] ? rawMovement : null;
    if (!movement) {
      const lower = rawMovement.toLowerCase();
      for (const entry of ZH_MOVEMENT_MAP) {
        if (entry.keys.some(k => lower.includes(k.toLowerCase()))) {
          movement = entry.val;
          break;
        }
      }
    }
    if (!movement) movement = rawMovement; // Keep the raw value; it is translated dynamically during image generation
  }

  return { movement: movement || null, lighting_style: lighting, depth_of_field: dof };
}

module.exports = {
  HORIZONTAL,
  ELEVATION,
  SHOT_SIZE,
  MOVEMENT,
  LIGHTING,
  DEPTH_OF_FIELD,
  toPromptFragment,
  toCinematicFragment,
  movementToPrompt,
  lightingToPrompt,
  dofToPrompt,
  inferPhotographyParams,
  parseFromLegacyText,
  fromLegacyText,
  toChineseLabel,
  listAllAngles,
};

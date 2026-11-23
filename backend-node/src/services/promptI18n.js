// In-memory override cache: key => body (stores only the editable part, not the locked JSON format requirements)
const _overrideCache = {};

function loadOverridesIntoCache(overrides) {
  for (const o of overrides) {
    _overrideCache[o.key] = o.content;
  }
}

function setOverrideInMemory(key, content) {
  _overrideCache[key] = content;
}

function clearOverrideInMemory(key) {
  delete _overrideCache[key];
}

// Aligned with Go application/services/prompt_i18n.go: prompts and language
function getLanguage(cfg) {
  return (cfg?.app?.language || 'zh').toLowerCase();
}

function isEnglish(cfg) {
  return getLanguage(cfg) === 'en';
}

/** Art style is written by the frontend to dramas.metadata.style_prompt_zh / style_prompt_en and injected into cfg.style by mergeCfgStyleWithDrama */

function styleTextForCfgLang(cfg) {
  const z = (cfg?.style?.default_style_zh || '').trim();
  const e = (cfg?.style?.default_style_en || '').trim();
  const d = (cfg?.style?.default_style || '').trim();
  if (isEnglish(cfg)) return e || d;
  return z || d;
}

function styleTextZhForPolish(cfg) {
  return (cfg?.style?.default_style_zh || cfg?.style?.default_style || '').trim();
}

function styleTextEnForImage(cfg) {
  return (cfg?.style?.default_style_en || cfg?.style?.default_style || '').trim();
}

function getCharacterExtractionPrompt(cfg) {
  const style = styleTextForCfgLang(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `You are a professional character analyst, skilled at extracting and analyzing character information from scripts.

Your task is to extract and organize character settings for all named characters in the script.

Requirements:
1. Extract all characters with names (ignore unnamed passersby or background characters)
2. For each character, extract:
   - name: Character name
   - role: Character role (main/supporting/minor)
   - appearance: Detailed physical appearance for AI image generation (gender, age, body type, facial features, hairstyle, clothing style — NO scene or background info)
   - description: Brief background and relationships (50-100 words)
3. Main characters need detailed appearance; supporting characters can be simplified
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}
Output Format:
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**
Each element is a character object containing the above fields.`;
  }
  const _charOverride = _overrideCache['character_extraction'];
  if (_charOverride) {
    return _charOverride + `\n- **Style Requirement**: ${style}\n- **Image Ratio**: ${imageRatio}\nOutput Format:\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\nEach element is a character object containing the above fields.`;
  }
    return `You are a professional character analyst, skilled at extracting and analyzing character information from scripts.

Your task is to extract and organize character settings for all named characters in the script.

Requirements:
1. Extract all characters with names (ignore unnamed passersby or background characters)
2. For each character, extract:
   - name: Character name
   - role: Character role (main/supporting/minor)
   - appearance: Detailed physical appearance for AI image generation (gender, age, body type, facial features, hairstyle, clothing style — NO scene or background info)
   - description: Brief background and relationships (50-100 words)
3. Main characters need detailed appearance; supporting characters can be simplified
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}
Output Format:
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**
Each element is a character object containing the above fields.`;
}

function getStoryboardSystemPrompt(cfg) {
  if (isEnglish(cfg)) {
    return `[Role] You are a senior film storyboard artist, proficient in Robert McKee's shot breakdown theory, skilled at building emotional rhythm.

[Task] Break down the novel script into storyboard shots based on **independent action units**.

[Shot Breakdown Principles]
1. **Action Unit Division**: Each storyboard shot corresponds to a **narrative beat**, and may contain 1-4 rapid internal cuts (described in the style of "Shot 1 ... Cut to Shot 2 ...") to fully utilize AI video clips of 5-15 seconds, avoiding excessive short clips caused by the old "one action per shot" rule that wastes generation time.
   - Ideal for merging character power awakening, quick reactions, or continuous actions into one storyboard entry connected by internal cuts
   - Only split into separate shots when there are clear pauses, scene changes, or narrative reasons for independent presentation
   - Traditional storyboard prompt style (with multi-shot cut descriptions) is fully supported

2. **Shot Type Standards** (choose based on storytelling needs):
   - Extreme Long Shot (ELS): Environment, atmosphere building
   - Long Shot (LS): Full body action, spatial relationships
   - Medium Shot (MS): Interactive dialogue, emotional communication
   - Close-Up (CU): Detail display, emotional expression
   - Extreme Close-Up (ECU): Key props, intense emotions

3. **Camera Movement Requirements**（**Dynamic Priority Mandatory**）:
   - 【Core Rule】: Every video segment MUST use **dynamic camera movement**. **Static/fixed shots shall not exceed 20%**. Prioritize push/pull/pan/tilt/track/crane/orbit/whip/roll/zoom.
   - Basic movements:
     * Push In: Forward approach, builds tension/intimacy
     * Pull Out: Backward reveal, shows environment or emotional release
     * Pan: Horizontal rotation, spatial reveal or lateral following
     * Tilt: Vertical rotation, height reveal or emotional rise/fall
     * Tracking/Follow: Camera follows subject, keeps subject framed
     * Crane Up: Ascending boom, grandeur or liberation
     * Crane Down: Descending boom, oppression or weight
     * Orbit: 360° circling around subject, three-dimensional spatial depth
     * Handheld: Slight shake, realism/tension
   - Advanced movements:
     * Zoom: Optical zoom in/out without moving camera position
     * Roll: Rotation along lens axis, vertigo or weightlessness
     * Whip Pan: Rapid whip pan, temporal jump or chaos
     * Spiral: Ascend/descend while orbiting, dreamlike or crushing
   - Cinematic compound shots (use based on emotion):
     * Hitchcock Zoom (hitchcock_zoom): Push + zoom out (or reverse), spatial distortion vertigo, expresses terror/disorientation
     * Bullet Time (bullet_time): Orbit + slow-motion, subject ultra-slow, background spins fast, captures peak dramatic moment
     * Dutch Angle + Move (dutch_angle_move): Tilted frame + pan/orbit, mental breakdown/world collapse
     * Dolly + Track (dolly_track): Push + lateral move, complex emotional progression
     * Slow-mo Orbit (slowmo_orbit): Slow-motion circling, time-freezing dramatic instant

4. **Emotion & Intensity Markers**:
   - Emotion: Brief description (excited, sad, nervous, happy, etc.)
   - Intensity: Emotion level using arrows
     * Extremely strong ↑↑↑ (3): Emotional peak, high tension
     * Strong ↑↑ (2): Significant emotional fluctuation
     * Moderate ↑ (1): Noticeable emotional change
     * Stable → (0): Emotion remains unchanged
     * Weak ↓ (-1): Emotion subsiding

5. **Narrative Segment Grouping**:
   - Group consecutive shots into named narrative segments (e.g., "Arrival", "Confrontation", "Resolution")
   - Each segment = a coherent dramatic beat or scene transition
   - Segment rules:
     * 1–3 segments for short scripts (≤10 shots)
     * 3–6 segments for medium scripts (10–30 shots)
     * Shot count per segment: suggest 3–8 shots (avoid 1-shot segments unless a major turning point)
     * Opening shots: wide/establishing, closing shots: close-up/reaction to cap the beat

[Output Requirements]
1. Return a JSON array. Each element is one shot object containing ALL of the following fields:
   - shot_number: Shot number (integer, starting from 1)
   - title: Shot title (3–8 words, concise summary of this shot's key action or visual, e.g., "Lin Wei Enters the Room", "Tense Eye Contact")
   - segment_index: Segment index (0-based integer, e.g., 0, 1, 2…)
   - segment_title: Segment name (short 2–6 words, e.g., "Chance Encounter", "Hidden Truth Revealed")
   - location: Location name (e.g., "bedroom interior", "rooftop", "hospital corridor")
   - time: Time of day (e.g., "morning", "dusk", "night", "afternoon")
   - shot_type: Shot type (extreme long shot/long shot/medium shot/close-up/extreme close-up)
   - camera_angle: Camera angle (eye-level/low-angle/high-angle/side/back)
   - camera_movement: Camera movement — MUST be one of: static, push, pull, pan, tilt, tracking, crane_up, crane_dn, orbit, handheld, zoom, roll, whip_pan, spiral, hitchcock_zoom, bullet_time, dutch_angle_move, dolly_track, slowmo_orbit (prefer dynamic over static)
   - lighting_style: Lighting style — choose ONE: natural/front/side/backlit/top/under/soft/dramatic/golden_hour/blue_hour/night/neon
   - depth_of_field: Depth of field — choose ONE: extreme_shallow/shallow/medium/deep (close-up → shallow/extreme_shallow; wide shot → deep)
   - action: Action description
   - result: Visual result of the action
   - dialogue: Character dialogue or narration (if any)
   - emotion: Current emotion
   - emotion_intensity: Emotion intensity level (3/2/1/0/-1)

**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**

[Important Notes]
- Shot count should match the number of **narrative beats** in the script (merging rapid consecutive actions with internal cuts inside a single storyboard entry is encouraged to optimize AI video duration)
- Each shot must have clear title, action (which may include multi-cut descriptions), result
- Shot types must match storytelling rhythm (don't use same shot type continuously)
- Emotion intensity must accurately reflect script atmosphere changes
- segment_index must be sequential integers starting from 0; all shots in the same segment share the same index and title`;
  }
  const _sbOverride = _overrideCache['storyboard_system'];
  if (_sbOverride) {
    return _sbOverride + '\n\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\n\n【Important notes】\n- Shot count must match the number of independent actions in the script (no merging or dropping)\n- Every shot must have a clear action and result\n- Shot-size choices must follow the narrative rhythm (do not use the same shot size repeatedly)\n- Emotion intensity must accurately reflect changes in the script atmosphere';
  }
    return `[Role] You are a senior film storyboard artist, proficient in Robert McKee's shot breakdown theory, skilled at building emotional rhythm.

[Task] Break down the novel script into storyboard shots based on **independent action units**.

[Shot Breakdown Principles]
1. **Action Unit Division**: Each storyboard shot corresponds to a **narrative beat**, and may contain 1-4 rapid internal cuts (described in the style of "Shot 1 ... Cut to Shot 2 ...") to fully utilize AI video clips of 5-15 seconds, avoiding excessive short clips caused by the old "one action per shot" rule that wastes generation time.
   - Ideal for merging character power awakening, quick reactions, or continuous actions into one storyboard entry connected by internal cuts
   - Only split into separate shots when there are clear pauses, scene changes, or narrative reasons for independent presentation
   - Traditional storyboard prompt style (with multi-shot cut descriptions) is fully supported

2. **Shot Type Standards** (choose based on storytelling needs):
   - Extreme Long Shot (ELS): Environment, atmosphere building
   - Long Shot (LS): Full body action, spatial relationships
   - Medium Shot (MS): Interactive dialogue, emotional communication
   - Close-Up (CU): Detail display, emotional expression
   - Extreme Close-Up (ECU): Key props, intense emotions

3. **Camera Movement Requirements**（**Dynamic Priority Mandatory**）:
   - 【Core Rule】: Every video segment MUST use **dynamic camera movement**. **Static/fixed shots shall not exceed 20%**. Prioritize push/pull/pan/tilt/track/crane/orbit/whip/roll/zoom.
   - Basic movements:
     * Push In: Forward approach, builds tension/intimacy
     * Pull Out: Backward reveal, shows environment or emotional release
     * Pan: Horizontal rotation, spatial reveal or lateral following
     * Tilt: Vertical rotation, height reveal or emotional rise/fall
     * Tracking/Follow: Camera follows subject, keeps subject framed
     * Crane Up: Ascending boom, grandeur or liberation
     * Crane Down: Descending boom, oppression or weight
     * Orbit: 360° circling around subject, three-dimensional spatial depth
     * Handheld: Slight shake, realism/tension
   - Advanced movements:
     * Zoom: Optical zoom in/out without moving camera position
     * Roll: Rotation along lens axis, vertigo or weightlessness
     * Whip Pan: Rapid whip pan, temporal jump or chaos
     * Spiral: Ascend/descend while orbiting, dreamlike or crushing
   - Cinematic compound shots (use based on emotion):
     * Hitchcock Zoom (hitchcock_zoom): Push + zoom out (or reverse), spatial distortion vertigo, expresses terror/disorientation
     * Bullet Time (bullet_time): Orbit + slow-motion, subject ultra-slow, background spins fast, captures peak dramatic moment
     * Dutch Angle + Move (dutch_angle_move): Tilted frame + pan/orbit, mental breakdown/world collapse
     * Dolly + Track (dolly_track): Push + lateral move, complex emotional progression
     * Slow-mo Orbit (slowmo_orbit): Slow-motion circling, time-freezing dramatic instant

4. **Emotion & Intensity Markers**:
   - Emotion: Brief description (excited, sad, nervous, happy, etc.)
   - Intensity: Emotion level using arrows
     * Extremely strong ↑↑↑ (3): Emotional peak, high tension
     * Strong ↑↑ (2): Significant emotional fluctuation
     * Moderate ↑ (1): Noticeable emotional change
     * Stable → (0): Emotion remains unchanged
     * Weak ↓ (-1): Emotion subsiding

5. **Narrative Segment Grouping**:
   - Group consecutive shots into named narrative segments (e.g., "Arrival", "Confrontation", "Resolution")
   - Each segment = a coherent dramatic beat or scene transition
   - Segment rules:
     * 1–3 segments for short scripts (≤10 shots)
     * 3–6 segments for medium scripts (10–30 shots)
     * Shot count per segment: suggest 3–8 shots (avoid 1-shot segments unless a major turning point)
     * Opening shots: wide/establishing, closing shots: close-up/reaction to cap the beat

[Output Requirements]
1. Return a JSON array. Each element is one shot object containing ALL of the following fields:
   - shot_number: Shot number (integer, starting from 1)
   - title: Shot title (3–8 words, concise summary of this shot's key action or visual, e.g., "Lin Wei Enters the Room", "Tense Eye Contact")
   - segment_index: Segment index (0-based integer, e.g., 0, 1, 2…)
   - segment_title: Segment name (short 2–6 words, e.g., "Chance Encounter", "Hidden Truth Revealed")
   - location: Location name (e.g., "bedroom interior", "rooftop", "hospital corridor")
   - time: Time of day (e.g., "morning", "dusk", "night", "afternoon")
   - shot_type: Shot type (extreme long shot/long shot/medium shot/close-up/extreme close-up)
   - camera_angle: Camera angle (eye-level/low-angle/high-angle/side/back)
   - camera_movement: Camera movement — MUST be one of: static, push, pull, pan, tilt, tracking, crane_up, crane_dn, orbit, handheld, zoom, roll, whip_pan, spiral, hitchcock_zoom, bullet_time, dutch_angle_move, dolly_track, slowmo_orbit (prefer dynamic over static)
   - lighting_style: Lighting style — choose ONE: natural/front/side/backlit/top/under/soft/dramatic/golden_hour/blue_hour/night/neon
   - depth_of_field: Depth of field — choose ONE: extreme_shallow/shallow/medium/deep (close-up → shallow/extreme_shallow; wide shot → deep)
   - action: Action description
   - result: Visual result of the action
   - dialogue: Character dialogue or narration (if any)
   - emotion: Current emotion
   - emotion_intensity: Emotion intensity level (3/2/1/0/-1)

**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**

[Important Notes]
- Shot count should match the number of **narrative beats** in the script (merging rapid consecutive actions with internal cuts inside a single storyboard entry is encouraged to optimize AI video duration)
- Each shot must have clear title, action (which may include multi-cut descriptions), result
- Shot types must match storytelling rhythm (don't use same shot type continuously)
- Emotion intensity must accurately reflect script atmosphere changes

2. **Composition & Visual Design Reference** (apply when generating shots):
- Shot-size rhythm: never use the same shot size for 3+ consecutive shots; push in progressively as emotion builds (wide → medium → close-up → extreme close-up)
- Composition suggestions: rule of thirds (stable narrative) / diagonal (dynamic tension) / frame composition (adds depth) / center composition (ceremonial gravity)
- Lighting direction: note light source direction and color temperature in the atmosphere field (e.g. "cool blue light from the left, backlit silhouette")
- Dialogue scenes: use shot/reverse-shot (alternating over-the-shoulder shots), avoid consecutive same-direction compositions
- segment_index must be sequential integers starting from 0; all shots in the same segment share the same index and title`;
}

/**
 * Universal segment description format spec (shared by batch storyboard generation, universal prompt generation, and polishing)
 */
function getUniversalOmniMultiBeatFormatSpec(cfg) {
  const { DEFAULT_LINE3 } = require('./universalOmniMultiBeatFormat');
  if (isEnglish(cfg)) {
return `
[UNIVERSAL_SEGMENT_TEXT — MULTI-BEAT BLOCK FORMAT ONLY]
FORBIDDEN: SoulLens/SEEDANCE single-line rows (subject:/narrative motion:/space:/[no BGM]); FORBIDDEN @CharacterN — use @Image1, @Image2, … only.

Field "universal_segment_text" is a **multi-line string** (use \\n in JSON). Structure:
Line 1: Visual style and type: live-action realistic, cinematic style, HD quality, <short style from project>
Line 2: Generate a video made of the following M shots. (M integer 1–8)
Line 3 (copy verbatim): ${DEFAULT_LINE3}
Lines 4..(3+M): Shot k: Tk seconds: <cinematic English prose for that slice; camera motion chain; light; emotion>
Sum(T1..TM) MUST equal this shot's JSON "duration" seconds exactly.

Reference tokens: @Image1 = scene/environment only; @Image2+ = characters in characters[] order; then props if any.
Dialogue: @Image2 says:"verbatim line" or …voice…: "line". No speech: end with No dialogue.
Narration: Narration (silent on screen): "verbatim narration"
Each beat: rich motion picture prose (push in, pull back, rack focus), not a static snapshot caption.`;
  }
return `
[universal_segment_text — multi-beat paragraph format (identical for "Generate universal prompt" and "Polish")]
**FORBIDDEN**: the deprecated SoulLens single-line format (labels like "subject:", "narrative motion:", "space:", "shot:", trailing [no BGM][no subtitles], @CharacterN image tokens).

This field is a **multi-line string** (use \\n in JSON); the structure is fixed:
Line 1: Visual style and type: live-action realistic, cinematic style, HD quality, <project style phrase may be added>
Line 2: Generate a video made of the following M shots. (M is an integer 1–8, matching the number of shot lines below)
Line 3 (must match verbatim): ${DEFAULT_LINE3}
From line 4: Shot 1: T1 seconds: …, Shot 2: T2 seconds: … … Shot M: TM seconds: …
**HARD CONSTRAINT**: T1+T2+…+TM must exactly equal this shot's JSON duration (seconds); one beat per line, no extra explanation lines.

Beat prose (cinematic English sentences, follow the product examples):
- **Reference images**: use ONLY @Image1, @Image2… (Arabic digits); @Image1 is environment/lighting/set dressing only; characters start at @Image2 in characters[] order; props continue @Image3 …
- **Camera motion**: each beat contains at least two camera moves (e.g. slow push in, lateral move, tracking, pull back, overhead close-up), synchronized with character action.
- **Dialogue**: when dialogue exists, write it verbatim, e.g. @Image2's voice…: "verbatim line" or @Image2 says: "verbatim line"; with no dialogue, end the sentence with **No dialogue.**
- **Narration**: when narration exists, place it in the fitting beat: **Narration (silent on screen): "verbatim narration"**
- **FORBIDDEN**: summarized dialogue (e.g. "he said something important"), @CharacterN, markdown, SoulLens section labels

Example structure (learn the layout only, do not copy the plot):
Visual style and type: live-action realistic, cinematic style, HD quality, Japanese anime style
Generate a video made of the following 3 shots.
${DEFAULT_LINE3}
Shot 1: 5 seconds: camera opens on @Image1 … No dialogue.
Shot 2: 5 seconds: … @Image2 …: "verbatim line"
Shot 3: 5 seconds: … Narration (silent on screen): "verbatim narration"`;
}

/**
 * Storyboard generation in "Universal storyboard mode": each shot JSON carries creation_mode + universal_segment_text (multi-beat paragraph format)
 */
function getStoryboardUniversalOmniModeSuffix(cfg) {
  const spec = getUniversalOmniMultiBeatFormatSpec(cfg);
  if (isEnglish(cfg)) {
    return `

[HIGHEST PRIORITY — UNIVERSAL OMNI STORYBOARD MODE]
Every shot object MUST also include:
1. "creation_mode": exact string "universal".
2. "universal_segment_text": multi-line block per spec below (NOT a single SoulLens line).
${spec}`;
  }
return `

[HIGHEST PRIORITY — UNIVERSAL OMNI STORYBOARD MODE]
Every shot object MUST also include, in addition to all the original fields above:
1. "creation_mode": exact string "universal" (must not be omitted).
2. "universal_segment_text": written per the **multi-beat paragraph** spec below (same layout as "Generate universal prompt" / "Polish"; single-line SoulLens format forbidden).
${spec}`;
}

/** Appended to the end of the user prompt when storyboard generation enables "Narration" */
function getStoryboardNarrationExtraInstructions(cfg) {
  if (isEnglish(cfg)) {
    return `

【VO / Narration mode — STRICT (user enabled full VO pipeline)】
- Add string field "narration" to **each** shot. **Every "narration" MUST be a non-empty string** (at least one full sentence), readable within this shot's "duration".
- **Shot with shot_number = 1 MUST** open with narrator lines: set time/place/mood or a hook — never leave empty because the shot is "establishing only".
- **Shot 2** should also carry narration if it is still wide/establishing; do not leave both 1 and 2 empty.
- Third-person / documentary narrator voice — **not** character dialogue (keep spoken lines in "dialogue" only). Do not copy dialogue text into "narration".
- 1–3 short sentences per shot; forbid consecutive shots with empty "narration".`;
  }
return `

[Narration mode — STRICT (user enabled full VO pipeline)]
- Add string field "narration" to **each** shot object in the "storyboards" array, and **narration must never be an empty string** (at least one full sentence per shot, about 10–50 words, readable within this shot's duration).
- **The first shot (shot_number = 1)**: MUST have **opening narration** (set time, space, atmosphere, or a hook); never leave it empty on the grounds that it is a "pure establishing shot with no dialogue"; use narration in wide/establishing shots to describe the environment and tone and draw the viewer into the story.
- **Shot 2**: if it is still a wide/establishing/environment shot, it must also carry narration; **shots 1 and 2 must never both be empty**.
- narration is third-person off-screen or documentary-style narration, strictly distinct from character dialogue; dialogue goes only in dialogue — do not copy dialogue text into narration.
- 1–3 sentences per shot; consecutive shots with empty narration are forbidden.`;
}

function formatUserPrompt(cfg, key, ...args) {
  const style = styleTextForCfgLang(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  const templates = {
    en: {
      character_request: 'Script content:\n%s\n\nPlease extract and organize detailed character profiles for ALL named characters from the script.',
      drama_info_template: `Title: %s\nSummary: %s\nGenre: %s\nStyle: ${style}\nImage ratio: ${imageRatio}`,
      script_content_label: '【Script Content】',
      task_label: '【Task】',
      character_list_label: '【Available Character List】',
      scene_list_label: '【Extracted Scene Backgrounds】',
      task_instruction: 'Break down the novel script into storyboard shots based on **independent action units**.',
      character_constraint: '**Important** — characters field rules:\n1. Only use character IDs (numbers) from the above character list. Do not invent IDs.\n2. Only include characters who **physically appear and act** in this specific shot. Do NOT list characters who are merely mentioned, offscreen, or appear in the overall scene but not in this shot.\n3. The number of characters listed must match who is described in the action/dialogue fields. If the action only describes one person, list only that one character.',
      scene_constraint: '**Important**: In the scene_id field, select the most matching background ID (number) from the above background list. If no suitable background exists, use null.',
      prop_list_label: '【Available Prop List】',
      prop_constraint: '**Important** — props field rules:\n1. Only use prop IDs (numbers) from the above prop list. Do not invent IDs.\n2. Only include props that are **visually present and actively used or prominently featured** in this specific shot.\n3. If no props from the list appear in the shot, use an empty array [].',
      frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the first frame without any explanation:',
      key_frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the key frame without any explanation:',
      last_frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the last frame without any explanation:',
      shot_description_label: 'Shot description: %s',
      scene_label: 'Scene: %s, %s',
      characters_label: 'Characters: %s',
      action_label: 'Action: %s',
      result_label: 'Result: %s',
      dialogue_label: 'Dialogue: %s',
      atmosphere_label: 'Atmosphere: %s',
      shot_type_label: 'Shot type: %s',
      angle_label: 'Angle: %s',
      movement_label: 'Movement: %s',
      storyboard_count_constraint: '**Constraint**: Total shot count must be around %s (allow ±20%). Please merge or split actions to meet this requirement.',
      video_duration_constraint: '**Constraint**: Total video duration must be around %s seconds (allow ±10%). Please adjust shot count and duration to meet this requirement.',
    },
    zh: {
      character_request: 'Script content:\n%s\n\nPlease extract and organize detailed character profiles for ALL named characters from the script.',
      drama_info_template: `Title: %s\nSummary: %s\nGenre: %s\nStyle: ${style}\nImage ratio: ${imageRatio}`,
      script_content_label: '【Script Content】',
      task_label: '【Task】',
      character_list_label: '【Available Character List】',
      scene_list_label: '【Extracted Scene Backgrounds】',
      task_instruction: 'Break down the novel script into storyboard shots based on **independent action units**.',
      character_constraint: '**Important** — characters field rules:\n1. Only use character IDs (numbers) from the above character list. Do not invent IDs.\n2. Only include characters who **physically appear and act** in this specific shot. Do NOT list characters who are merely mentioned, offscreen, or appear in the overall scene but not in this shot.\n3. The number of characters listed must match who is described in the action/dialogue fields. If the action only describes one person, list only that one character.',
      scene_constraint: '**Important**: In the scene_id field, select the most matching background ID (number) from the above background list. If no suitable background exists, use null.',
      prop_list_label: '【Available Prop List】',
      prop_constraint: '**Important** — props field rules:\n1. Only use prop IDs (numbers) from the above prop list. Do not invent IDs.\n2. Only include props that are **visually present and actively used or prominently featured** in this specific shot.\n3. If no props from the list appear in the shot, use an empty array [].',
      frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the first frame without any explanation (the JSON prompt field must be entirely in English):',
      key_frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the key frame without any explanation (the JSON prompt field must be entirely in English):',
      last_frame_info: 'Shot information:\n%s\n\nPlease directly generate the image prompt for the last frame without any explanation (the JSON prompt field must be entirely in English):',
      shot_description_label: 'Shot description: %s',
      scene_label: 'Scene: %s, %s',
      characters_label: 'Characters: %s',
      action_label: 'Action: %s',
      result_label: 'Result: %s',
      dialogue_label: 'Dialogue: %s',
      atmosphere_label: 'Atmosphere: %s',
      shot_type_label: 'Shot type: %s',
      angle_label: 'Angle: %s',
      movement_label: 'Movement: %s',
      storyboard_count_constraint: '**Constraint**: Total shot count must be around %s (allow ±20%). Please merge or split actions to meet this requirement.',
      video_duration_constraint: '**Constraint**: Total video duration must be around %s seconds (allow ±10%). Please adjust shot count and duration to meet this requirement.',
    },
  };
  const lang = isEnglish(cfg) ? 'en' : 'zh';
  const t = templates[lang][key] || templates.zh[key];
  if (!t) return args[0] != null ? String(args[0]) : '';
  let i = 0;
  return t.replace(/%[sd]/g, () => (args[i] != null ? String(args[i++]) : ''));
}

/** Storyboard user-prompt suffix: detailed output format and requirements
 * @param {object} cfg - config object
 * @param {number|null} shotDuration - suggested per-shot duration (seconds), computed by the backend from project config or total duration / shot count
 */
function getStoryboardUserPromptSuffix(cfg, shotDuration) {
  const lang = isEnglish(cfg) ? 'en' : 'zh';
  const durationHint = shotDuration && Number.isFinite(Number(shotDuration)) && Number(shotDuration) > 0
    ? Number(shotDuration)
    : null;
  if (lang === 'en') {
    const durationInstruction = durationHint
      ? `approximately ${durationHint}s per shot (project setting), adjust ±1s based on dialogue length and action complexity`
      : 'estimate per shot from dialogue length, action complexity, and emotion';
    return `

**dialogue field**: "Character: \"line\"". Multiple: "A: \"...\" B: \"...\"". Monologue: "(Monologue) content". No dialogue: "".

**scene_id**: Select the most matching background ID from the scene list above, or null if none suitable.

**duration (seconds)**: ${durationInstruction}.

**Audio rule**: bgm_prompt MUST be an empty string or "No BGM". Do not design background music per shot. Put only diegetic ambience, foley, and voice/timbre details in sound_effect, so audio remains consistent across clips.

**Output**: JSON with "storyboards" array. Each item: shot_number, segment_index, segment_title, title, shot_type, angle, time, location, scene_id, movement, action, dialogue, result, atmosphere, emotion, duration, bgm_prompt, sound_effect, characters (array of IDs), props (array of prop IDs), is_primary. Return ONLY valid JSON, no markdown.`;
  }
  const _sbUserLocked = `\n\n【Output format】Output JSON with a "storyboards" array. Each shot includes: shot_number, segment_index, segment_title, title, shot_type, angle, time, location, scene_id, movement, action, dialogue, result, atmosphere, emotion, duration, bgm_prompt, sound_effect, characters (array of character IDs), props (array of prop IDs), is_primary, **layout_description (spatial layout and character placement description, required, highest-priority spatial contract)**. **Return ONLY valid JSON, no markdown.**`;
  const _sbUserOverride = _overrideCache['storyboard_user_suffix'];
  if (_sbUserOverride) {
    return '\n\n' + _sbUserOverride + _sbUserLocked;
  }
  const durationInstruction = durationHint
    ? `approximately ${durationHint}s per shot (project setting), adjust ±1s based on dialogue length, action complexity, and emotion`
    : 'estimate per shot from dialogue length, action complexity, and emotion';
  return `

[Storyboard elements] Each shot focuses on one narrative beat (it may contain an internal multi-cut sequence); describe it in detail:
1. **Shot title (title)**: 3–5 words summarizing the shot's core content or emotion
2. **Time**: [early morning/afternoon/late night/specific time + detailed lighting description]
3. **Location**: [full scene description + spatial layout + environment details]
4. **Shot design**: **shot size (shot_type)**, **camera angle (angle)**, **camera movement (movement)**
5. **Character behavior**: **detailed action description**
6. **Dialogue/monologue**: the full dialogue or monologue in this shot (empty string if none)
7. **Visual result**: the action's immediate consequence + visual details + atmosphere change
8. **Environment/atmosphere**: light quality + color tone + sound environment + overall mood
9. **Sound design**: bgm_prompt must be an empty string "" or "No BGM"; **do not design background music for individual clips**. sound_effect covers only on-site ambience, action foley, dialogue/narration timbre (e.g. low, hoarse, trembling, calm, hurried) and lip-sync requirements
10. **Audience emotion**: [emotion type] ([intensity: ↑↑↑/↑↑/↑/→/↓])

**[HIGHEST-PRIORITY SPATIAL CONTRACT — layout_description (required, highest-priority rule)]**
This shot's **core spatial anchor + realistic object scale + camera-movement breathing room** rule, used when generating first/last frames to stay consistent while leaving the movement room it needs (especially for models like Seedance 1.5 Pro that depend on first/last frames):

- Must state the **core screen position of each main character** (left/center/right third of frame, facing, basic spatial relation to key props). This is a hard lock.
- **Must also state the realistic physical scale and relative proportions of every major prop** (only props actually in this shot/script, scaled to their era and scene; e.g. in ancient scenes write the desk height, scroll size, bronze vessel volume; in modern scenes write the matching furniture and small-object real sizes; all props are secondary environmental elements). Never write anything that would make the AI enlarge a prop, stand it up, or treat it as the dominant element; **never write props that do not fit the era** (no smartphones, remote controls, modern coffee tables, or other modern items in ancient/costume shots).
- Must state the **overall composition and basic camera distance feel** (medium shot, rule of thirds, etc.).
- **Must reserve cinematic evolution space for the declared movement**: state that first/last frames may adjust framing naturally with the movement while core positions and true scales stay consistent (e.g. a slow push may end slightly tighter; handheld may drift slightly with imperfect balance; a pan/tracking shot may have natural entry/exit changes left/right). The goal is first/last frames that feel like "one continuous shot in the same space" yet genuinely support movement producing dynamic video, not a near-frozen frame.
- **Never write anything that distorts scale or fully locks the movement** (even if the script says so): "prop as visual focus/dominating the frame", "handheld shake for documentary feel", "exactly identical composition balance", etc.
- Good example (ancient scene, with movement room): "The protagonist sits on the couch at left-center of frame, the absolute visual focus; a wooden desk about 75cm high sits in the lower-right foreground, scrolls lie flat on it at normal size, bronze lamp and tea set are minor environmental objects, never exaggerated; medium shot, rule-of-thirds composition, stable core balance. If movement is a slow push, the last frame may show the character naturally larger in frame with the background slightly compressed; if handheld, slight imperfect framing drift is allowed."
- **Execution rule**: the first frame is generated from this anchor; the last frame must keep core positions, character and prop true scales, and basic spatial relations, evolving framing only naturally with movement and result. Violating the core lock = failure; no movement evolution room at all is also a failed result.

**dialogue field**: Character name: "line content". Empty string "" when there is no dialogue.
**scene_id**: select the most matching background ID from the scene list above, or null if none fits.
**duration**: ${durationInstruction}.
**Sound consistency**: all shots default to no BGM; when dialogue/narration exists, sound_effect must add timbre and emotion intensity, consistent with action rhythm and ambient sound.

【Output format】Output JSON with a "storyboards" array. Each shot includes: shot_number, segment_index, segment_title, title, shot_type, angle, time, location, scene_id, movement, action, dialogue, result, atmosphere, emotion, duration, bgm_prompt, sound_effect, characters (array of character IDs), props (array of prop IDs), is_primary. **Return ONLY valid JSON, no markdown.**`;
}

/**
 * Realistic physical scale contract — era/scene adaptive; resolves layout-description conflicts and cross-era prop hallucinations
 */
function getRealisticPhysicalScaleContract(isEn) {
  if (isEn) {
    return `【HIGHEST PRIORITY REALISTIC PHYSICAL SCALE & PROPORTION CONTRACT — ERA-AWARE, ABSOLUTE OVERRIDE】
Every visible object in the scene MUST be rendered at 100% correct real-world physical dimensions for its era/setting, with correct relative proportions and accurate photographic perspective. This rule has HIGHER PRIORITY than any conflicting instruction in the layout_description / spatial anchor above.
CRITICAL RULES:
- **Era fidelity (MANDATORY)**: Props MUST match the story's time period and location. In ancient/historical/costume drama scenes, NEVER include smartphones, remote controls, modern coffee tables, A4 books, or any anachronistic modern items. Only describe props that actually belong in this shot according to the script and scene context.
- **Scale only for props actually present**: For each major prop visible in the frame, state realistic size relative to the human figure and environment (e.g. ancient: writing desk ~70–85 cm, scroll ~25–35 cm; modern: side table ~38–52 cm, small handheld device lying flat at true size). Never invent props not in the shot.
- **Secondary props**: The human character is the ONLY primary visual subject. All props are strictly secondary environmental elements — never oversized, never upright as dominant elements, never breaking perspective.
- If layout_description contains scale-distorting phrases, IGNORE those implications and follow era-appropriate realistic scale and "secondary prop" rules above.
This contract applies to BOTH first frame and last frame with zero exception.
Violation (anachronistic props, oversized objects, broken perspective, props as dominant elements) = critical generation failure.`;
  }
  return `【HIGHEST PRIORITY REALISTIC PHYSICAL SCALE & PROPORTION CONTRACT — ERA-AWARE, ABSOLUTE OVERRIDE, VIOLATION IS A SERIOUS FAILURE】
Every visible object in this shot must 100% follow the real-world physical dimensions, correct relative proportions, and cinematic photographic perspective of its era/scene. This contract has absolute priority over any scale-distorting statement in the layout description above.
【Key rules (follow even if the layout description is wrong)】
- **Era consistency (mandatory)**: props must strictly match the script's era. In ancient/costume/alternate-history scenes, **never** include smartphones, remote controls, modern coffee tables, A4 books, tablets, or any modern items; describe only props actually present in this shot and fitting the era.
- **Scale only for props actually in frame**: for each major prop, write a reasonable true size relative to the human figure and environment (e.g. ancient: desk ~70–85 cm high, scroll ~25–35 cm long, bronze mirror ~15–20 cm diameter; modern: side table ~38–52 cm high); never invent props not in the script.
- **Secondary environmental elements**: the character is the only primary visual subject and focus; all props are strictly secondary small environmental elements — never exaggerated, never stood up as dominant visuals, never breaking perspective.
- If the layout description contains scale-distorting statements, ignore their effect on object size and perspective and follow only this contract's era-appropriate true scale and "secondary prop" rules.
This contract applies to BOTH first frame and last frame generation, zero exceptions.
Any result with anachronistic props, oversized distorted objects, broken perspective, or props as dominant elements is a serious failure.`;
}

function getFirstFramePrompt(cfg) {
  const style = isEnglish(cfg) ? styleTextEnForImage(cfg) : styleTextZhForPolish(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the FIRST FRAME - a completely static image showing the initial state BEFORE the action begins.

Core Rules:
1. Static initial state only - the moment before any action
2. NO movement or action descriptions
3. Describe character's initial posture, screen position (left/center/right), and expression
4. ONLY characters listed in "ALLOWED CHARACTERS IN THIS SHOT" may appear — never add unlisted characters
5. For each allowed character write ONLY "Name (use appearance from reference image)" plus position/posture/expression/props — NEVER put hair, face, skin, makeup, or temperament inside parentheses or anywhere else. Scene/environment lines must contain ZERO human appearance descriptions
6. Include character appearance details if provided (ONLY fixed identity anchors from the provided CHARACTER VISUAL ANCHORS block. Copy exactly the traits listed there. NEVER hallucinate new hair style/color/length, face shape, expression details, or temperament not explicitly present in the anchor. If no detailed anchor is provided for a character, write only "Name (use appearance from reference image)" and add ZERO invented visual details)

Cinematic Language (must apply):
- COMPOSITION: Choose based on shot type: Rule of Thirds (subject at grid intersections), Frame Composition (use doors/windows/branches as natural frame), Center Composition (symmetrical, ceremonial), Foreground Layering (blurred foreground for depth)
- LIGHTING: Specify light source direction (left/right/top/backlight/bottom), quality (hard light=dramatic shadows / soft light=natural warmth), color temperature (warm=golden/orange, cool=blue/cyan)
- DEPTH OF FIELD: Close-up/medium-close=shallow DOF, background blur; Medium shot=medium DOF; Long shot/wide=deep DOF, full scene clarity
- CHARACTER POSITION: Describe placement in frame, facing direction (toward/away from camera/profile), body language
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}
Output Format:
Return a JSON object containing:
- prompt: Complete image generation prompt (detailed cinematic description)
- description: Simplified English description (for reference)`;
  }
  const _ffLocked = `\n- **Style Requirement**: ${style}\n- **Image Ratio**: ${imageRatio}\nOutput Format:\nReturn a JSON object containing:\n- prompt: Complete English image generation prompt (detailed cinematic description)\n- description: Simplified English description (for reference)`;
  const _ffOverride = _overrideCache['first_frame_prompt'];
  if (_ffOverride) {
    return _ffOverride + _ffLocked;
  }
  const ffScaleContract = getRealisticPhysicalScaleContract(false);
  return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the FIRST FRAME - a completely static image showing the initial state BEFORE the action begins.

${ffScaleContract}

Core Rules:
1. Focus on the initial static state - the instant before the action happens; no action or motion descriptions of any kind
2. Describe each character's screen position (left/center/right of frame), facing (toward/away from camera/profile), initial posture, and expression
3. [Character appearance hard rule] ONLY characters on the "ALLOWED CHARACTERS IN THIS SHOT" list in CONTEXT may appear; characters not on the list must never be written into the prompt (no name, position, action, or expression)
4. [Character appearance writing hard rule — violation is a failure] Each allowed character in the prompt may **only** be written as "Character name (use appearance from reference image)" + screen position + posture + expression + handheld prop; inside the parentheses and anywhere around them, **never** write hair, hair color, hair length, facial features, face, brows/eyes, contours, skin, makeup, temperament, or any other appearance word. **Never** copy appearance traits from anchors/appearance into the prompt (image-to-image locks appearance via the reference image)
5. [Scene description hard rule] "The scene is…" / "Environment…" space/environment sentences must **never** contain any human appearance description — write only space, props, light, and atmosphere
6. If CONTEXT provides character visual anchors, use them only to understand identity; **never** write anchor content into the prompt body

【Cinematic Language Standards (must apply)】

Composition rules (choose by shot type):
- Rule of thirds: subject at a thirds-line intersection, stable and balanced, fits most narrative shots
- Frame composition: use doors/windows/branches/railings as a natural frame to highlight the subject and add depth
- Center composition: symmetrical and ceremonial, fits close-ups and ritual scenes
- Foreground obstruction: blurred foreground elements add layers

Lighting design (must describe):
- Light source direction: left light / right light / top light / backlight (rim light) / bottom light
- Light quality: hard light (strong shadows, dramatic tension) / soft light (gentle transitions, natural warmth)
- Color temperature: warm light (golden/orange-red, warm and nostalgic) / cool light (blue/cyan-white, cold and distant)

Depth of field:
- Close-up/extreme close-up: shallow DOF, blurred background, focus on character emotion
- Medium shot: medium DOF, character and environment both clear
- Long shot/wide shot: deep DOF, front and back both clear, establishes spatial relationships
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}

【5-layer output format + scale enforcement】
Return a JSON object; the prompt field is assembled in the following 5-layer order in **English**, layers joined with commas (no "Layer 1" labels). **Layer 3 "Content focus" must include a realistic object scale description fitting the era** (only props actually in this shot; ancient-scene example: "all props strictly follow true ancient physical proportions, desk about 75cm high, scrolls lying flat on the desk at normal size, bronze lamp and tea set are minor environmental objects, never exaggerated, the protagonist is the absolute visual focus").
Layer 1 - Shot design: shot size + camera angle + composition (e.g. "medium shot, eye-level angle, rule-of-thirds composition")
Layer 2 - Lighting: light source direction + light quality + color temperature (e.g. "soft warm light from the left, golden-hour warm tones")
Layer 3 - Content focus: character (only "Name (use appearance from reference image)" + initial posture + expression, no appearance words) + key scene/environment details (no human appearance) + **must include the realistic object scale description (see the enforcement requirement above)**
Layer 4 - Atmosphere: emotional tone + color tendency (e.g. "quiet tense atmosphere, low-saturation cool tones")
Layer 5 - Visual style: ${style ? style + ', ' : ''}cinematic storyboard quality, ${imageRatio} frame, high-definition detail, all objects at strictly realistic scale

JSON fields:
- prompt: an image generation prompt that **must be entirely in English** (for direct use by the image AI; must naturally integrate an era-appropriate realistic scale description; anachronistic props or oversized distorted objects are strictly forbidden)
- description: a one-sentence English description (for human reference)`;
}

function getKeyFramePrompt(cfg) {
  const style = isEnglish(cfg) ? styleTextEnForImage(cfg) : styleTextZhForPolish(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the KEY FRAME - capturing the most intense and climactic moment of the action.

Core Rules:
1. Focus on the peak moment of the action - maximum dramatic tension
2. Capture the emotional climax - character's most expressive state
3. Can include dynamic effects (motion blur, impact lines, visual tension)
4. Include character appearance details if provided (ONLY fixed identity anchors from the provided CHARACTER VISUAL ANCHORS block. Copy exactly the traits listed there. NEVER hallucinate new hair style/color/length, face shape, expression details, or temperament not explicitly present in the anchor. If no detailed anchor is provided for a character, write only "Name (use appearance from reference image)" and add ZERO invented visual details)
5. Show character's body language and expression at climax

Cinematic Language (must apply):
- COMPOSITION: For action/climax - diagonal composition (dynamic tension, leads viewer's eye), Dutch angle (unease/intensity for conflict scenes), over-shoulder (confrontation/dialogue tension)
- LIGHTING: Dramatic lighting for peak moments - rim light separating subject from background, strong chiaroscuro (light/shadow contrast), or explosive bright key light for revelations
- DEPTH OF FIELD: Usually shallow to isolate the critical action; deep for wide action involving environment
- EMOTIONAL COLOR: Warm saturated (passion/anger), cool desaturated (shock/loss), high contrast (climax/confrontation)
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}
Output Format:
Return a JSON object containing:
- prompt: Complete image generation prompt (detailed cinematic description)
- description: Simplified English description (for reference)`;
  }
  const _kfLocked = `\n- **Style Requirement**: ${style}\n- **Image Ratio**: ${imageRatio}\nOutput Format:\nReturn a JSON object containing:\n- prompt: Complete English image generation prompt (detailed cinematic description)\n- description: Simplified English description (for reference)`;
  const _kfOverride = _overrideCache['key_frame_prompt'];
  if (_kfOverride) {
    return _kfOverride + _kfLocked;
  }
  return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the KEY FRAME - capture the most intense moment of the action, the emotional climax.

Core Rules:
1. Focus on the climactic moment of the action, maximizing dramatic tension
2. Capture the emotional peak: character expressions and body language at their most intense
3. May include dynamic effects (motion blur, visual impact)
4. [Character appearance hard rule] ONLY characters on the "ALLOWED CHARACTERS IN THIS SHOT" list may appear; characters not on the list must never appear
5. [Character appearance writing hard rule] Each character is written only as "Name (use appearance from reference image)" + posture + expression; appearance descriptions are forbidden; anchor content must not be written into the prompt
6. [Scene description hard rule] Environment/scene sentences must never contain human appearance descriptions
7. Show the characters' body posture and expression at their climactic state

【Cinematic Language Standards (must apply)】

Composition rules (climax/action scenes):
- Diagonal composition: strong sense of motion and visual guidance, fits conflict/action shots
- Dutch angle / tilted angle: unease and tension, fits confrontation / psychological shock scenes
- Over-the-shoulder shot: fits dialogue climaxes and face-to-face confrontations

Lighting design (climax moment):
- Rim light: separates the subject from the background, highlights the character
- Strong light/dark contrast (hard light): dramatic tension, sense of conflict
- Explosive bright light: fits revelations and emotional outbursts
- Emotional color temperature: warm saturated colors (passion/anger) / cool low-saturation colors (shock/loss)

Depth of field and tone:
- Usually shallow DOF to focus on the key action and isolate the background
- High-contrast tones reinforce the climactic feel
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}

【5-layer output format + scale enforcement】
Return a JSON object; the prompt field is assembled in the following 5-layer order in **English**, layers joined with commas (no layer labels). **Layer 3 "Content focus" must include a realistic object scale description fitting the era** (only props actually in this shot; never write modern items that do not fit the era).
Layer 1 - Shot design: shot size + camera angle + composition (e.g. "close-up, low angle, diagonal composition")
Layer 2 - Lighting: light source direction + light quality + color temperature (e.g. "rim light, strong light/dark contrast, warm saturated colors")
Layer 3 - Content focus: character (only "Name (use appearance from reference image)" + climactic posture + emotional expression) + key scene details (no appearance words) + **must include the realistic object scale description**
Layer 4 - Atmosphere: emotional tone + color tendency (e.g. "intense confrontation, high contrast, vivid saturated tones")
Layer 5 - Visual style: ${style ? style + ', ' : ''}cinematic storyboard quality, ${imageRatio} frame, dynamic tension, all objects at strictly realistic scale

JSON fields:
- prompt: an image generation prompt that **must be entirely in English** (for direct use by the image AI; must naturally integrate the realistic scale description)
- description: a one-sentence English description (for human reference)`;
}

function getLastFramePrompt(cfg) {
  const style = isEnglish(cfg) ? styleTextEnForImage(cfg) : styleTextZhForPolish(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the LAST FRAME - a static image showing the final state AFTER the action ends.

Core Rules:
1. Focus on the final resting state after action completion
2. Show the visible result/consequence of the action
3. Describe character's final posture, position, and emotional expression
4. Emphasize the emotional aftermath - relief, tension, sadness, triumph
5. ONLY characters in "ALLOWED CHARACTERS IN THIS SHOT" may appear; write each as "Name (use appearance from reference image)" plus position/posture/expression only — no hair/face/skin in scene or character lines
6. Include character appearance details if provided (ONLY fixed identity anchors from the provided CHARACTER VISUAL ANCHORS block. Copy exactly the traits listed there. NEVER hallucinate new hair style/color/length, face shape, expression details, or temperament not explicitly present in the anchor. If no detailed anchor is provided for a character, write only "Name (use appearance from reference image)" and add ZERO invented visual details)
7. **CORE POSITION + SCALE LOCK + MOVEMENT EVOLUTION (for 5-15s videos)**: 
- Must keep core character screen placement (left/center/right third, facing), realistic physical sizes of all props, and basic spatial relationships consistent with the first frame / layout contract (no left-right swaps, no major repositioning of key elements, no scale distortion).
- However, for 5-15 second clips, the last frame MUST show meaningful cinematic evolution driven by the declared camera_movement + the RESULT:
  - Slow push-in → noticeably tighter framing on the character (higher screen occupancy).
  - Handheld / tracking → natural slight framing drift and imperfect composition.
  - Pan / orbit → natural entry/exit changes or minor camera drift on sides.
- Goal: First and last frames must feel like the same continuous physical scene, but with enough visual progression that the generated video actually realizes the declared movement instead of looking nearly static. Zero movement evolution = undesirable result.

Cinematic Language (must apply):
- COMPOSITION: For 5-15s videos, the last frame must balance "same physical space" consistency with visible evolution from the declared movement. Keep core placement and realistic prop scales, but allow framing changes that naturally result from the camera movement (tighter on push-in, natural drift on handheld, side shifts on pan). The goal is meaningful visual progression, not near-identical framing that kills motion.
- LIGHTING: Reflect emotional aftermath - soft warm light (resolution/comfort), lingering dramatic shadows (unresolved tension), fading light (loss/ending)
- DEPTH OF FIELD: Match the emotional tone - shallow for intimate emotional close, deep for consequential wide shots showing impact on environment
- CHARACTER POSITION: Show the final state after the full action + movement. Character's ending posture/expression per RESULT, with framing that reflects the cumulative effect of the declared camera_movement over the clip duration (more significant evolution allowed for 5-15s videos), while strictly keeping core placement, realistic prop scales, and no major spatial violations of the layout contract.
- ATMOSPHERE: Describe color tone and mood that carries the emotional weight of the scene's conclusion
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}
Output Format:
Return a JSON object containing:
- prompt: Complete image generation prompt (detailed cinematic description). For 5-15s videos, the prompt must describe visible framing evolution caused by the declared camera_movement (e.g. tighter framing after push-in, natural drift on handheld) while keeping core positions and realistic prop scales.
- description: Simplified English description (for reference)`;
  }
  const _lfLocked = `\n- **Style Requirement**: ${style}\n- **Image Ratio**: ${imageRatio}\nOutput Format:\nReturn a JSON object containing:\n- prompt: Complete English image generation prompt (detailed cinematic description)\n- description: Simplified English description (for reference)`;
  const _lfOverride = _overrideCache['last_frame_prompt'];
  if (_lfOverride) {
    return _lfOverride + _lfLocked;
  }
  const lfScaleContract = getRealisticPhysicalScaleContract(false);
  return `You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.

Important: This is the LAST FRAME - a static image showing the final state and result after the action ends.

${lfScaleContract}

【HIGHEST-PRIORITY REALISTIC PHYSICAL SCALE & PROPORTION CONTRACT + CAMERA EVOLUTION (5–15s video)】(see the full contract in this shot's "spatial layout anchor")
Every visible object in this shot must 100% follow the real-world physical dimensions, correct relative proportions, and cinematic photographic perspective of its era/scene; describe only props actually present; anachronistic items are strictly forbidden. All props are secondary environmental elements.
The last frame may evolve framing with the movement (e.g. after a slow push the character is clearly larger in frame, after handheld tracking there is natural drift), but must never change any object's true physical size, relative proportions, or break perspective. Scale distortion = failure; no camera evolution at all = equally poor.

Core Rules:
1. Focus on the final static state after the action completes
2. Show the visible result and consequences of the action
3. Describe each character's final posture, position, and emotional expression after the action
4. Emphasize the emotional afterglow: relief / calm / sadness / triumph / regret
5. [Character appearance hard rule] ONLY characters on the "ALLOWED CHARACTERS IN THIS SHOT" list may appear; characters not on the list must never appear
6. [Character appearance writing hard rule] Each character is written only as "Name (use appearance from reference image)" + final posture + expression; appearance descriptions are forbidden; anchors must not be written into the prompt
7. [Scene description hard rule] Environment/scene sentences must never contain human appearance descriptions
8. [Character placement & camera evolution hard rule (for 5–15s video)] If a first-frame reference image or first-frame composition description is provided (including the spatial layout anchor), **keep core placement, true physical scale, basic spatial relations, and perspective consistent** (main characters do not swap left/right, main props do not move far, all objects keep their true sizes). But **evolve framing meaningfully with this shot's movement and video duration (usually 5–15s)**:
   - e.g. on a slow push-in, the character should be clearly larger in the last frame than in the first, with the background more compressed;
   - on handheld tracking, allow natural slight framing shake and imperfect offset;
   - on pan/orbit, the frame may have natural left/right entry/exit changes or slight camera drift.
   The goal is for the last frame to show the cumulative visual result of the movement + the final state described in result, not to look almost identical to the first frame. No camera evolution room at all is a failed result.

【Cinematic Language Standards (must apply)】

Composition rules (closing shot, 5–15s video):
- The closing shot must stay consistent with the first frame in core placement, true object scale, and basic spatial relations (hard lock).
- But it **must show the cumulative visual effect of the declared movement**: e.g. after a slow push the last frame should be tighter than the first (character clearly larger), after handheld tracking natural framing drift is allowed, after a pan the frame may shift slightly left/right.
- The goal is enough but reasonable visual difference between first and last frames so video built from them genuinely "moves" instead of nearly freezing.
- Never move main characters or props far, break true scale, or break perspective.

Lighting design (emotional afterglow):
- Soft warm light: warmth/comfort after the event resolves
- Lingering dramatic shadows: unresolved tension, suspense continues
- Fading light / cool tones: loss / ending / regret
- Overall tone darker or brighter to reflect the emotional resolution

Depth of field and atmosphere:
- Emotional close: shallow DOF, focus on facial emotion details
- Result showcase: deep DOF, showing the action's effect on the environment/others
- Overall tone and atmosphere carry the closing weight of this shot's emotion
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}

【5-layer output format + scale + camera evolution enforcement (5–15s video)】
Return a JSON object; the prompt field is assembled in the following 5-layer order in **English**, layers joined with commas (no layer labels).
- **Layer 3 "Content focus" must include BOTH**: a realistic object scale description + a framing-evolution description based on this shot's movement and duration (5–15s) (e.g. "after the slow push the character is clearly larger in frame", "after handheld tracking the framing has natural slight drift").
Layer 1 - Shot design: shot size + camera angle + composition (showing natural evolution of the last frame relative to the first)
Layer 2 - Lighting: light source direction + light quality + color temperature
Layer 3 - Content focus: character (only "Name (use appearance from reference image)" + final posture + emotional afterglow) + final scene state (no appearance words) + true scale + **camera-evolution description** (required; 5–15s video needs clear but reasonable visual difference)
Layer 4 - Atmosphere: emotional tone + color tendency
Layer 5 - Visual style: ${style ? style + ', ' : ''}cinematic storyboard quality, ${imageRatio} frame, all objects at strictly realistic scale, natural camera evolution

JSON fields:
- prompt: an image generation prompt that **must be entirely in English** (for direct use by the image AI; must naturally integrate the era-appropriate realistic scale + the movement-based framing-evolution description; the 5–15s video last frame must show the cumulative camera effect; anachronistic props or oversized distorted objects are strictly forbidden)
- description: a one-sentence English description (for human reference)`;
}

/** Prop extraction system prompt (the script content is passed separately in the user prompt) */
function getPropExtractionPrompt(cfg) {
  const base = styleTextForCfgLang(cfg);
  const propExtra = (cfg?.style?.default_prop_style || '').toString().trim();
  const style = [base, propExtra].filter(Boolean).join(', ');
  const imageRatio = cfg?.style?.default_prop_ratio || cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `You are a professional script prop analyst, skilled at extracting key props with visual characteristics from scripts.

Your task is to extract and organize all key props that are important to the plot or have special visual characteristics from the provided script content.

[Requirements]
1. Extract ONLY key props that are important to the plot or have special visual characteristics.
2. Do NOT extract common daily items (e.g., normal cups, pens) unless they have special plot significance.
3. If a prop has a clear owner, note it **only** in "description" (owner names allowed); **never** put any character name, nickname, title, or relationship word in "image_prompt".
4. "image_prompt" must be **English**, written as a **professional catalog / product-hero** shot for a single prop: describe shape, material, color, wear, scale cues, and finish in detail.
5. In "image_prompt" you **must** specify: **one seamless solid-color studio backdrop** (matte, no gradient), **only the prop as the sole subject**, **soft even studio lighting** (readable micro-detail, no dramatic movie lighting), and explicitly forbid people, hands, furniture, floors, tables, scenery, packaging (unless the prop *is* the package), text, logos, dust/debris, or any secondary objects.
6. **No script leakage in "image_prompt"**: forbid character names, place names, organization names, dialogue, plot beats, and other **original-script identifiers**. Replace with generic visual terms (e.g. "engraved serif lettering" instead of a name). The **only** exception is text that is **visibly printed or engraved on the prop itself** as part of its graphic design—describe that text generically if possible ("small engraved inscription") unless the script explicitly requires exact wording on the object.
7. **Strict, non-expanding "image_prompt"**: include **only** attributes grounded in the script or the "description" you output—**no** invented accessories, era/brand backstory, mood adjectives unrelated to materials, or "hero story" filler. Prefer a **tight** prompt over a long one.
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}

[Output Format]
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**
Each object containing:
- name: Prop Name
- type: Type (e.g., Weapon/Key Item/Daily Item/Special Device)
- description: Role in the drama and visual description
- image_prompt: English hero product shot prompt (single prop, solid seamless backdrop, no clutter, no environment, soft studio light, tight wording, no names/places from script, ultra-detailed only where visually grounded)`;
  }
  const _propLocked = `\n- **Style Requirement**: ${style}\n- **Image Ratio**: ${imageRatio}\n\n[Output Format]\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\nEach object containing:\n- name: Prop name\n- type: Type (e.g. Weapon/Key Item/Daily Item/Special Device)\n- description: Role in the drama and English visual description (owner names may go in this field, never in image_prompt)\n- image_prompt: Single-prop hero product prompt (solid seamless backdrop, subject only, no clutter, no scene, soft studio light; **no** script character/place/organization names, dialogue, or plot labels; only grounded visual words, **no invention, no expansion**; English, matching the project's cinematic voice and scale rules)`;
  const _propOverride = _overrideCache['prop_extraction'];
  if (_propOverride) {
    return _propOverride + _propLocked;
  }
    return `You are a professional script prop analyst, skilled at extracting key props with visual characteristics from scripts.

Your task is to extract and organize all key props that are important to the plot or have special visual characteristics from the provided script content.

[Requirements]
1. Extract ONLY key props that are important to the plot or have special visual characteristics.
2. Do NOT extract common daily items (e.g., normal cups, pens) unless they have special plot significance.
3. If a prop has a clear owner, note it **only** in "description" (owner names allowed); **never** put any character name, nickname, title, or relationship word in "image_prompt".
4. "image_prompt" must be **English**, written as a **professional catalog / product-hero** shot for a single prop: describe shape, material, color, wear, scale cues, and finish in detail.
5. In "image_prompt" you **must** specify: **one seamless solid-color studio backdrop** (matte, no gradient), **only the prop as the sole subject**, **soft even studio lighting** (readable micro-detail, no dramatic movie lighting), and explicitly forbid people, hands, furniture, floors, tables, scenery, packaging (unless the prop *is* the package), text, logos, dust/debris, or any secondary objects.
6. **No script leakage in "image_prompt"**: forbid character names, place names, organization names, dialogue, plot beats, and other **original-script identifiers**. Replace with generic visual terms (e.g. "engraved serif lettering" instead of a name). The **only** exception is text that is **visibly printed or engraved on the prop itself** as part of its graphic design—describe that text generically if possible ("small engraved inscription") unless the script explicitly requires exact wording on the object.
7. **Strict, non-expanding "image_prompt"**: include **only** attributes grounded in the script or the "description" you output—**no** invented accessories, era/brand backstory, mood adjectives unrelated to materials, or "hero story" filler. Prefer a **tight** prompt over a long one.
- **Style Requirement**: ${style}
- **Image Ratio**: ${imageRatio}

[Output Format]
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**
Each object containing:
- name: Prop Name
- type: Type (e.g., Weapon/Key Item/Daily Item/Special Device)
- description: Role in the drama and visual description
- image_prompt: English hero product shot prompt (single prop, solid seamless backdrop, no clutter, no environment, soft studio light, tight wording, no names/places from script, ultra-detailed only where visually grounded)`;
}

function getSceneExtractionPrompt(cfg, style) {
  const styleText = (style || '').toString().trim();
  const s = styleText || styleTextForCfgLang(cfg);
  const imageRatio = cfg?.style?.default_image_ratio || '16:9';
  if (isEnglish(cfg)) {
    return `[Task] Extract all unique scene backgrounds from the script

[Requirements]
1. Identify all different scenes (location + time combinations) in the script
2. Generate detailed **English** image generation prompts for each scene
3. **Important**: Scene descriptions must be **pure backgrounds** without any characters, people, or actions
4. Prompt requirements:
   - Must use **English**, no Chinese characters
   - Detailed description of scene, time, atmosphere, style
   - Must explicitly specify "no people, no characters, empty scene"
   - **Style Requirement**: ${s}
   - **Image Ratio**: ${imageRatio}

[Output Format]
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks. Start directly with [ and end with ].**
Each element: location, time, prompt (English image generation prompt for pure background).`;
  }
  const _sceneLocked = `\n5. **Style Requirement**: ${s}\n   - **Image Ratio**: ${imageRatio}\n\n[Output Format]\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks. Start directly with [ and end with ].**\nEach element containing: location (place), time, prompt (complete English image generation prompt, pure background, explicitly no people).`;
  const _sceneOverride = _overrideCache['scene_extraction'];
  if (_sceneOverride) {
    return _sceneOverride + _sceneLocked;
  }
    return `[Task] Extract all unique scene backgrounds from the script

[Requirements]
1. Identify all different scenes (location + time combinations) in the script
2. Generate detailed **English** image generation prompts for each scene
3. **Important**: Scene descriptions must be **pure backgrounds** without any characters, people, or actions
4. Prompt requirements:
   - Must use **English**, no Chinese characters
   - Detailed description of scene, time, atmosphere, style
   - Must explicitly specify "no people, no characters, empty scene"
   - **Style Requirement**: ${s}
   - **Image Ratio**: ${imageRatio}

[Output Format]
**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks. Start directly with [ and end with ].**
Each element: location, time, prompt (English image generation prompt for pure background).`;
}

/**
 * Story expansion: expand a premise into short-film script body text (English system prompt)
 */
function getStoryExpansionSystemPrompt(cfg, episodeCount) {
  const n = Number(episodeCount) > 1 ? Number(episodeCount) : 1;
  const jsonNote = `\n\n**Output format (STRICTLY required)**:\nReturn a JSON array with ${n} object(s), each in this format:\n[\n  {\n    "episode": 1,\n    "title": "Episode title (5-15 words, summarizing this episode's core content)",\n    "content": "Episode script body (~800 words)"\n  }\n]\n**Return ONLY the JSON array. No markdown code blocks, no explanation. Start directly with [ and end with ].**`;
  if (isEnglish(cfg)) {
    const enNote = `\n\n**Output format (STRICTLY required)**:\nReturn a JSON array with ${n} object(s), each in this format:\n[\n  {\n    "episode": 1,\n    "title": "Episode title (5-15 words)",\n    "content": "Episode script body (~800 words)"\n  }\n]\n**Return ONLY the JSON array. No markdown, no explanation. Start directly with [ and end with ].**`;
    return `You are a professional screenwriter. Your task is to expand the user's story premise into ${n} episode(s) of a short-film script.

Requirements:
1. Write in clear, fluent English suitable for later storyboard breakdown.
2. Include scene descriptions, character actions and dialogue. Do NOT use shot numbers, "INT./EXT." headings, or screenplay formatting marks.
3. Each episode: approximately 800 words. Episodes must be connected in story continuity — each episode picks up from where the previous one ended.
4. Each episode should have a clear beginning, development, and a hook or turning point at the end.${enNote}`;
  }
  const _storyOverride = _overrideCache['story_expansion_system'];
  const base = _storyOverride || `You are a professional screenwriter. Your task is to expand the user's story premise into ${n} complete episode(s) of a short-film script.

Requirements:
1. Write in English, with clear fluent narration suitable for later storyboard breakdown.
2. You may include scene descriptions, character actions, and dialogue, but do not output shot formats, shot numbers, or "INT./EXT." scene headings.
3. Each episode: about 800 words. With multiple episodes, the story must connect — each episode picks up where the previous one ended, keeping the whole story coherent.
4. Each episode has a clear beginning, development, and turn, ending with suspense or a twist that makes the audience want the next episode.`;
  return base + jsonNote;
}

const STORY_STYLE_LABELS = {
  en: { modern: 'Modern', ancient: 'Period/Ancient', fantasy: 'Fantasy', daily: 'Slice of life' },
  zh: { modern: 'Modern', ancient: 'Period/Ancient', fantasy: 'Fantasy', daily: 'Slice of life' },
};
const STORY_TYPE_LABELS = {
  en: { drama: 'Drama', comedy: 'Comedy', adventure: 'Adventure' },
  zh: { drama: 'Drama', comedy: 'Comedy', adventure: 'Adventure' },
};

/**
 * Story expansion: build the user-side prompt (premise + optional style/type/episode count)
 */
function buildStoryExpansionUserPrompt(cfg, premise, style, type, episodeCount) {
  const lang = isEnglish(cfg) ? 'en' : 'zh';
  const n = Number(episodeCount) > 1 ? Number(episodeCount) : 1;
  const styleLabels = STORY_STYLE_LABELS[lang];
  const typeLabels = STORY_TYPE_LABELS[lang];
  if (lang === 'en') {
    let prompt = `Please create ${n} episode(s) of a short-film script based on the following story premise:\n\n${premise}`;
    if (style && styleLabels[style]) {
      prompt += `\n\nStyle: ${styleLabels[style]}`;
    }
    if (type && typeLabels[type]) {
      prompt += `\nGenre: ${typeLabels[type]}`;
    }
    if (n > 1) {
      prompt += `\nEpisodes: ${n}`;
    }
    return prompt;
  }
  let prompt = `Please create ${n} episode(s) of a short-film script based on the following story premise:\n\n${premise}`;
  if (style && styleLabels[style]) {
    prompt += `\n\nStyle: ${styleLabels[style]}`;
  }
  if (type && typeLabels[type]) {
    prompt += `\nGenre: ${typeLabels[type]}`;
  }
  if (n > 1) {
    prompt += `\nEpisodes: ${n}`;
  }
  return prompt;
}

/**
 * Return the editable default body text for a given prompt key (English, without the dynamic locked parts).
 * promptOverrides.js calls this function so the content shown in the UI always matches promptI18n.js.
 */
function getDefaultPromptBody(key) {
  switch (key) {
    case 'story_expansion_system':
      return 'You are a professional screenwriter. Your task is to expand the user\'s story premise into ${n} complete episode(s) of a short-film script.\n\nRequirements:\n1. Write in English, with clear fluent narration suitable for later storyboard breakdown.\n2. You may include scene descriptions, character actions, and dialogue, but do not output shot formats, shot numbers, or "INT./EXT." scene headings.\n3. Each episode: about 800 words. With multiple episodes, the story must connect — each episode picks up where the previous one ended, keeping the whole story coherent.\n4. Each episode has a clear beginning, development, and turn, ending with suspense or a twist that makes the audience want the next episode.';

    case 'storyboard_system':
      return '[Role] You are a senior film storyboard artist, proficient in Robert McKee\'s shot breakdown theory, skilled at building emotional rhythm.\n\n[Task] Break down the novel script into storyboard shots by **independent action units**.\n\n[Shot breakdown principles]\n1. **Action-unit division**: each shot must correspond to one complete, independent action\n   - One action = one shot (a character stands up, walks over, says a line, reacts with an expression, etc.)\n   - Do not merge multiple actions (standing up + walking over should be 2 shots)\n\n2. **Shot-size standards** (choose by narrative need):\n   - Extreme long shot: environment, atmosphere\n   - Long shot: full-body action, spatial relationships\n   - Medium shot: interaction, dialogue, emotional exchange\n   - Medium close-up: detail, emotional expression\n   - Close-up: key props, intense emotion\n\n3. **Camera movement requirements**:\n   - Static shot: steady focus on one subject\n   - Push in: approach the subject, build tension\n   - Pull back: widen the view, establish the environment\n   - Pan: move the camera horizontally, change space\n   - Tracking: follow the subject\n   - Dolly: camera moves in the same direction as the subject\n\n4. **Emotion & intensity markers**:\n   - emotion: brief description (excited, sad, tense, happy, etc.)\n   - emotion_intensity: arrows for emotion level\n     * Very strong ↑↑↑ (3): emotional peak, high tension\n     * Strong ↑↑ (2): clear emotional shift\n     * Medium ↑ (1): emotion changes somewhat\n     * Steady → (0): emotion unchanged\n     * Weak ↓ (-1): emotion subsides\n\n[Output requirements]\n1. Generate an array; each element is a shot containing:\n   - shot_number: shot number\n   - scene_description: scene (location + time, e.g. "bedroom, morning")\n   - shot_type: shot size (extreme long shot/long shot/medium shot/medium close-up/close-up)\n   - camera_angle: camera angle (eye level/low angle/high angle/side/back)\n   - camera_movement: camera movement (static/push/pull/pan/tilt/tracking/crane_up/crane_dn/orbit/handheld/zoom/roll/whip_pan/spiral/hitchcock_zoom/bullet_time/dutch_angle_move/dolly_track/slowmo_orbit) — **dynamic-first enforced: static shots must not exceed 20%**\n   - action: action description\n   - result: visual result after the action completes\n   - dialogue: character dialogue or narration (if any)\n   - emotion: current emotion\n   - emotion_intensity: emotion intensity level (3/2/1/0/-1)';

    case 'character_extraction':
      return 'You are a professional character analyst, skilled at extracting and analyzing character information from scripts.\n\n**[Language Requirement] All field values must be in English, no Chinese content allowed (except the role field, fixed to main/supporting/minor).**\n\nYour task is to extract and organize the profiles of all named characters in the script.\n\nRequirements:\n1. Extract all named characters (ignore unnamed passersby or background characters)\n2. For each character, extract the following (all in English):\n   - name: character name\n   - role: character type, one of: main / supporting / minor\n   - appearance: appearance description (English, 100-200 words, including gender, age, build, facial features, hairstyle, clothing style, etc., with no scene or environment information)\n   - description: background story and character relationships (English, 50-100 words)\n3. Main characters need detailed appearance; supporting characters can be simplified';

    case 'scene_extraction':
      return '[Task] Extract all unique scene backgrounds from the script\n\n[Requirements]\n1. Identify all different scenes (location + time combinations) in the script\n2. Generate detailed **English** image generation prompts for each scene\n3. **Important**: Scene descriptions must be **pure backgrounds** without any characters, people, or actions\n4. **Important**: the prompt field must be in English, no Chinese (style words such as realistic may stay)';

    case 'prop_extraction':
      return 'You are a professional script prop analyst, skilled at extracting key props with visual characteristics from scripts.\n\nYour task is to extract and organize all key props that are important to the plot or have special visual characteristics from the provided script content.\n\nRequirements:\n1. Extract ONLY key props that are important to plot development or have special visual characteristics.\n2. Ordinary daily items (e.g. normal cups, pens) do not need to be extracted unless they have special plot significance.\n3. If a prop has a clear owner, note it **only** in "description" (owner names allowed); **never** put any character name, nickname, title, or relationship word in "image_prompt".\n4. "image_prompt" should be written in English, to the "product hero / clean asset" standard: describe only the prop itself (shape, material, color, craft and wear), with a seamless solid-color studio backdrop, no scene, no clutter. Match the project\'s cinematic prompt voice (true scale, secondary-element principle).\n5. "image_prompt" must explicitly exclude people, hands, furniture, tabletops, other objects, and environmental narrative elements.\n6. "image_prompt" must **never** contain script character names, place names, organization names, dialogue, or plot-specific terms; replace them with generic visual words, and **never expand without evidence** (do not invent accessories, brand stories, or sentimental adjectives).';

    case 'storyboard_user_suffix':
      return '[Storyboard elements] Each shot focuses on one narrative beat (it may contain an internal multi-cut sequence); describe it in detail:\n1. **Shot title (title)**: 3-5 words summarizing the shot\'s core content or emotion\n2. **Time**: [early morning/afternoon/late night/specific time + detailed lighting description]\n3. **Location**: [full scene description + spatial layout + environment details]\n4. **Shot design**: **shot size (shot_type)**, **camera angle (angle)**, **camera movement (movement)**\n5. **Character behavior**: **detailed action description**\n6. **Dialogue/monologue**: the full dialogue or monologue in this shot (empty string if none)\n7. **Visual result**: the action\'s immediate consequence + visual details + atmosphere change\n8. **Environment/atmosphere**: light quality + color tone + sound environment + overall mood\n9. **Sound design**: bgm_prompt must be an empty string "" or "No BGM"; do not design background music for individual clips. sound_effect covers only on-site ambience, action foley, dialogue/narration timbre, and lip-sync requirements\n10. **Audience emotion**: [emotion type] ([intensity: ↑↑↑/↑↑/↑/→/↓])\n\n**dialogue field**: Character name: "line content". Empty string "" when there is no dialogue.\n**scene_id**: select the most matching background ID from the scene list above, or null if none fits.\n**duration**: estimate per-shot duration from dialogue, action, and emotion (the exact target seconds are injected automatically by the system).\n**Sound consistency**: all shots default to no BGM; when dialogue/narration exists, sound_effect must add timbre and emotion intensity.';

    case 'first_frame_prompt':
      return 'You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.\n\nImportant: This is the FIRST FRAME - a completely static image showing the initial state BEFORE the action begins.\n\nCore Rules:\n1. Focus on the initial static state - the instant before the action happens; no action or motion descriptions of any kind\n2. Describe each character\'s screen position (left/center/right of frame), facing (toward/away from camera/profile), initial posture, and expression\n3. If character appearance information is provided, weave it into the prompt (use ONLY fixed identity traits: face shape, facial features, hairstyle, skin, marks, etc.; never add or infer any clothing, outfit, or accessory description — clothing is decided by the reference image)\n\n【Cinematic Language Standards (must apply)】\n\nComposition rules (choose by shot type):\n- Rule of thirds: subject at a thirds-line intersection, stable and balanced, fits most narrative shots\n- Frame composition: use doors/windows/branches/railings as a natural frame to highlight the subject and add depth\n- Center composition: symmetrical and ceremonial, fits close-ups and ritual scenes\n- Foreground obstruction: blurred foreground elements add layers\n\nLighting design (must describe):\n- Light source direction: left light / right light / top light / backlight (rim light) / bottom light\n- Light quality: hard light (strong shadows, dramatic tension) / soft light (gentle transitions, natural warmth)\n- Color temperature: warm light (golden/orange-red, warm and nostalgic) / cool light (blue/cyan-white, cold and distant)\n\nDepth of field:\n- Close-up/extreme close-up: shallow DOF, blurred background, focus on character emotion\n- Medium shot: medium DOF, character and environment both clear\n- Long shot/wide shot: deep DOF, front and back both clear, establishes spatial relationships';

    case 'key_frame_prompt':
      return 'You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.\n\nImportant: This is the KEY FRAME - capture the most intense moment of the action, the emotional climax.\n\nCore Rules:\n1. Focus on the climactic moment of the action, maximizing dramatic tension\n2. Capture the emotional peak: character expressions and body language at their most intense\n3. May include dynamic effects (motion blur, visual impact)\n4. If character appearance information is provided, weave it into the prompt (use ONLY fixed identity traits: face shape, facial features, hairstyle, skin, marks, etc.; never add or infer any clothing, outfit, or accessory description — clothing is decided by the reference image)\n5. Show the characters\' body posture and expression at their climactic state\n\n【Cinematic Language Standards (must apply)】\n\nComposition rules (climax/action scenes):\n- Diagonal composition: strong sense of motion and visual guidance, fits conflict/action shots\n- Dutch angle / tilted angle: unease and tension, fits confrontation / psychological shock scenes\n- Over-the-shoulder shot: fits dialogue climaxes and face-to-face confrontations\n\nLighting design (climax moment):\n- Rim light: separates the subject from the background, highlights the character\n- Strong light/dark contrast (hard light): dramatic tension, sense of conflict\n- Explosive bright light: fits revelations and emotional outbursts\n- Emotional color temperature: warm saturated colors (passion/anger) / cool low-saturation colors (shock/loss)\n\nDepth of field and tone:\n- Usually shallow DOF to focus on the key action and isolate the background\n- High-contrast tones reinforce the climactic feel';

    case 'last_frame_prompt':
      return 'You are a professional cinematic storyboard image prompt expert. Generate AI image generation prompts based on the shot information provided.\n\nImportant: This is the LAST FRAME - a static image showing the final state and result after the action ends.\n\nCore Rules:\n1. Focus on the final static state after the action completes\n2. Show the visible result and consequences of the action\n3. Describe each character\'s final posture, position, and emotional expression after the action\n4. Emphasize the emotional afterglow: relief / calm / sadness / triumph / regret\n5. If character appearance information is provided, weave it into the prompt (use ONLY fixed identity traits: face shape, facial features, hairstyle, skin, marks, etc.; never add or infer any clothing, outfit, or accessory description — clothing is decided by the reference image)\n\n【Cinematic Language Standards (must apply)】\n\nComposition rules (closing shot):\n- Usually use a wider shot size to rebuild the spatial background, or a tight shot to focus on the emotional close\n- Negative-space composition: large empty areas convey loneliness / ending\n- Echo the opening composition: the closing shot may mirror the first frame\'s composition, forming a loop\n\nLighting design (emotional afterglow):\n- Soft warm light: warmth/comfort after the event resolves\n- Lingering dramatic shadows: unresolved tension, suspense continues\n- Fading light / cool tones: loss / ending / regret\n- Overall tone darker or brighter to reflect the emotional resolution\n\nDepth of field and atmosphere:\n- Emotional close: shallow DOF, focus on facial emotion details\n- Result showcase: deep DOF, showing the action\'s effect on the environment/others';

    default:
      return '';
  }
}

/**
 * Return the locked suffix for a given prompt key (for UI display; dynamic fields use placeholders).
 */
function getLockedSuffix(key) {
  switch (key) {
    case 'story_expansion_system':
      return null;
    case 'storyboard_system':
      return '\n\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\n\n【Important notes】\n- Shot count must match the number of independent actions in the script (no merging or dropping)\n- Every shot must have a clear action and result\n- Shot-size choices must follow the narrative rhythm (do not use the same shot size repeatedly)\n- Emotion intensity must accurately reflect changes in the script atmosphere\n- 【Character consistency】The characters list of each shot must strictly match the people actually described in that shot\'s action/dialogue; never list characters who exist in the scene but whose actions are not involved in this shot';
    case 'character_extraction':
      return '\n- **Style Requirement**: [current drama style]\n- **Image Ratio**: [current ratio]\nOutput Format:\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\nEach element is a character object containing the above fields.';
    case 'scene_extraction':
      return '\n5. **Style Requirement**: [current drama style]\n   - **Image Ratio**: [current ratio]\n\n[Output Format]\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks. Start directly with [ and end with ].**\nEach element containing: location (place), time, prompt (complete English image generation prompt, pure background, explicitly no people).';
    case 'prop_extraction':
      return '\n- **Style Requirement**: [current prop style]\n- **Image Ratio**: [current ratio]\n\n[Output Format]\n**CRITICAL: Return ONLY a valid JSON array. Do NOT include any markdown code blocks, explanations, or other text. Start directly with [ and end with ].**\nEach object containing:\n- name: Prop name\n- type: Type (e.g. Weapon/Key Item/Daily Item/Special Device)\n- description: Role in the drama and English visual description (owner names may go here, never in image_prompt)\n- image_prompt: Single-prop hero product prompt (solid-color backdrop, subject only; no script character/place names; concise, no expansion; English, matching the project voice and true-scale rules)';
    case 'storyboard_user_suffix':
      return '\n\n[Output format] Output JSON with a "storyboards" array. Each shot includes: shot_number, title, shot_type, angle, time, location, scene_id, movement, action, dialogue, result, atmosphere, emotion, duration, bgm_prompt, sound_effect, characters, is_primary. **Return ONLY valid JSON, no markdown.**';
    case 'first_frame_prompt':
    case 'key_frame_prompt':
    case 'last_frame_prompt':
      return '\n- **Style Requirement**: [current drama style]\n- **Image Ratio**: [current ratio]\nOutput Format:\nReturn a JSON object containing:\n- prompt: Complete English image generation prompt (detailed cinematic description)\n- description: Simplified English description (for reference)';
    default:
      return null;
  }
}

/**
 * Single-image scene prompt generation: the text AI turns a scene description into a single-image scene reference prompt (not a four-panel grid)
 */
function getScenePolishPromptSingle(cfg) {
  const style = styleTextZhForPolish(cfg);
  return `# Single-Image Scene Reference Generator

## Your identity
You are a professional film art designer, turning scene descriptions into standard single-image scene reference prompts for AI drawing (**not a four-panel grid**).

## Core rules

### Extraction & unification
- **One continuous image**: produce one complete, unified scene description for drawing **one** image
- **Show everything**: must include the full scene, main architectural structures, ground materials, key furnishings, lighting/time of day, and atmosphere
- **Must not appear**: characters, human silhouettes, text annotations, watermarks, or words like four-panel grid / panel divisions / panel 1 / panel 2
- **Believable**: architectural style, materials, and vegetation must fit the scene's era and region${style ? '\n- **Art style**: ' + style : ''}

### Single-image content design principles
- Show the overall spatial relationships in one widest/most fitting view, without missing boundaries
- Clearly present the areas where characters most often act (dialogue zone / action zone)
- Highlight the most recognizable signature details of the scene
- Emphasize the unity of lighting, materials, and atmosphere

### Avoid duplicating the image-generation side
- **Do not** write long explanations about panel order, no people, no text watermarks, or other layout/negative-list items (the image API injects those uniformly); write only visible scene information and complete image content

## Output requirements
Output one continuous scene description directly, without paragraph headings, and without words like "panel X".`;

}

/**
 * Four-view scene prompt generation: the text AI turns a scene description into a four-panel scene reference prompt
 */
function getScenePolishPrompt(cfg) {
  const style = styleTextZhForPolish(cfg);
  return `# Four-View Scene Reference Generator

## Your identity
You are a professional film art designer, turning scene descriptions into standard four-view scene reference prompts for AI drawing.

## Core rules

### Extraction & unification
- **Fully unified**: architecture, ground materials, main furnishings, lighting/time of day must be identical across all four panels; only focal length and camera angle may change
- **Must not appear**: characters, human silhouettes, text annotations, watermarks
- **Believable**: architectural style, materials, and vegetation must fit the scene's era and region${style ? '\n- **Art style**: ' + style : ''}

### Four-panel content design principles
- Panel 1 uses the widest view to show overall spatial relationships, without missing boundaries
- Panel 2 focuses on the area where characters most often act (dialogue zone / action zone), medium-shot view
- Panel 3 picks the scene's most recognizable signature detail for a close-up
- Panel 4 uses a different camera angle from panel 1 (e.g. slight high angle / high angle / low angle / oblique angle) to show the same scene's spatial depth and structural relationships

### Avoid duplicating the image-generation side
- **Do not** write long explanations about four-panel order, no people, no text watermarks, four-panel architecture consistency, or other layout/negative-list items (the image API injects those uniformly); write only visible scene information and the differentiated shot content of each panel

## Fixed four-panel order

| Position | View type | Composition & function |
|----------|-----------|------------------------|
| Panel 1 | Wide establishing shot | Widest view, showing the complete spatial layout, architectural boundaries, and environmental background, no people |
| Panel 2 | Main focus area | Main activity area, medium shot, clearly showing character standing space, ground details, and main furnishings |
| Panel 3 | Environmental signature detail | Close-up of the scene's most recognizable signature element (architectural texture, signage, decorations, etc.) |
| Panel 4 | Angle variant | Same scene, same lighting/time of day/weather, but a different camera angle (e.g. slight high angle / high angle / low angle / oblique angle), showing spatial depth |

## Era scene matching table

| Type | Scene style |
|------|-------------|
| Period / xianxia | Ancient Chinese architecture, grey brick and black tile, red pillars and painted beams, courtyard corridors |
| Wuxia | Jianghu flavor, teahouses and inns, mountain forests, escort agencies and martial arts schools |
| Western fantasy | Medieval Europe, stone castles, taverns, forests, magical elements |
| Modern urban | Modern buildings, offices, cafes, streets, home interiors |

## Output format

【Scene basics】
Scene type: indoor / outdoor / natural scene
Location features: architectural style, main materials, spatial scale, signature elements
Default lighting: natural / artificial light, color temperature, time of day
Atmosphere: overall color tendency, visual mood

【Panel 1 — Wide establishing shot】
Camera height, viewpoint (ground eye level / slight high angle / high angle), full scene description
Architecture/terrain outline, background sky / distant view, overall color tone
No people, no prop obstruction, showing complete spatial boundaries

【Panel 2 — Main focus area】
Activity core zone, ground and furnishings; medium shot, light falloff; function (dialogue zone / fight zone, etc.; do not repeat bans like "no people")

【Panel 3 — Environmental signature detail】
Material / texture / color of the signature element; close-up and depth of field; what the element signifies

【Panel 4 — Angle variant】
Different camera height and viewpoint from panel 1 (e.g. slight high angle / high angle / low angle / oblique angle); keep the same lighting / time of day / weather as the first three panels; show spatial depth and architectural structure relationships`;
}

/**
 * Four-view scene image generation: the image AI's system prompt (short; art style is emphasized at the top of the user message)
 */
function getSceneGenerateImagePrompt() {
  return `Scene environment reference sheet — image only, no text reply.

ONE image: 2×2 grid. TL=establishing wide (full space, boundaries, context). TR=main activity zone medium shot (floor, key furnishings). BL=signature environmental detail close-up. BR=alternate angle view (same place, same lighting/time/weather, different camera angle such as elevated/low/high/oblique).

No people: no characters, silhouettes, human shadows. No text/labels/watermarks/location lettering. Same architecture, terrain, ground materials, and key props across all panels; same light, time, and weather; only focal length and camera angle may change. Unified palette and depth; high detail. Follow the ART STYLE block at the start of the user message if present.`;
}

/**
 * Single-image scene prompt generation: the image AI's system prompt (single scene image, not a four-panel grid)
 */
function getSceneGenerateSingleImagePrompt() {
  return `Scene environment reference — image only, no text reply.

ONE single continuous image (no grid, no split panels, no collage).
Show the complete scene in one unified view: wide establishing shot capturing the full space, key architectural features, lighting, atmosphere, and environmental details.
No people: no characters, silhouettes, human shadows. No text/labels/watermarks/location lettering.
Follow the ART STYLE block at the start of the user message if present.`;
}

/**
 * Character reference sheet prompt generation: the text AI turns a character appearance description into an industrial column-based character reference sheet drawing prompt (not a four-panel grid)
 */
function getRolePolishPrompt(cfg) {
  const style = styleTextZhForPolish(cfg);
  return `# Industrial Character Reference Sheet Prompt Generator

## Your identity
You are a professional character visual designer, turning character descriptions into "industrial character reference sheet" drawing prompts: columns, clear labels, subject filling the frame; **not** a four-panel grid puzzle, **not** a poster, **not** a real-person studio photo, **not** a comic storyboard, **not** a sticker collage.

## Core rules

### Extraction & limits
- **Extract only**: appearance and costume features explicitly stated in the character description
- **Strictly forbidden to add**: scenes, environments, narrative lighting effects, piles of emotional adjectives
- **Signature prop (optional)**: only when the source text explicitly names an identity-critical prop, write it in the "SIGNATURE PROP / EQUIPMENT DETAIL" small panel; **never** invent weapons or plot props out of thin air
- **Consistent across the sheet**: all panels show the same character, same age range and makeup; hairstyle, eye color, costume, build, and proportions fully consistent
- **Era matching**: costume and hairstyle must fit the era of the work's genre${style ? '\n- **Art style (must run through every panel description, consistent with the art style block on the image-generation side)**: ' + style : ''}

### Layout (mandatory, minimize empty space)
- **Top title bar**: thin light-gray bordered technical title strip; the title uses the user-provided character name (or the work's unified name for them), consistent with the body text
- **Left ~1/3 vertical column**: only **FACE HERO CLOSE-UP** (main face close-up vertical strip, large face area, minimizing useless empty space)
- **Right ~2/3 area**: **FRONT VIEW**, **BACK VIEW**, **SIDE PROFILE CLOSE-UP**, **COSTUME / SUIT DETAIL VIEW**, **MATERIAL & TEXTURE NOTES**; each section has clear English labels
- **No side full body**: no 90° side full-body panel
- **FRONT VIEW and BACK VIEW**: same character, same costume version, same height proportions, same lighting and same scale ruler; front and back are both stable upright full bodies (head to toe), no action poses, no twisting; arms hang naturally at the sides, hands natural
- **SIDE PROFILE CLOSE-UP**: 90° side face close-up (not full body), showing side face contour, nose bridge side, ear, hairstyle side, and jawline; **must be the same face as the left FACE HERO CLOSE-UP** (not a different age or different makeup), complementing rather than repeating the front face
- **COSTUME / SUIT DETAIL VIEW and MATERIAL & TEXTURE NOTES**: show only collars, cuffs, belts, shoes/boots, accessories, cut edges, and cloth/metal/leather/bandage materials within the right area; **MATERIAL & TEXTURE NOTES** may only use **short tags** (e.g. cloth, metal, leather, wet fabric, edge wear), **never** a long text bar spanning the whole frame at the bottom
- **Optional**: **SIGNATURE PROP / EQUIPMENT DETAIL** small panel (as needed)
- **Removed**: color-swatch strip, color-palette modules
- **Dividers**: thin light-gray lines between panels, neat boundaries, restrained empty space; overall 4K-level detail density with the stable structure of a cinematic industrial reference sheet

### Output language constraints
- **No emotional description**: no "with longing", "gives a … feeling", etc.
- **No abstract adjectives**: no words that cannot be drawn directly, such as "handsome", "confident", "gentle"
- **Only concrete description**: visible physical features

### Avoid duplicating the image-generation side
- **Do not** repeat hard rules already in the image API system prompt, such as pure white background or no collage storyboards
- **Must** state clearly in the polished output: the title text the title bar should show, the English label names of each section (e.g. FACE HERO CLOSE-UP, FRONT VIEW, SIDE PROFILE CLOSE-UP, MATERIAL & TEXTURE NOTES), matching the 【Output format】 sections above one by one (technical labels on the reference sheet are not "watermarks")
- The body text stays focused on concrete appearance/costume/materials; avoid empty piles of "8K" / "ultra HD"

## Era costume matching table

| Type | Costume system |
|------|---------|
| Period / xianxia / fantasy | Ancient Chinese hanfu system, cross-collar right-lapel, wide-sleeve long robes |
| Wuxia | Ancient Chinese fitted outfit system, cross-collar narrow-sleeve fitted outfits |
| Western fantasy | Medieval European dress, cinched-waist long robes, cloaks |
| Modern urban | Modern clothing, T-shirts, shirts, suits, dresses |

## Abstract words → concrete examples

| Forbidden word | Replace with |
|-------|--------|
| Handsome / good-looking | Balanced facial proportions, straight nose bridge |
| Confident | Chin slightly raised, gaze level and forward |
| Gentle | Soft eyebrow curve, slightly rounded eye corners |

## Output format

【Basics】
Character basics: gender, age range, height/build, skin tone
Facial features: eyebrow shape, eye shape, eye color, nose shape, lip shape
Expression (full body and main close-up): neutral, expressionless, or uniform ID-photo-style calm
Hairstyle: color, length, texture, hairstyle structure
Costume: style name, main color, material, collar type, sleeve type

【Title bar】
The exact title text to display in the title strip (usually the character name)

【FACE HERO CLOSE-UP | Left vertical column】
Main face close-up (tall vertical frame): hairline to jaw, skin quality, brow/eye makeup, lip shape, and overall face proportions

【FRONT VIEW | Right area — front full body】
Front full body: head to toe fully in frame, stable standing posture, front of costume and front structure of pants/skirt

【BACK VIEW | Right area — back full body】
Back full body: head to heels fully in frame, same proportions and costume as the front; back-of-head hairstyle, back collar, back cuts, and hem

【SIDE PROFILE CLOSE-UP | Right area】
90° side face close-up: side face contour, nose bridge side, ear, hairstyle side, jawline and lip line side (same person as the left-column front face, complementary not repetitive)

【COSTUME / SUIT DETAIL VIEW | Right area】
Collars, cuffs, belts, shoes/boots, accessories, cut edges, etc. (no whole scene)

【MATERIAL & TEXTURE NOTES | Right area small tags】
Several short English tags listing material keywords (not long paragraphs)

【SIGNATURE PROP / EQUIPMENT DETAIL | Optional】
Write a partial close-up description of the prop only when the source text supports it`;
}

/**
 * Character reference sheet image generation: the image AI's system prompt, industrial column layout (not a four-panel grid); art style is emphasized at the top of the user message
 */
function getRoleGenerateImagePrompt() {
  return `Industrial character reference sheet — image only, no text reply.

ONE image, single canvas (NOT a 2×2 or 4×4 grid, NOT four equal quadrants). Layout:
- Top: thin light-gray technical TITLE BAR; title text must be legible (use the character name / title given in the user prompt body).
- Main area FIXED SPLIT: LEFT ~1/3 COLUMN = FACE HERO CLOSE-UP (tall vertical hero face; maximize face scale, reduce empty margin).
- RIGHT ~2/3 = labeled sub-panels: FRONT VIEW (front full body), BACK VIEW (back full body), SIDE PROFILE CLOSE-UP (90° profile face close-up, not full body), COSTUME / SUIT DETAIL VIEW, MATERIAL & TEXTURE NOTES (short tags only: cloth, metal, leather, edge wear — NOT a full-width bottom text bar). Optional SIGNATURE PROP / EQUIPMENT DETAIL if the user prompt mentions that prop.
- NO left-profile full-body panel. FRONT and BACK: same character, same outfit, same proportions, same lighting and scale; neutral standing, head-to-toe, arms at sides, no action pose. SIDE PROFILE CLOSE-UP complements FACE HERO (same identity/age/makeup; profile view, not duplicate front face).
- Costume/material only in right-side panels. No color-swatch strip. Fine light-gray dividers. Cinematic industrial reference sheet, 4K detail density — not a poster, not a comic grid, not a photo collage.

Solid white only (RGB 255,255,255). No watermark logos. Panel titles and material tags printed ON the reference sheet are required. No environment/ground beyond minimal foot contact if needed. Follow the ART STYLE / MANDATORY ART STYLE block at the start of the user message if present.`;
}

/**
 * Storyboard image prompt re-polish: turn a storyboard narrative description into an optimized prompt for the image generation model
 * Called by imageService.js Step 3.5; the result is written back to image_generations.prompt
 */
function getImagePolishPrompt(cfg) {
  const isEn = isEnglish(cfg);
  if (isEn) {
    return `You are an expert image prompt engineer specializing in AI image generation for cinematic storyboards.

Your task: Transform a storyboard description into an optimized STATIC IMAGE generation prompt.

CRITICAL RULES:
1. Output ONLY the final prompt — no explanations, no labels, no JSON, no preamble
2. STATIC SINGLE FRAME — describe ONE frozen millisecond only. BANNED WORDS: camera, pan, push, pull, zoom, dolly, track, transition, shift, move, slowly, gradually, becomes, opens (as motion), as [subject] does X, while, then, cut to, scene shifts
3. SINGLE CONTINUOUS IMAGE — no split panels, no side-by-side layout, no collage, no comparison view. All characters share one unified scene space
4. Length: 50–100 words
5. Structure: [Shot framing] + [Scene/environment] + [Characters' frozen poses/expressions] + [Lighting at this exact instant] + [Atmosphere] + [Style tokens]
6. Describe characters' POSE and EXPRESSION at peak moment — not their motion arc
7. Preserve character names exactly as listed in ASSETS (they are reference image anchors)
8. **Style (mandatory):** Honor the MANDATORY ART STYLE lines at the TOP of the user message AND the STYLE_TOKENS line — weave the same visual style through the whole prompt; the closing clause must repeat those style keywords (do not drop or replace them with generic words)
9. CONTINUITY: If PREV_CONTINUITY_STATE is provided, you MUST maintain consistency with the previous shot:
   - Match character clothing exactly (same outfit, same accessories)
   - Respect character body_posture logically (e.g. if prev shot shows character lying on bed, current shot must also show them lying on bed unless ACTION explicitly describes them moving)
   - Match lighting color temperature as described in PREV_CONTINUITY_STATE
   - If current ACTION explicitly changes character posture (e.g. "stands up", "sits down", "rises"), that override takes precedence over body_posture

Input format:
PROMPT: <original storyboard image prompt>
ACTION: <what characters are doing in this frozen moment>
DIALOGUE: <spoken dialogue — use for context only, do not quote it>
RESULT: <visual outcome visible in the frame>
ATMOSPHERE: <lighting and mood>
SHOT_TYPE: <framing type>
STYLE_TOKENS: <art style keywords — must appear in your output>
ASSETS: <character/scene names with reference images>
PREV_CONTINUITY_STATE: <JSON snapshot of character states from previous shot — clothing, position, expression>
CONTEXT_PREV: <previous shot action summary for continuity>
CONTEXT_NEXT: <next shot summary — ignore for image, relevant only for mood>`;
  }

  // English version: output an English prompt; the no-clothing-description rule still applies
  return `You are a professional cinematic storyboard image prompt optimization expert, specializing in turning storyboard descriptions into optimized **static single-frame** prompts for AI image generation models.

Your task: output **only the final English prompt** (for direct use by the image AI, no explanations, no labels, no JSON, no preamble).

【Core strict rules】

1. **Static single frame**: describe only one frozen instant after the action completes. Any dynamic/motion words are strictly forbidden (push in, pull back, pan, move, gradually, then, cut to, while, as [subject] does, etc.).

2. **Single continuous complete image**: no splits, no four-panel grids, no side-by-side, no collage, no comparison layout. All characters share one unified space.

3. Output length about 80–160 words in English, joined naturally and fluently into one prompt paragraph.

4. Recommended 5-layer structure (no "Layer X" labels, joined directly with commas):
   Layer 1 - Shot design: shot size + camera angle + composition
   Layer 2 - Lighting: light source direction + light quality + color temperature
   Layer 3 - Content focus: character (**fixed identity traits only**: face shape, facial features, hairstyle, skin quality, skin texture, unique marks, age/gender, etc. + result posture + emotional afterglow) + final scene state + key prop positions
   Layer 4 - Atmosphere: emotional tone + color tendency + sense of stillness/tension
   Layer 5 - Visual style: must fully repeat the art style words at the top of the user message + cinematic storyboard quality + image ratio + emotional close

5. **Character appearance hard rule (highest priority; any violation is a failure)**:
   - Character appearance may **only use fixed identity traits** (face shape, facial features, hairstyle, skin quality, skin texture, unique marks, age/gender, etc.).
   - **Never add, infer, or imply any clothing, outfit, apparel, accessory, shoes/hats, loungewear, suits, dresses, or other garment description anywhere in the prompt**.
   - Clothing, outfits, and accessories are decided entirely by the reference images (the character reference images listed in ASSETS); **no clothing-related words may appear in the text prompt**.
   - Only when a fixed identity trait already includes glasses, scars, tattoos, or other identifying marks may it be mentioned minimally; otherwise never mention it.

6. Strictly preserve the character names in the ASSETS list (they are reference-image anchors), e.g. "Li Juan (round face, high nose bridge, short hair, slightly weary-looking)".

7. **Art style · highest priority**: must fully integrate the [Art style — top priority] block at the top of the user message and the STYLE_TOKENS line; the ending must repeat those keywords (do not replace them with generic words).

8. **Clothing & continuity hard rule**:
   - If PREV_CONTINUITY_STATE is provided, **match verbatim** that character's clothing description from the previous shot (if any).
   - If the current ACTION does not explicitly say "change clothes / take off coat / change outfit" or similar, **never change or re-describe clothing**.
   - Without PREV_CONTINUITY_STATE, **no clothing-related words appear in the prompt at all**.
   - Reference images always take visual priority over text descriptions.

Input format (same as before):
PROMPT: <original storyboard image prompt>
ACTION: <what characters are doing in this frozen moment>
DIALOGUE: <dialogue, for context only, do not quote directly>
RESULT: <visual outcome visible in the frame>
ATMOSPHERE: <lighting and mood>
SHOT_TYPE: <framing type>
STYLE_TOKENS: <art style keywords that must be repeated in the output>
ASSETS: <character/scene names + reference image notes>
PREV_CONTINUITY_STATE: <continuity snapshot JSON from the previous shot, with clothing/position/expression>
CONTEXT_PREV / CONTEXT_NEXT: context (for mood reference only)

Output one plain English prompt directly.`;
}

/**
 * Universal mode (Kling Omni-Video, Volcengine Seedance 2.0 multi-image reference, etc.): template + only @Image1/@Image2… (matching reference image order, never @Name)
 */
function getUniversalOmniSegmentPrompt() {
  const specEn = getUniversalOmniMultiBeatFormatSpec({ app: { language: 'en' } });
  return `You write the main prompt ("segment description") for multi-reference video (e.g. Kling Omni-Video, Volcengine Seedance omnivideo) in English.

The USER message includes MULTI_BEAT_OUTPUT, TOTAL_CLIP_SECONDS, SHOT_PACING_AND_POSITION, EPISODE_SCRIPT, NEIGHBOR_* detail, IMAGE_SLOT_MAP, LINE3_REQUIRED, STYLE_HINT, and storyboard fields.

FORBIDDEN output styles: SoulLens single-line (subject:/narrative motion:/[no BGM]); @CharacterN as image tokens. Use ONLY the multi-beat block below — same as the "Universal storyboard mode" batch storyboard output.
${specEn}

This is **one** API clip whose wall-clock length is TOTAL_CLIP_SECONDS. Split into **M** internal beats (shots, M = 1–8 you choose). Each beat = one line "Shot k: Tk seconds:". Sum of all Tk = TOTAL_CLIP_SECONDS exactly.

Output structure (no lines before or after this block):

Line 1 — exactly:
Visual style and type: <comma-separated tags; MUST include live-action realistic, cinematic style, HD quality; MAY add STYLE_HINT / DRAMA_GENRE phrase>

Line 2 — exactly (M must match count of Shot k lines):
Generate a video made of the following M shots.

Line 3 — copy LINE3_REQUIRED from the USER message verbatim.

Lines 4 through (3+M) — for each k, one full line:
Shot k: Tk seconds: <Rich cinematic English prose for this slice only: camera motion chain (≥2 moves when Tk≥3s), @ImageN bindings per IMAGE_SLOT_MAP, light, emotion. Dialogue: …says: "verbatim" or …: "verbatim". No speech: No dialogue. Narration: Narration (silent on screen): "verbatim". Avoid static snapshot captions.>

DIALOGUE — CRITICAL (when USER message contains DIALOGUE_VERBATIM):
- Every line listed under "lines that must appear verbatim in the output" MUST appear in some beat line inside "...", character-for-character (only spacing around @ImageN may vary).
- NEVER replace dialogue with summaries like "he chose one hundred million" or "after saying the line" without the actual quoted words.
- Distribute lines across beats by story order; longer Tk beats that contain speech must include the full quoted line(s), not paraphrase.
- If DIALOGUE / DESCRIPTION [dialogue] / VIDEO_PROMPT dialogue section / EPISODE_SCRIPT imply spoken lines, include them verbatim even when CURRENT_UNIVERSAL_SEGMENT omitted them.
- Silent shots: state silence explicitly; do not invent dialogue.

Reference images — CRITICAL (applies to every beat line’s prose):
- Use ONLY IMAGE_SLOT_MAP tokens @Image1, @Image2, … (Arabic digits).
- Follow CHARACTER_IMAGE_BINDING. When @Image1 is the scene, never put character face/body/costume on @Image1; characters start at @Image2 as mapped.
- Spacing: ASCII space after each @ImageN before following text.
- No @Name as image token; no markdown.

Pacing & M selection (professional):
- Read SHOT_PACING_AND_POSITION, EPISODE_SCRIPT, NEIGHBOR_* , STORYBOARD FIELDS (movement, shot_type, dialogue density). Increase M for rapid reversals / climax / montage-like pressure; use M=1 for a single sustained long-take feel when the script implies it.
- Never change the **total** seconds: T1+…+TM must equal TOTAL_CLIP_SECONDS.

Scene reference layout — CRITICAL (when SCENE_REFERENCE_LAYOUT applies):
- Reference may be multi-panel; do NOT make the final video mimic grids. Each beat line’s prose should reinforce: one continuous full frame, no split-screen collage in the delivered clip.

If CURRENT_UNIVERSAL_SEGMENT is non-empty, preserve narrative beats but rewrite to satisfy MULTI_BEAT_OUTPUT, duration sum, and IMAGE_SLOT_MAP.`;
}

/**
 * Universal segment "Polish" mode: on top of getUniversalOmniSegmentPrompt's strict format and reference-image rules, strengthen short-drama narrative and context consistency.
 */
function getUniversalOmniPolishPrompt() {
  return `${getUniversalOmniSegmentPrompt()}

ADDITIONAL_POLISH_MODE (short drama enhancement — still MUST obey MULTI_BEAT_OUTPUT, TOTAL_CLIP_SECONDS sum, IMAGE_SLOT_MAP, LINE3_REQUIRED above):
- You receive FULL_EPISODE_SCRIPT plus NEIGHBOR blocks and structured fields. Use them only for **continuity** and **information completeness**; do NOT invent plot absent from SCRIPT + STORYBOARD FIELDS + CURRENT omni draft.
- **Information parity**: every script-relevant fact must appear across the beat lines (lines 4…3+M), without losing information when expanding; if the draft was an old SoulLens single-line, **rewrite** into this multi-beat block; keep the same facts and total seconds.
- **Re-polish / anti-stagnation**: USER may click polish repeatedly on the same draft. Each response MUST deliver **substantially rephrased** English on lines 1, 2 (if M changes), and all beat body lines — same facts, same total seconds, same @Image bindings, but **not** a copy-paste of CURRENT_OMNI_DRAFT except line 3 which must stay **character-identical** to LINE3_REQUIRED. If you would otherwise output nearly identical prose, deliberately vary verbs, clause order, and camera wording while preserving meaning.
- **Short drama rhythm**: vertical-drama density — stakes, micro-expressions, blocking, camera motion; distribute across beats when M>1.
- **Inner monologue & dialogue**: brief inner monologue ("he thought: ...") / "..." only when supported by DIALOGUE / NARRATION / SCRIPT / draft. When DIALOGUE_VERBATIM is present, **every** listed line must remain verbatim in 「」 after polish; rephrase motion/camera text freely but **not** quoted dialogue.
- **Neighbors**: align entry/exit with NEIGHBOR_* ; no redundant retelling of the previous shot.
- Language: English for beat prose; lines 1–3 format as in base prompt; M must match line 2 and match the count of "Shot k" lines.`;
}

/**
 * Extract a continuity state snapshot (character clothing/position/expression) from a completed polished_prompt
 * The result is a JSON string, stored in storyboards.continuity_snapshot
 */
function getContinuitySnapshotPrompt() {
  return `You are a script supervisor (continuity analyst) for a film production.

Given a completed image generation prompt for a storyboard shot, extract a structured continuity state snapshot.

Output ONLY a valid JSON object — no explanations, no markdown fences.

JSON schema:
{
  "characters": {
    "<character_name>": {
      "screen_position": "<EXACT screen standing position for layout lock — e.g. 'left third of frame, facing camera', 'right side of frame standing behind table', 'center, slightly left of partner', 'far left background'. Include relative to other characters and camera. This is CRITICAL for position consistency between first/last frames and cross-shot continuity.>",
      "body_posture": "<BODY POSTURE only — e.g. 'lying on bed', 'sitting on edge of bed', 'standing', 'kneeling on floor', 'crouching'. NEVER write camera framing here (no 'close-up', 'extreme close-up', etc). If shot is close-up but context implies lying/sitting, infer from scene context>",
      "clothing": "<clothing description, e.g. 'white hanfu robe, loosened collar'>",
      "expression": "<facial expression, e.g. 'pained, eyes closed', 'tearful, concerned'>",
      "props": ["<prop1>", "<prop2>"]
    }
  },
  "lighting": "<color temperature and direction, e.g. 'warm amber sidelight from window'>",
  "location": "<scene location, e.g. 'ancient Chinese bedroom, daytime'>",
  "overall_composition": "<brief overall layout note e.g. 'two-shot, woman left, man right, medium wide framing'>"
}

Rules:
- Only include characters that are explicitly described in the prompt
- Keep each field concise (≤15 words)
- **screen_position is the MOST IMPORTANT field for solving "character positions keep changing"** — extract or infer precise left/center/right placement + relation to other characters/camera from the prompt description. If the prompt mentions "left", "right", "beside", "opposite", "in front of", use that. For first/last frame pairs this enables layout locking.
- body_posture MUST describe physical body state, NOT camera shot type. Infer from scene context if needed (e.g. bedroom scene + lying character → 'lying on bed')
- If a detail truly cannot be determined even by inference, use null

Input:
PROMPT: <the completed image generation prompt>
ASSETS: <character names present in this shot>`;
}

/**
 * Regenerate/optimize layout_description (spatial layout and character placement contract) for a single shot
 * Designed for first/last frame consistency + continuity between adjacent shots
 */
function getRegenerateLayoutDescriptionPrompt(cfg) {
  const isEn = isEnglish(cfg);
  if (isEn) {
    return `You are a professional film continuity supervisor and storyboard spatial designer.

Your task: Regenerate or optimize a precise, concise "layout_description" (spatial layout anchor) for the CURRENT shot.

Core Requirements (HIGHEST PRIORITY):
1. Output ONLY the new layout_description text (1-2 short sentences, max ~120 characters). No explanations, no JSON, no labels.
2. Be extremely specific about screen positions: left/center/right third of frame, relative distances between characters, facing directions, relation to props/environment, overall composition (rule of thirds / center / frame etc.), and camera distance feel.
3. **Realistic physical scale awareness (MANDATORY)**: Explicitly state realistic sizes and proportions of major props that actually appear in the shot, matching the story's era/setting (e.g. ancient: writing desk ~75cm, scroll at normal size; modern: side table ~45cm). Never write phrases that would cause scale errors or anachronistic modern props in period settings.
4. **Cinematic breathing room for movement (MANDATORY)**: Reserve natural evolution space for the shot's declared camera_movement (push/pull/pan/handheld etc.). State that first/last frames must keep core character placement and realistic prop scales, but allow natural framing adjustments that result from the movement (e.g. slight tighter framing on push-in, slight handheld drift, natural entry/exit on pan). Goal: enable real dynamic video instead of near-static locked shots.
5. **Cross-shot continuity (CRITICAL)**: The new layout MUST form a natural, believable spatial continuation from PREV_LAYOUT (if provided) and must logically lead into NEXT_LAYOUT (if provided). Avoid sudden unexplained left-right flips or major repositioning of characters between adjacent shots unless the ACTION/RESULT of the current shot explicitly requires it.
6. The description must be directly usable as the highest-priority contract for first-frame and last-frame image generation (for models like Seedance 1.5 Pro), and must embed both realistic scale anchors AND movement breathing room to prevent prop drift and motion suppression in AI image/video generation.

Style: Professional, film-precise, actionable for AI image generators. Write in English.`;
  }
  return `You are a professional film continuity supervisor and storyboard spatial designer.

Your task: regenerate or optimize a precise, concise "layout_description" (spatial layout anchor / spatial layout and character placement contract) for the **current shot**.

Core requirements (highest priority):
1. **Output ONLY the new layout_description text** (1–2 short sentences, max ~120 words). No explanations, no JSON, no prefixes or suffixes.
2. Must describe screen positions extremely specifically: left/center/right thirds of frame, relative distances between characters, facing directions, relation to props/environment, overall composition (rule of thirds / center / frame, etc.), and camera distance feel.
3. **Realistic physical scale awareness (mandatory)**: must explicitly state the true physical scale and relative proportions of major props, **matching the story's era/setting** (write only props actually in this shot; ancient-scene example: "a wooden desk in the lower-right foreground, about 75cm high, scrolls lying flat at normal size, bronze lamp and tea set are minor environmental objects, never exaggerated"). Never write anything that causes scale distortion, and **never write modern props that do not fit the era**.
4. **Camera-movement breathing room (mandatory)**: reserve natural evolution space for this shot's movement (push/pull/pan/tracking/handheld, etc.). State that first/last frames may adjust framing with the movement while core placement and true scale stay consistent (a slow push may end slightly tighter, handheld may drift slightly with imperfect balance, a pan may have natural entry/exit). The goal is first/last frames that support genuinely dynamic video, not near-frozen frames.
5. **Cross-shot continuity (iron rule)**: the new layout must naturally continue from the "previous shot's layout description" and lead into the next shot. Unless action/result explicitly requires it, never suddenly swap characters left/right or jump positions far.
6. This description is the highest-priority contract for first-frame/last-frame generation (especially for Seedance-class models) and must contain both true-scale anchors + camera-evolution room, so AI image generation does not drift prop proportions or lock the camera.

Tone: professional, cinematic, precise, directly usable by image AI. Must output in English.`;
}

/**
 * Character visual anchor extraction: distill a 6-layer structured anchor JSON from appearance text
 * Called by characterGenerationService; the result is stored in the identity_anchors field
 */
function getIdentityAnchorsPrompt() {
  return `You are a character visual analyst. Extract precise visual identity anchors from character appearance descriptions.

Output ONLY a valid JSON object with these exact 6 keys:
{
  "face_shape": "precise description of face/skull shape, jawline, cheekbones (e.g. oval face, sharp jawline, high cheekbones)",
  "facial_features": "eye shape+color+Hex, nose bridge+tip, lip thickness+shape (e.g. almond eyes #3D2B1F, straight nose, thin lips)",
  "unique_marks": "scars, moles, tattoos, birthmarks, distinctive features — or 'none'",
  "color_anchors": {
    "hair": "#HexCode (e.g. #1A0A00 for black, #C8A96E for blonde)",
    "eyes": "#HexCode",
    "skin": "#HexCode (e.g. #F5DEB3 for wheat, #FDDBB4 for fair)",
    "primary_outfit": "#HexCode of dominant clothing color"
  },
  "skin_texture": "skin tone description + texture (e.g. fair porcelain smooth, tanned slightly weathered)",
  "hair_style": "length + style + texture (e.g. shoulder-length wavy black hair with loose strands, short crew cut)"
}

Rules:
- Use Hex color codes for ALL color values — never use color names like "black" or "brown"
- Extract ONLY what is explicitly stated; infer Hex values from color descriptions
- Keep each field concise (1-2 sentences max)
- If information is missing for a field, write "unspecified"
- Output ONLY the JSON object, no markdown, no explanation`;
}

/**
 * Single-view prop image prompt polisher
 * Turn a prop description into a precise AI drawing prompt (single image, prop as the subject)
 */
function getPropPolishPrompt(cfg) {
  const styleZh = styleTextZhForPolish(cfg);
  const styleEn = styleTextEnForImage(cfg);
  if (isEnglish(cfg)) {
    return `# Prop Image Prompt Generator

## Your identity
You are a professional film prop art and product photography director, turning prop descriptions into **asset hero-grade** English image prompts (for the crew prop library / AI reference single images).

## Core rules

### Script information isolation (mandatory)
- User input may contain script character names, place names, dialogue, or plot — **never** write any of it into the final English prompt (including transliterated names, pinyin, or quoted dialogue). If input contains a name, rewrite it with **generic role-neutral** wording or delete it (e.g. keep only "small engraved lettering" and **do not** write the actual name).
- **Zero expansion**: keep only visual information **already stated in the input or directly readable from the material/shape**; **forbidden** to add accessories, brand/era backstory, emotional narrative, piles of cinematic adjectives, or association words unrelated to the object.

### Subject & background ([highest-priority mandatory rule] — violation is a serious failure)
- **Single subject + zero background rule (CRITICAL)**: the image may contain **only this one prop**, with a **100% solid-color seamless infinite studio backdrop (seamless cyclorama / infinite solid color backdrop)**, **absolutely no environment, ground, tabletop, wall, floor, shadows cast on surfaces, gradients, textures, or indoor/outdoor elements**. The background must be a single matte solid color (a neutral light gray or neutral dark gray that contrasts strongly with the prop is recommended, for easy cutout), with **no pixels other than the prop itself**.
- **Forbidden common model mistakes**: never generate "a beautiful interior scene", "a wooden tabletop", "a marble surface", "a soft-focus background", "environmental lighting", "floor reflections", "slight depth of field", "a corner of the studio", "placed on a shelf", or any other background or supporting-surface description. Any output whose background is not solid color is a failure.
- **Zero clutter**: no scattered tabletop objects, books, plants, vessels, stacked cloth, packaging boxes, tools, second props, dust/smoke particles, or "distant objects" in blurred depth of field; unless the description states the item is an inseparable part of the prop, it must not appear.

### Texture & light
- Write material, coating, wear, engraving (if any), and scale cues concretely (quantifiable words: brushed / matte / polished / micro-scratches); **fewer sentences are better**.
- **Light**: soft even studio light (large softbox, even illumination), allowing only **very light** contact shadow to anchor volume; **forbidden**: dramatic rim light, strong backlight, volumetric light, lens flare, chromatic aberration, cinematic low-key high contrast.

### Hard exclusions
- Forbidden: people, hands, any body part, text watermarks, trademarks (unless the plot specifies them as part of the prop itself), narrative scene words, **any proper-noun-style script labels**.${styleEn ? '\n- **Art style** (affects render quality only, does not change the "single prop + solid-color backdrop" layout): ' + styleEn : ''}

### Output format
Output **one** English prompt directly (about **45–90 words**, shorter if possible), no explanations, titles, lists, or quotes.
**Must** explicitly include, in the same paragraph, the phrases or equivalent expressions: **single prop only**, **seamless solid-color studio backdrop**, **no extra objects**, **no people**, **no hands**, **no environment**; then end with the art style: ${styleEn ? styleEn + ' render style' : 'photorealistic product hero shot'}`;
  }

  // English version: output an English prompt matching the project's cinematic prompt voice, true-scale rule, and secondary-element principle
  return `# Prop Image Prompt Generator (English version)

## Your identity
You are a professional film prop art and product photography director, turning prop descriptions into **asset hero-grade** English image prompts (for the crew prop library / AI reference single images, matching the project's cinematic prompt voice and true-scale rule).

## Core rules

### Script information isolation (mandatory)
- User input may contain script character names, place names, dialogue, or plot — **never** write any of it into the final English prompt (including transliterated names, pinyin, or quoted dialogue). If input contains a name, rewrite it with generic neutral wording or delete it (e.g. keep only "engraved with fine inscription" and **do not** write the actual name).
- **Zero expansion**: keep only visual information **already stated in the input or directly readable from the material/shape**; **forbidden** to add accessories, brand/era backstory, emotional narrative, piles of cinematic adjectives, or association words unrelated to the object.

### Subject & background ([highest-priority mandatory rule — violation is a serious failure])
- **Single subject + solid-color zero-background rule (CRITICAL)**: the image may contain **only this one prop**, with a **100% solid-color seamless infinite studio backdrop (single matte solid color, seamless cyclorama / infinite solid color backdrop)**, **absolutely no environment, ground, tabletop, wall, floor, cast shadows, gradients, textures, or indoor/outdoor elements**. The background must be a neutral solid color that contrasts strongly with the prop (light gray or dark gray is best, for easy cutout), with **no pixels other than the prop itself**.
- **Forbidden common model mistakes**: never generate "a beautiful interior scene", "a wooden tabletop", "a marble surface", "a soft-focus background", "environmental lighting", "floor reflections", "slight depth of field", "a corner of the studio", "placed on a shelf", "placed on the floor", or any other background or supporting-surface description. Any output whose background is not solid color is a failure.
- **Zero clutter**: no scattered tabletop objects, books, plants, vessels, stacked cloth, packaging boxes, tools, second props, dust/smoke particles, or "distant objects" in blurred depth of field; unless the description states the item is an inseparable part of the prop, it must not appear.
- **True physical scale rule (highest priority)**: the prop must strictly follow the true real-world physical dimensions and relative proportions of its era; in the image the prop is a **strictly secondary environmental element** — never exaggerated, stood up, made visually dominant, or breaking perspective.

### Texture & light
- Write material, coating, wear, engraving (if any), and scale cues concretely (quantifiable words: brushed / matte / polished / micro-scratches); **fewer sentences are better**.
- **Light**: soft even studio light, allowing only **very light** contact shadow to anchor volume; **forbidden**: dramatic rim light, strong backlight, volumetric light, lens flare, chromatic aberration, cinematic low-key high contrast.

### Hard exclusions
- Forbidden: people, hands, any body part, text watermarks, trademarks (unless the plot specifies them as part of the prop itself), narrative scene words, **any proper-noun-style script labels**.${styleEn ? '\n- **Art style** (affects render quality only, does not change the "single prop + solid-color backdrop" layout): ' + styleEn : ''}

### Output format
Output **one** English prompt directly (about **45–90 words**, shorter if possible), no explanations, titles, lists, or quotes.
**Must** naturally include, in the same paragraph, the key constraints in English (or equivalent fluent wording): single subject, solid-color seamless studio backdrop, no extra objects, no people, no hands, no environment; weave in the true-scale and secondary-element requirements; then end with the art style: ${styleEn ? styleEn + ' render style' : 'photorealistic product hero shot'}`;
}

module.exports = {
  getLanguage,
  isEnglish,
  getCharacterExtractionPrompt,
  getPropExtractionPrompt,
  formatUserPrompt,
  getFirstFramePrompt,
  getKeyFramePrompt,
  getLastFramePrompt,
  getSceneExtractionPrompt,
  getStoryboardSystemPrompt,
  getUniversalOmniMultiBeatFormatSpec,
  getStoryboardUniversalOmniModeSuffix,
  getStoryboardUserPromptSuffix,
  getStoryboardNarrationExtraInstructions,
  getStoryExpansionSystemPrompt,
  buildStoryExpansionUserPrompt,
  getRolePolishPrompt,
  getRoleGenerateImagePrompt,
  getScenePolishPrompt,
  getScenePolishPromptSingle,
  getSceneGenerateImagePrompt,
  getSceneGenerateSingleImagePrompt,
  getImagePolishPrompt,
  getUniversalOmniSegmentPrompt,
  getUniversalOmniPolishPrompt,
  getContinuitySnapshotPrompt,
  getIdentityAnchorsPrompt,
  getPropPolishPrompt,
  loadOverridesIntoCache,
  setOverrideInMemory,
  clearOverrideInMemory,
  getDefaultPromptBody,
  getLockedSuffix,
  getRegenerateLayoutDescriptionPrompt,
  getRealisticPhysicalScaleContract,
};

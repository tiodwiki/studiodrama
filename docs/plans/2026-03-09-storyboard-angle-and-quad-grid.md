# Storyboard Camera Angle Perspective + Quad-Grid Sequence Image Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix the fixed-angle background problem when generating storyboard images (let the camera angle field drive background perspective), and add a quad-grid sequence image mode (generate a storyboard reference image with 4 frames in one go via a special prompt).

**Architecture:**
- Feature 1: In `framePromptService.js`'s `buildStoryboardContext()`, add an `expandAngleDescription()` helper that expands the raw angle value into a detailed perspective-aware description and injects it into the AI context, so the AI considers camera perspective when generating frame prompts.
- Feature 2: Use the existing `image_generations.frame_type` field to store the `'quad_grid'` flag; `imageService.processImageGeneration()` detects it and takes the quad-grid branch: generate 4 frame prompts serially, assemble them into a quad-grid prompt, then generate one image. The frontend gains a global toggle to enable quad-grid mode.

**Tech Stack:** Node.js (Express), better-sqlite3, Vue 3, Element Plus

---

## Task 1: expandAngleDescription — Angle Expansion Injection

**Files:**
- Modify: `backend-node/src/services/framePromptService.js` (add the helper before `buildStoryboardContext` and call it)

**Step 1: Add the `expandAngleDescription` function before `buildStoryboardContext`**

Insert at line 45 of the file (before `function buildStoryboardContext`):

```javascript
function expandAngleDescription(angle) {
  if (!angle) return null;
  const a = angle.toString().trim().toLowerCase();
  // Angle values from storyboard generation
  if (a === 'eye-level' || a === 'eye level') {
    return 'Eye-level shot: horizontal view, normal perspective, background unfolds at the same height as the subject';
  }
  if (a === 'low-angle' || a === 'low angle') {
    return 'Low-angle shot: shot from below looking up, background shows the sky, ceiling, or building tops in upward perspective, horizon sits low';
  }
  if (a === 'high-angle' || a === 'high angle') {
    return 'High-angle shot: shot from above looking down, background shows the ground or scene in a bird's-eye downward perspective, horizon sits high';
  }
  if (a === 'side') {
    return 'Side-angle shot: shot from the side, background extends laterally';
  }
  if (a === 'back') {
    return 'Rear/back shot: shot from behind the character, character faces away from the camera, background scene stretches out ahead';
  }
  // Keep the original value when no preset matches
  return `Camera angle: ${angle}`;
}
```

**Step 2: Call `expandAngleDescription` in `buildStoryboardContext`**

Find the current angle handling (around lines 73–75):
```javascript
  if (sb.angle) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'angle_label', sb.angle));
  }
```

Replace with:
```javascript
  if (sb.angle) {
    const angleDesc = expandAngleDescription(sb.angle);
    if (angleDesc) {
      parts.push(promptI18n.formatUserPrompt(cfg, 'angle_label', angleDesc));
    } else {
      parts.push(promptI18n.formatUserPrompt(cfg, 'angle_label', sb.angle));
    }
  }
```

**Step 3: Manual verification (no automated test framework — visual check)**

Start the backend, generate frame prompts for a storyboard with angle='low angle', and check whether the userPrompt sent to the AI in the logs contains expanded descriptions like "low-angle upward shot".

**Step 4: Commit**

```bash
git add backend-node/src/services/framePromptService.js
git commit -m "feat: expand camera angle to perspective description in frame prompt context"
```

---

## Task 2: Quad-Grid Branch in processImageGeneration

**Files:**
- Modify: `backend-node/src/services/imageService.js` (add the quad_grid branch in `processImageGeneration`)
- Modify: `backend-node/src/services/imageService.js` (add the `buildQuadGridPrompt` helper)

**Step 1: Import framePromptService in `imageService.js`**

Append after the existing requires at the top of the file (around lines 56–59):
```javascript
const framePromptService = require('./framePromptService');
const loadConfig = require('../config').loadConfig;
```

Note: `loadConfig` is already required locally inside `processImageGeneration` — move it to the top-level import (delete the duplicate require inside the function).

**Step 2: Add the `buildQuadGridPrompt` helper**

Add before the `processImageGeneration` function:

```javascript
/**
 * Quad-grid mode: generate 4 frame prompts for the storyboard and assemble them into a single 2x2 grid image prompt
 */
async function buildQuadGridPrompt(db, log, storyboardId, model) {
  let cfg = loadConfig();
  // Reuse the helper functions in framePromptService
  const sb = framePromptService.loadStoryboard(db, storyboardId);
  if (!sb) throw new Error('Storyboard does not exist');

  // Read the drama style
  try {
    const epRow = db.prepare(
      'SELECT drama_id FROM episodes WHERE id = (SELECT episode_id FROM storyboards WHERE id = ? AND deleted_at IS NULL) AND deleted_at IS NULL'
    ).get(Number(storyboardId));
    if (epRow && epRow.drama_id) {
      const dramaRow = db.prepare('SELECT style, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(epRow.drama_id);
      if (dramaRow) {
        const styleOverrides = {};
        if (dramaRow.style && String(dramaRow.style).trim()) {
          styleOverrides.default_style = String(dramaRow.style).trim();
        }
        if (dramaRow.metadata) {
          try {
            const meta = typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
            if (meta && meta.aspect_ratio) {
              styleOverrides.default_image_ratio = meta.aspect_ratio;
            }
          } catch (_) {}
        }
        if (Object.keys(styleOverrides).length > 0) {
          cfg = { ...cfg, style: { ...(cfg?.style || {}), ...styleOverrides } };
        }
      }
    }
  } catch (_) {}

  const scene = framePromptService.loadScene(db, sb.scene_id);
  const characterNames = framePromptService.loadStoryboardCharacterNames(db, storyboardId);

  log.info('[quad-grid] Generating 4 frame prompts', { storyboard_id: storyboardId });

  const [first, key1, key2, last] = await Promise.all([
    framePromptService.generateSingleFrameForQuadGrid(db, log, cfg, sb, scene, characterNames, model, 'first'),
    framePromptService.generateSingleFrameForQuadGrid(db, log, cfg, sb, scene, characterNames, model, 'key'),
    framePromptService.generateSingleFrameForQuadGrid(db, log, cfg, sb, scene, characterNames, model, 'key'),
    framePromptService.generateSingleFrameForQuadGrid(db, log, cfg, sb, scene, characterNames, model, 'last'),
  ]);

  log.info('[quad-grid] 4 frame prompts generated', { storyboard_id: storyboardId });

  const style = cfg?.style?.default_style || '';
  const styleHint = style ? `, art style: ${style}` : '';

  const quadPrompt =
    `Generate a 2x2 storyboard grid image (four panels showing action sequence progression${styleHint}). ` +
    `Each panel is clearly separated by a thin border. ` +
    `Panel 1 (top-left, initial state): ${first.prompt}. ` +
    `Panel 2 (top-right, action begins): ${key1.prompt}. ` +
    `Panel 3 (bottom-left, action climax): ${key2.prompt}. ` +
    `Panel 4 (bottom-right, final state): ${last.prompt}. ` +
    `Consistent character appearance and scene across all panels. Cinematic quality.`;

  return quadPrompt;
}
```

**Step 3: Export `generateSingleFrame` from `framePromptService.js`**

`generateSingleFrame` is currently a private function in `framePromptService.js` — it needs to be exported (or wrapped in a new export).

Append to `module.exports` at the end of `framePromptService.js`:

```javascript
module.exports = {
  generateFramePrompt,
  loadStoryboard,
  loadStoryboardCharacterNames,
  loadScene,
  getFramePrompts: (db, storyboardId) => storyboardService.getFramePrompts(db, storyboardId),
  // Called by imageService's quad-grid mode
  generateSingleFrameForQuadGrid: generateSingleFrame,
};
```

**Step 4: Insert the quad-grid branch in `processImageGeneration`**

In `processImageGeneration`, find Step 3 (size calculation) before Step 4 (call the image API):

```javascript
    // ── Step 4: Call the image generation API ─────────────────────────────────────────
    log.info('[image-gen] Step 4: calling image generation API →', { id: imageGenId, elapsed: elapsed() });
    const tApi = Date.now();
    const result = await imageClient.callImageApi(db, log, {
      prompt: row.prompt,
```

Insert the quad-grid prompt override logic before Step 4 starts (note: declare the override variable with `let`, inside the `try` block, after Step 3):

```javascript
    // ── Step 3.5: Quad-grid mode — replace the prompt with AI-generated 4-frame content ────────
    let finalPrompt = row.prompt;
    if (row.frame_type === 'quad_grid' && row.storyboard_id) {
      log.info('[image-gen] Step 3.5 quad-grid mode, generating combined prompt', { id: imageGenId });
      try {
        finalPrompt = await buildQuadGridPrompt(db, log, row.storyboard_id, row.model);
        log.info('[image-gen] Step 3.5 quad-grid prompt generated', {
          id: imageGenId,
          prompt_preview: finalPrompt.slice(0, 120),
        });
      } catch (qErr) {
        log.warn('[image-gen] Step 3.5 quad-grid prompt generation failed, falling back to the original prompt', { error: qErr.message });
        // Fall back to the original prompt without interrupting the flow
      }
    }
```

Then in the Step 4 `callImageApi` call, change `prompt: row.prompt` to `prompt: finalPrompt`:

```javascript
    const result = await imageClient.callImageApi(db, log, {
      prompt: finalPrompt,
```

**Step 5: Commit**

```bash
git add backend-node/src/services/imageService.js
git add backend-node/src/services/framePromptService.js
git commit -m "feat: add quad-grid storyboard image generation via combined frame prompts"
```

---

## Task 3: Frontend Quad-Grid Global Toggle UI

**Files:**
- Modify: `frontweb/src/views/FilmCreate.vue`

**Step 1: Add the `quadGridMode` reactive variable**

In the `<script setup>` section of `FilmCreate.vue`, find the existing `storyboardCount` and `videoDuration` ref declarations (around line 1432) and append:

```javascript
const quadGridMode = ref(false)
```

**Step 2: Add the toggle UI in the storyboard generation config area**

Find the `sb-config-row` area (around lines 511–523) and add this after the last `<label>` config item, before the closing `</div>`:

```html
          <span class="sb-config-divider">|</span>
          <label class="sb-config-item">
            <span class="sb-config-label">Quad-Grid Sequence</span>
            <el-switch v-model="quadGridMode" />
            <span class="sb-config-hint">Generates a sequence reference image containing 4 frames when enabled</span>
          </label>
```

**Step 3: Modify the `onGenerateSbImage()` parameters**

Find the `onGenerateSbImage` function (around line 1744) and change:

```javascript
    const res = await imagesAPI.create({
      storyboard_id: sb.id,
      drama_id: dramaId.value,
      prompt: sb.image_prompt || sb.description || '',
      model: undefined,
      style: getSelectedStyle()
    })
```

To:

```javascript
    const res = await imagesAPI.create({
      storyboard_id: sb.id,
      drama_id: dramaId.value,
      prompt: sb.image_prompt || sb.description || '',
      model: undefined,
      style: getSelectedStyle(),
      frame_type: quadGridMode.value ? 'quad_grid' : undefined
    })
```

**Step 4: Modify the batch storyboard image generation logic (`startBatchImageGeneration`)**

Find the `startBatchImageGeneration` function (around line 1527) and check whether it already calls the wrapped `onGenerateSbImage` where it invokes `onGenerateSbImage` or `imagesAPI.create`.

Look for the actual batch image generation loop, e.g.:
```javascript
await imagesAPI.create({ storyboard_id: sb.id, ... })
```
Or an indirect call to `onGenerateSbImage`.

If batch generation directly reuses `onGenerateSbImage`, no change is needed (the global `quadGridMode` is passed automatically).

If batch generation has its own `imagesAPI.create` call, append the same `frame_type: quadGridMode.value ? 'quad_grid' : undefined`.

**Step 5: Verify the UI**

Start the frontend, confirm the "Quad-Grid Sequence" toggle appears in the storyboard generation area, and that toggling it works.

**Step 6: Commit**

```bash
git add frontweb/src/views/FilmCreate.vue
git commit -m "feat: add quad-grid mode global toggle in storyboard section UI"
```

---

## Task 4: End-to-End Verification

**Verification steps:**

1. **Verify Feature 1 (angle perspective):**
   - Create a storyboard with angle='low angle' and trigger frame prompt generation
   - Check the backend logs to confirm the userPrompt sent to the AI contains expanded descriptions like "low-angle upward shot"
   - The generated image_prompt should contain low-angle perspective descriptions

2. **Verify Feature 2 (quad-grid):**
   - Turn on the frontend "Quad-Grid Sequence" toggle
   - Click a storyboard's "Generate Storyboard" button
   - Check the backend logs for `[quad-grid]` log lines
   - The final generated image is a 2×2 four-panel image

3. **Regression check (existing flows unaffected):**
   - Turn the quad-grid toggle off and generate a storyboard image normally, confirming behavior matches before the change
   - For a storyboard with angle='eye-level', the generated prompt contains eye-level descriptions

**Step: Final Commit (if anything was missed)**

```bash
git add -A
git commit -m "feat: storyboard angle perspective + quad-grid sequence image generation"
```

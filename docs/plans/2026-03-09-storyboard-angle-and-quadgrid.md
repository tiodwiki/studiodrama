# Storyboard Angle Perspective + Quad-Grid Sequence Image Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix the fixed-angle background problem in storyboard images, and support quad-grid sequence image generation.

**Architecture:**
- Feature 1: In `framePromptService.js`'s `buildStoryboardContext()`, translate the `angle` field into a full perspective-aware description and inject it into the context, so the AI generates backgrounds with the correct perspective for the camera angle.
- Feature 2: Add a global "Quad-Grid Sequence" toggle in the frontend; when enabled, image generation passes `frame_type: 'quad_grid'`; when the backend `imageService.js` sees that flag, it first uses AI to generate 4 frame prompts, assembles them into a quad-grid prompt, then calls the image generation API to produce one quad-grid image.
- The existing `frame_type` field stores the flag — no DB migration needed.

**Tech Stack:** Node.js, better-sqlite3, Vue 3, Element Plus

---

## Task 1: Angle Description Expansion (Feature 1)

**Files:**
- Modify: `backend-node/src/services/framePromptService.js`

**Step 1: Add an angle-mapping helper before `buildStoryboardContext()`**

Add after the top of the file (after `const loadConfig`):

```js
function expandAngleDescription(angle, isEnglish) {
  if (!angle) return null;
  const a = String(angle).trim().toLowerCase();
  if (isEnglish) {
    if (a.includes('low') || a === '仰视') return 'camera angle: low-angle upward shot, scene background shows sky/ceiling/treetops from below, strong upward perspective';
    if (a.includes('high') || a === '俯视') return 'camera angle: high-angle downward shot, bird\'s eye view perspective, background shows ground/floor/scene from above';
    if (a.includes('side') || a === '侧面') return 'camera angle: side-angle shot, profile composition, background extends laterally';
    if (a.includes('back') || a === '背面') return 'camera angle: rear shot, character\'s back to camera, background scene stretches ahead';
    return `camera angle: eye-level horizontal shot, normal perspective`;
  } else {
    if (a.includes('仰') || a.includes('low')) return '相机角度：低角度仰拍，背景呈现天空/天花板/树冠的仰视透视效果，视角向上倾斜';
    if (a.includes('俯') || a.includes('high')) return '相机角度：高角度俯拍，鸟瞰视角，背景呈现地面/场景从上方向下看的俯视透视效果';
    if (a.includes('侧') || a.includes('side')) return '相机角度：侧面视角，侧向构图，背景向两侧延展';
    if (a.includes('背') || a.includes('back')) return '相机角度：从角色背后拍摄，角色背对镜头，背景场景在角色前方延伸';
    return '相机角度：平视水平拍摄，正常透视构图';
  }
}
```

**Step 2: Modify the angle handling in `buildStoryboardContext()`**

Find the original:
```js
  if (sb.angle) {
    parts.push(promptI18n.formatUserPrompt(cfg, 'angle_label', sb.angle));
  }
```

Replace with:
```js
  if (sb.angle) {
    const isEn = promptI18n.isEnglish(cfg);
    const angleDesc = expandAngleDescription(sb.angle, isEn);
    if (angleDesc) parts.push(angleDesc);
  }
```

**Step 3: Also modify `generateImagePrompt()` in `episodeStoryboardService.js`**

`generateImagePrompt()` in `episodeStoryboardService.js` generates the initial image_prompt and also needs angle info. Find:
```js
function generateImagePrompt(sb, style) {
  const parts = [];
  if (sb.location) {
    let locationDesc = sb.location;
    if (sb.time) locationDesc += ', ' + sb.time;
    parts.push(locationDesc);
  }
  ...
  const styleText = style && String(style).trim();
  if (styleText) parts.push(styleText + ', first frame');
  else parts.push('first frame');
  return parts.length ? parts.join(', ') : (styleText ? styleText + ', first frame' : 'first frame');
}
```

After `parts.push(locationDesc)`, add the angle info:
```js
  if (sb.angle) {
    const a = String(sb.angle).trim().toLowerCase();
    if (a.includes('仰') || a.includes('low')) parts.push('low-angle upward shot');
    else if (a.includes('俯') || a.includes('high')) parts.push('high-angle downward shot, bird\'s eye view');
    else if (a.includes('侧') || a.includes('side')) parts.push('side-angle shot');
    else if (a.includes('背') || a.includes('back')) parts.push('rear shot from behind character');
    else parts.push('eye-level shot');
  }
```

**Step 4: Commit**
```bash
git add backend-node/src/services/framePromptService.js backend-node/src/services/episodeStoryboardService.js
git commit -m "feat: expand camera angle to perspective description in storyboard image prompts"
```

---

## Task 2: Quad-Grid Image Generation (Feature 2 Backend)

**Files:**
- Modify: `backend-node/src/services/imageService.js`

**Step 1: Add a `buildQuadGridPrompt()` function in `imageService.js`**

After `const path = require('path')` at the top of the file, import framePromptService (to avoid circular dependencies, require it inside the function).

Add before the `processImageGeneration` function:

```js
async function buildQuadGridPrompt(db, log, cfg, storyboardId, model) {
  const framePromptService = require('./framePromptService');
  const sb = framePromptService.loadStoryboard(db, storyboardId);
  if (!sb) return null;
  const scene = framePromptService.loadScene(db, sb.scene_id);
  const characterNames = framePromptService.loadStoryboardCharacterNames(db, storyboardId);

  const [first, key1, key2, last] = await Promise.all([
    framePromptService.generateSingleFrameExported(db, log, cfg, sb, scene, characterNames, model, 'first'),
    framePromptService.generateSingleFrameExported(db, log, cfg, sb, scene, characterNames, model, 'key'),
    framePromptService.generateSingleFrameExported(db, log, cfg, sb, scene, characterNames, model, 'key'),
    framePromptService.generateSingleFrameExported(db, log, cfg, sb, scene, characterNames, model, 'last'),
  ]);

  const style = cfg?.style?.default_style || '';
  const styleNote = style ? `, consistent style: ${style}` : '';
  return `Generate a 2x2 four-panel storyboard grid image (comic strip layout, clear panel borders). Each panel shows a different moment in sequence${styleNote}:
Panel 1 (top-left, first frame): ${first.prompt}
Panel 2 (top-right, key moment): ${key1.prompt}
Panel 3 (bottom-left, key moment): ${key2.prompt}
Panel 4 (bottom-right, last frame): ${last.prompt}
All panels have consistent character appearance and scene. Clear visible borders between panels. Sequential action progression.`;
}
```

**Step 2: Export `generateSingleFrame` from `framePromptService.js`**

Add to `module.exports` in `framePromptService.js`:
```js
  generateSingleFrameExported: generateSingleFrame,
```

**Step 3: Add the quad-grid branch in `processImageGeneration()`**

In `processImageGeneration`, find the `// ── Step 1: Get AI Config ──` comment and add the quad-grid handling before it:

```js
  // ── 四宫格模式：先生成4帧提示词，再拼装组合提示词 ──────────────────
  if (row.frame_type === 'quad_grid' && row.storyboard_id) {
    try {
      const quadPrompt = await buildQuadGridPrompt(db, log, cfg, row.storyboard_id, row.model);
      if (quadPrompt) {
        db.prepare('UPDATE image_generations SET prompt = ?, updated_at = ? WHERE id = ?')
          .run(quadPrompt, new Date().toISOString(), imageGenId);
        row.prompt = quadPrompt;
      }
    } catch (quadErr) {
      log.warn('[图生] 四宫格提示词生成失败，使用原始提示词', { error: quadErr.message });
    }
  }
```

This code goes before the `// ── Step 1: Get AI Config ──` comment.

**Step 4: Commit**
```bash
git add backend-node/src/services/imageService.js backend-node/src/services/framePromptService.js
git commit -m "feat: add quad-grid storyboard image generation support"
```

---

## Task 3: Quad-Grid Frontend UI (Feature 2 Frontend)

**Files:**
- Modify: `frontweb/src/views/FilmCreate.vue`

**Step 1: Add the `quadGridMode` reactive variable**

Find `const resourcePanelCollapsed = ref(false)` in the file (around line 1432) and add:
```js
const quadGridMode = ref(false)
```

**Step 2: Add the quad-grid toggle UI in the storyboard config row**

Find the storyboard config area (the `<div class="sb-config-row">` around line 511) and add this after the last `</label>`, before `</div>`:

```html
          <span class="sb-config-divider">｜</span>
          <label class="sb-config-item">
            <span class="sb-config-label">四宫格序列图</span>
            <el-switch v-model="quadGridMode" />
            <span class="sb-config-hint">生成含4帧的序列参考图</span>
          </label>
```

**Step 3: Modify the `onGenerateSbImage()` parameters**

Find the `onGenerateSbImage` function (around line 1744) and modify the `imagesAPI.create()` call:

```js
    const res = await imagesAPI.create({
      storyboard_id: sb.id,
      drama_id: dramaId.value,
      prompt: sb.image_prompt || sb.description || '',
      model: undefined,
      style: getSelectedStyle(),
      frame_type: quadGridMode.value ? 'quad_grid' : undefined,
    })
```

**Step 4: Also pass quad_grid through in batch storyboard image generation**

Find the `startBatchImageGeneration` function (around line 1527), find its `imagesAPI.create` call, and add the same:
```js
      frame_type: quadGridMode.value ? 'quad_grid' : undefined,
```

**Step 5: Commit**
```bash
git add frontweb/src/views/FilmCreate.vue
git commit -m "feat: add quad-grid mode switch to storyboard UI"
```

---

## Verification Steps

1. Restart the backend service
2. Open a drama's storyboard page
3. **Verify angles**: check a storyboard with a "high angle" setting, click Generate Storyboard Image, and see whether the AI-generated background shows a high-angle perspective
4. **Verify quad-grid**: turn on the quad-grid toggle, click a storyboard's "Generate Storyboard" button, and confirm the generated image is a 2×2 four-panel layout
5. **Verify batch**: with quad-grid mode on, click "Batch-Generate Storyboard Images" and confirm all storyboards generate quad-grid images

# Storyboard Image Quality Improvement Plan

**Goal:** Fix grid layouts, inconsistent character appearance, and inconsistent backgrounds in storyboard image generation, and plan the path for further quality improvements.

**Tech Stack:** Node.js (Express), better-sqlite3, Vue 3, Element Plus, Gemini / NanoBanana image APIs

---

## Done (2026-03-14)

### Issue 1: Scene four-view images not showing after generation

**Cause:** `imageClient.createAndGenerateImage` was designed for character images and lacked `scene_id` parameter support, so:
- The image storage path was hard-coded to `characters/` (should be `scenes/`)
- The `image_generations` table didn't record `scene_id`
- After generation, `scenes.image_url` / `local_path` were never written back

**Fix:**
- `imageClient.js`: `createAndGenerateImage` gains a `scene_id` parameter, picks the storage directory dynamically (`scenes` / `characters` / `images`), and writes back to the `scenes` table after generation
- `sceneService.js`: passes `scene_id: sceneId` when calling it

---

### Issue 2: Storyboard images still come out as a grid layout

**Cause:** The scene/character reference images passed in were 2×2 four-view composites; the image AI mimics the grid layout it sees in the reference, and the prompt had no explicit "single image output" constraint.

**Fix:**
- `imageService.js`: for single storyboard image generation, Step 2.5 records the reference-image mapping and passes the explanation through the Gemini parts structure
- `imageClient.js`: rebuilt the Gemini multimodal input structure in the correct order:
  ```
  [overall caption] → [ref 1 caption] → [ref image 1] → [ref 2 caption] → [ref image 2] → [generation instruction + main prompt]
  ```
  Instead of the old wrong order, "prompt first, images appended after"

---

### Issue 3: Inconsistent character appearance (reference-image format interference)

**Cause:** The reference images passed in were 2×2 four-view composites (headshot / front / side / back — 4 panels); the image AI struggles to extract a character's appearance accurately from a composite, and the four-panel visual format interferes with the output layout.

**Fix:**
- `imageService.js` (`splitQuadGridToImages`): INSERT now includes a `character_id` field so split character panels can be queried by ID
- `imageService.js` (Step 2 reference-image resolution): split single panels are queried first as references:
  - Scene: `quad_panel_0` (top-left panel = establishing wide shot, best represents the environment)
  - Character: `quad_panel_1` (top-right panel = front full-body, best represents the character's appearance)
  - Falls back to the four-view composite when no split panels exist
- At most 3 characters are used (to stay within the model's reference-image limit); the Gemini reference-image cap changed from 3 to 4 (1 scene + 3 characters)

---

### Issue 4: Reference-image labels misaligned with the actual image count

**Cause:** When a character has `extra_images` but no main image, `extra_images` were still pushed into refs with no matching main label, scrambling later character numbering; the `refLabels` count could exceed the number of images Gemini actually received, confusing the model.

**Fix:**
- The `extra_images` push logic moved inside the `if (primaryRef)` block, so no orphan extra labels appear when there's no main image
- `refLabels.slice(0, refs.length)` forces the counts to align
- When building Gemini parts, labels are trimmed to the actual number of images passed

---

## To Do (in priority order)

### P1: Second-pass storyboard prompt optimization

**Background:** The current storyboard descriptions (first-frame / key-frame / tail-frame prompts from the text AI) are designed as "storyboard content descriptions" — sent directly to the image AI, they lose effectiveness.

**Plan:** Add a text-AI optimization step before Step 3 in `imageService.js`:
- Input: original storyboard prompt + style + aspect ratio + reference asset name list
- Output: a prompt optimized for the image generation model (richer detail, unified style vocabulary, reference asset name mapping)
- Model: a lightweight text model (e.g. deepseek-v3), low cost
- Cache: the optimized prompt is written back to `image_generations.prompt` and reused when the same storyboard is regenerated

**Expected benefit:** richer image detail, more consistent style, clearer mapping between character names and reference images

---

### P2: Batch grid generation (multiple frames of one storyboard)

**Background:** Each frame currently calls the image API separately, so the first frame / key frames / tail frame of the same storyboard can differ in style, lighting, and tone.

**Plan:** Reuse the existing `quad_grid` / `nine_grid` infrastructure:
- When generating storyboard images, combine one storyboard's multiple frames into a grid prompt and generate the grid image in one call
- After generation, call `splitQuadGridToImages` to auto-split it into individual frames
- API calls drop from N to 1

**Expected benefit:** much better visual consistency within a storyboard, lower API cost

---

### P3: Smart reference-image filtering

**Background:** All character/scene reference images bound to a storyboard are currently passed in, but some characters/scenes may not appear in the current frame at all, adding useless noise.

**Plan:** After Step 2 parses the reference images, call the text AI to decide:
- Input: storyboard description + candidate asset list (name + summary)
- Output: the list of assets directly relevant to this frame
- Only pass reference images for relevant assets

**Expected benefit:** less interference from irrelevant reference images, better character/scene fidelity

---

### P4: Reference-image compression

**Background:** Reference images are sent with no compression, which can hit API request size limits.

**Plan:** Compress reference image buffers in `callGeminiImageApi`:
- Per-image target: ≤ 3MB (progressively lower JPEG quality)
- Total size: ≤ 10MB (compress the largest images first)
- Use `sharp` (already a project dependency)

---

### P5: Multi-agent outline generation

**Background:** Outline/script generation is currently a single AI call, with no automatic review or iterative revision.

**Plan:** Use Vercel AI SDK Tool Use for a three-agent collaboration:
- **Storyteller**: analyzes the input theme and generates storylines (stored in the `storylines` table)
- **Outliner**: generates per-episode outlines from the storylines (stored in the `outlines` table)
- **Director**: reviews outline/storyline consistency, proposes revisions, and applies them

Tool call chain: `Main Agent → Storyteller → saveStoryline → Outliner → saveOutline → Director → updateOutline`

---

### P6: Automatic storyboard generation agent (shotAgent)

**Background:** Storyboards currently need manual splitting by the user or a single AI call — there's no automated flow.

**Plan:**
- **segmentAgent**: auto-splits scene segments from the script (with mood and action descriptions)
- **shotAgent**: generates storyboard prompts from segments (shot size, angle, camera move, characters, dialogue)
- The frontend receives streaming progress updates via WebSocket

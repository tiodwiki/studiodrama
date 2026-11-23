# Changelog

All notable changes to this project are documented in this file, following [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

**Official repos:**
[![GitHub](https://img.shields.io/badge/GitHub-xuanyustudio%2FLocalMiniDrama-181717?logo=github)](https://github.com/xuanyustudio/LocalMiniDrama)
[![Gitee](https://img.shields.io/badge/Gitee-bi__shang__a%2Flocalminidrama-C71D23?logo=gitee)](https://gitee.com/bi_shang_a/localminidrama)

---

## [1.2.9] - 2026-10-16

### Added

- **In-drama assistant**: chat in the bottom-right of the drama page, production page, and canvas page to operate on the current short drama — view the project, write scripts, edit characters / scenes / storyboards, and generate images; deletion requires user confirmation. Includes a built-in short drama skill; you can also add notes in `skills/<name>/SKILL.md` in the data directory

### Changed

- **Web runtime**: this fork drops the Electron desktop shell — the app runs as a web app (see [About This Fork](../README.md#about-this-fork) in the README)

### Fixed

- **Assistant text model**: when the AI config's model field holds multiple models, only the default model is sent — the whole JSON list is no longer used as the model name

### Docs

- Root `README.md`, `docs/en.md`, `index.html`, and each sub-package README synced to **v1.2.9**
- `frontweb` / `backend-node` `package.json` and lock file top-level **version** unified to **1.2.9**

---

## [1.2.8] - 2026-07-01

### Added

- **Agnes AI support**: new `agnes` API protocol and vendor preset, supporting text (`agnes-2.0-flash`), image (`agnes-image-2.1-flash`), and video (`agnes-video-v2.0`); the AI Config page offers "One-click Agnes setup" — one key covers text / image / video
- **Canvas mode greatly enhanced**:
  - **Script node**: preview and edit the script directly on the canvas; supports AI story generation and character/scene/prop extraction
  - **Right-click menu / floating toolbar / create dialogs**: create shots, episodes, characters, scenes, and props on the canvas
  - **In-node action panels**: resource, storyboard, and media node panels improved; node status overlays show generation progress live
  - **Whole-episode generation composable**: `useCanvasEpisodeGenerate` batch-triggers character/scene/prop/storyboard-image/video generation from the canvas
  - **Canvas CRUD**: `useCanvasCrud` creates and deletes entities on the canvas, no need to switch back to the list
- **ModelArk private asset library config**: new `model_ark_asset` service type and `modelArkAssetConfigService`; the AI Config page can manage BytePlus ModelArk / Volcengine Ark private asset libraries (AK/SK signing / Bearer auth, asset group creation and management); character SD2 verification prefers Jimeng 2 character verification and falls back here when unconfigured
- **Image hosting as config**: `config.yaml`'s `image_proxy` supports custom `upload_url`, `upload_timeout_seconds` (default **180 seconds**), and `upload_max_attempts`; the upload URL and timeout are no longer hard-coded
- **More style thumbnails**: 8 new style preview images added — Chinese style, xianxia, Korean manhwa, modern romance, and more (`public/style-thumbs/`)

### Changed

- **Seedance 2.0 verification strengthened**: the character SD2 verification flow was rebuilt with ModelArk asset library integration, image-host URL cache reuse and re-upload on expiry; the `Sd2AssetManagement` config panel adds notes on auth methods, path modes, project names, etc.
- **Image-host cache validation**: `getProxyCacheValidated` probes whether a cached URL is still reachable before use; on 404 / timeout it deletes the cache entry and triggers a re-upload
- **Prompt improvements**: prompts improved in `promptI18n.js`, `framePromptService.js`, `storyGenerationService.js`, and elsewhere, improving script/storyboard generation quality
- **Task service**: new `taskService` and `/api/task` route, unifying async task status queries

### Fixed

- **Storyboard image count limit**: fixed the bug where the count limit was not applied correctly when generating storyboard images

### Docs

- Root `README.md`, `docs/en.md`, `index.html`, and each sub-package README synced to **v1.2.8**
- `frontweb` / `backend-node` `package.json` and lock file top-level **version** unified to **1.2.8**

---

## [1.2.7] - 2026-06-02

### Added

- **Tail-frame link**: a "Tail-Frame Link" button in the storyboard video area; the backend `tailFrameLinkService` uses **ffmpeg** to extract the last frame of the current shot's completed video, writes it to `image_generations`, and sets it as the **next shot's first frame** (`first_frame_image_id` / `image_url` / `local_path`) for continuity between shots
- **Separate first/last frame binding**: `storyboardFrameBinding` writes the tail frame to `last_frame_*` fields so it doesn't pollute the storyboard's main image or history; supports alias normalization for `storyboard_first` / `storyboard_last`, etc.
- **Export storyboard sheet**: one-click export of the current episode's shots as an **HTML table** (`exportStoryboardSheet`), with columns for shot number, shot size, camera move, scene/character/props, dialogue, narration, prompts, and universal segments — for review and collaboration
- **Unified generation task progress**: new `generationTaskStore` and `useGenerationTaskSync`; async tasks for characters/scenes/props/storyboard images (incl. first and tail frames)/storyboard videos/pipelines share polling, dedup, and timeout cleanup; in-progress task state is restored after a page refresh
- **Unified Universal segment multi-shot layout**: `universalOmniMultiBeatFormat`, batch storyboard generation, and "Generate / Polish Universal Prompt" share the same **Shot 1 / Shot 2…** paragraph format and `@Image1` context constraints
- **Seedance 2.0 character asset guards**: `seedance2AssetGuards` automatically marks verified `seedance2_asset` / voice references as **stale** when a character's main image changes, so videos don't reference expired assets
- **Media aspect-ratio spec**: `mediaAspectRatioSpec` unifies aspect-ratio parsing and normalization for image / video requests
- **Story generation composable**: `useStoryGeneration` extracts the "generate script from premise" flow; `scriptEpisodes` helps split multi-episode scripts

### Changed

- **Universal mode video validation**: before each "Generate / Regenerate" video, the AI config is checked for **`kling_omni`** or **`volcengine_omni` + a Seedance 2.x model**; on mismatch a dialog explains and offers **Force Continue** (falling back to scene image or storyboard main image as reference, no longer multi-image Omni)
- **Classic mode missing-image guard**: classic storyboards without a reference image show a dialog saying "Generate or upload a storyboard image first" — plain-text forced generation is no longer offered
- **Storyboard / video / import-export**: `episodeStoryboardService`, `storyboardService`, `framePromptService`, `dramaImportService` / `dramaExportService`, etc. optimized to work with Universal fields, tail frames, and prompt sanitization (`framePromptSanitize`)
- **Project structure**: the desktop shell now uses the repo's `backend-node` directly; the duplicate `desktop/backend-app-secure` copy directory was removed (desktop app removed in this fork — see the v1.2.9 note)

### Docs

- Root `README.md`, `docs/en.md`, `index.html`, and each sub-package README synced to **v1.2.7** (version badges, download link examples, latest highlights)
- `frontweb` / `backend-node` `package.json` and lock file top-level **version** unified to **1.2.7**

---

## [1.2.6] - 2026-04-12

### Docs

- Root `README.md`, `docs/en.md`, and backend/frontend READMEs synced to **v1.2.6** (version badges, example exe paths, "Latest Highlights" heading)
- `frontweb` / `backend-node` `package.json` and their `package-lock.json` top-level **version** unified to **1.2.6**

### Notes

- No new features vs **v1.2.5**; mainly bumps the **desktop installer / portable exe display and build version numbers** to **1.2.6** and aligns versions across packages in the repo

---

## [1.2.5] - 2026-04-09

### Added

- **Volcengine Ark Seedance 2.0 video**: backend `videoClient.js` supports the Ark "Universal / multi-reference image" pipeline; **AI Config → Video** can select API spec **`volcengine_omni`**, with the model set to the console endpoint (e.g. `doubao-seedance-2-0-260128`, `doubao-seedance-2-0-fast-260128`, per the console); reference images are submitted with `role: reference_image`, and Seedance **2.x** durations snap to **4–15 seconds**
- **Storyboard "Universal Mode"**: a storyboard on the production page can switch between "Classic" and "Universal Mode"; Universal Mode's middle field is a **segment description** (stored in its own field `universal_segment_text`), which can be generated from the storyboard by the text model with camera moves, angles, etc.; when generating video, if the segment description is non-empty **only that text is submitted** — the structured "video prompt" below is not appended, so it can't override the `@ImageN` layout
- **Multi-image references with `@Image1`…**: Universal Mode lists scenes, characters, props, the storyboard main image, etc. as reference images (in the same order as the UI shows; up to **9** on the Ark side); reference them in prompts with **`@Image1`**, **`@Image2`**… (add a half-width space after `@ImageN`); works with **`kling_omni`** (Kling Omni) or **`volcengine_omni`** (Volcengine Seedance 2.0, etc.)

### Docs

- Root `README.md`, `docs/en.md`, backend/frontend READMEs, and `docs/configuration.md` synced to **v1.2.5** notes (Seedance 2.0, Universal Mode, API specs)
- `frontweb` / `backend-node` `package.json` versions unified to **1.2.5**

---

## [1.2.3] - 2026-03-24

### Added

- **Storyboard narration**: storyboard generation requests support `include_narration`; the `storyboards` table gains a `narration` field; prompts require documentary-style / third-person narration copy, separate from character `dialogue`
- **Export narration SRT**: the frontend exports non-empty narration as a SubRip file, building the timeline from shot order and `duration`; the project `metadata.storyboard_include_narration` persists the checkbox state
- **Narration TTS**: the storyboard video area shows a "Narration Voiceover" button when narration text exists, reusing the existing audio synthesis endpoint

### Fixed

- **First shot (and early shots) narration permanently empty**: streaming incremental writes inserted incomplete objects first; the old logic skipped already-inserted rows in the final `saveStoryboards` and never updated them, so late-appearing fields like `narration` were never saved; now incrementally written `storyboard_number` rows are merged with an `UPDATE` from the final parsed result (`deriveStoryboardFieldsFromAi` + `updateStoryboardRowFromDerived`)
- **Missing narration**: user and system prompts gained top-priority instructions (opening narration on the first shot, non-empty for all shots, etc.) to reduce the model leaving establishing shots blank

### Changed

- **Narration UI**: text/background contrast for the narration textarea, checkbox labels, and "Export Narration SRT" button in `FilmCreate.vue` in light and dark themes; the export button is white text on purple

### Docs

- Root `README.md` and `docs/en.md` version badges and "Latest Highlights" synced to v1.2.3
- `frontweb` / `backend-node` `package.json` versions unified to 1.2.3

---

## [1.2.2] - 2026-03-17

### Added

- **Video frame continuity (continuous-frame mode)**: batch storyboard video generation gains a "Continuous-Frame Mode" toggle; when enabled, videos are generated strictly in order, and after each video completes the browser Canvas extracts its last frame, uploads it, and uses it as the next video's `first_frame_url` reference image, greatly reducing jumpiness between clips; the tooltip details supported models (kling-video, wan2.2-kf2v-flash, etc.) and the silent fallback for unsupported models
- **Novel / long-text chapter import**: the story generation area gains an "Import Novel" button; paste text or upload `.txt/.md` files; the backend auto-splits chapters by regex-detecting chapter titles, with optional AI rewriting into script format; the returned chapter list auto-fills the script editor, one chapter per episode (`novelImportService.js`)
- **Scene AI generation tooltip**: the scene AI generation button's hover tip now says "One multi-angle image (front / side / top / bottom)"; the duplicate standalone "Multi-view" button was removed
- **ffmpeg auto-extract**: on first launch the installer automatically copies the bundled `ffmpeg.exe`/`ffprobe.exe` from `resources/ffmpeg/` to the userData working directory, no manual setup needed; skips if already present and supports manual version replacement; `electron-builder-lite.json` bundles `backend-node/tools/ffmpeg` into the installer via `extraResources` (desktop installer removed in this fork — see the v1.2.9 note)

### Fixed

- **doubao / Volcengine model storyboard JSON parse failure**: fixed doubao-1-5-pro and similar models wrapping the JSON array in a `{"storyboards":[...]}` object, combined with max_tokens truncation, which defeated all repair strategies; added `extractWrappedArrayStr()` to extract the inner array candidate string when a wrapper object is detected, then run the truncation repair → jsonrepair fallback pipeline; also applies to the streaming incremental save path (`tryIncrementalSave`)
- **Duplicated content when continuing after storyboard truncation**: the continuation prompt used to carry only the last 5 storyboards, so the AI didn't know which plot points were already covered and repeated passages like a mother's care or Xue'er's apology; now the full list of generated storyboard titles (`Shot #. [Segment] Title`) is passed along with an explicit no-duplication instruction, greatly improving continuation coherence
- **Storyboard generation default max_tokens too small**: not passing max_tokens made doubao and similar models use their 4096-token default, truncating at ~12,000 characters; now `max_tokens: 16384` is passed by default; if a model returns a parameter error (HTTP 4xx mentioning max_tokens/length/token), it automatically falls back to retrying without max_tokens, with all attempts logged
- **Raw newlines inside JSON strings**: Chinese AI models output literal newline bytes (not `\n` escapes) in dialogue/description fields, causing `JSON.parse` to throw "Unterminated string"; the `safeParseAIJSON` preprocessing stage now adds a character-level state machine scan, `escapeNewlinesInStrings()`, which escapes raw `\n`/`\r`/`\t` bytes inside string values — after the fix all truncation repair strategies work

### Changed

- **Volcengine default text model**: for one-click setup and manual selection, the default text/chat model changed from doubao-1-5-pro-32k to deepseek-v3-2-251201 for more stable generation quality
- **Home page hides "Free Create" and "Asset Library" buttons**: features still in progress, temporarily commented out; routes and page code kept

---

## [1.2.1] - 2026-03-17

### Added

- **Kling AI support**: new Kling image generation protocols (kling-image / kling-omni-image) and video generation protocols (kling-video / kling-omni-video / kling-motion-control); Kling can be selected directly as a provider on the AI Config page, with Base URL / endpoints auto-filled
- **Scenes/props "Add to This Episode"**: the scene and prop library dialogs gain an "Add to This Episode" button, matching the character library experience; backend `createScene` / `create` (prop) now also saves the `image_url` and `local_path` fields so asset image URLs are stored correctly
- **Video history and main video selection**: regenerating a storyboard video keeps earlier versions, listed in a thumbnail strip below for selection; clicking a history thumbnail switches the main video and persists the choice to the storyboard record's `video_url`; when assembling, the backend prefers the user-selected version and falls back to the latest generated record
- **Dedicated reference-image field (`ref_image`)**: characters, scenes, and props each gain a `ref_image` database field for user-uploaded reference images, fully separate from the AI-generated main image (`image_url`/`local_path`); `migrate.js` migrates automatically
- **Reference-image area in edit dialogs (character/prop/scene)**: both add and edit modes show a reference-image upload area; in edit mode the saved `ref_image` is shown first, then the main image semi-transparent; uploading a new reference image and clicking save uploads and persists it to the `ref_image` field; supports a "Remove Reference Image" action
- **Extract description from a reference image**: when a reference image exists, one click calls vision AI to extract the character appearance / scene / prop description and fill the corresponding text box; `resolveEntityImageSource` prefers `ref_image` (over the main image and `extra_images`)

### Fixed

- **Wrong main video in assembled video**: `getVideoUrlForStoryboard` now prefers `storyboard.video_url` (the user-selected main video), falling back to `video_generations ORDER BY created_at DESC` — fixing assembly always using the latest generated record and ignoring the user's selected history video
- **Main video confusion after regenerating a video**: `onGenerateSbVideo` / `startBatchVideoGeneration` now clear `storyboard.video_url` and the frontend `sbSelectedVideoId` before submitting a new generation task, so assembly uses the latest record once the new video is done
- **Vision AI returns empty content (o4-mini)**: `max_tokens: 400` was too small — the reasoning model (o4-mini) exhausted its tokens during reasoning and output nothing; changed to `max_tokens: 2000`; also detects model names starting with `o` + a digit, and reasoning models now use `max_completion_tokens` instead (the two can't be passed together) and skip the `temperature` parameter (unsupported by reasoning models)
- **Vision API `system` message compatibility**: reasoning models (o1/o3/o4 series) don't recognize the `system` role, so the system prompt is now merged into the user message prefix
- **Reference image overwrote the main image after extracting a description**: fixed reference images being saved as `image_url/local_path` (overwriting the AI-generated main image); they now go into the dedicated `ref_image` field; the `putImage` route now updates the main image only when `image_url` is explicitly passed
- **Duplicate scenes on import**: project import now dedups by `location|time`, so importing the same scenes multiple times no longer accumulates duplicates

### Changed

- **Vision prompt rework**: character appearance extraction prompts now use a "character design" framing (cosplay / concept art), explicitly requiring four dimensions — hairstyle / facial features / build / clothing — ignoring the background, plus inference guidance and refusal detection (`isRefusalResponse`); scene/prop prompts optimized in sync
- **Single source of prompts**: the `EXTRACT_PROMPTS` constants are now defined and exported in one place (`aiClient.js`), referenced directly by `characterLibraryService`, `sceneService`, and `propService`, eliminating duplicated maintenance

### Docs

- README gains an "AI-Generated Results" section, showing 3 consecutive storyboard videos generated by Jimeng 1.0 to demonstrate cross-shot character consistency
- README gains 3 new UI screenshots (character management, pro storyboard parameters, scene library "Add to This Episode")
- AI provider table adds Kling AI (image + video)

---

## [1.2.0] - 2026-03-14

### Added

- **Character image prompt (`polished_prompt`)**: after character extraction, an AI-polished final image prompt is generated asynchronously and saved to the database; the edit dialog shows it, with manual editing and one-click regeneration; image generation uses it directly, no ad-hoc assembly needed
- **Prop image prompt (`prompt`)**: same as above — after prop extraction, a professional English image prompt is generated asynchronously, shown in the edit dialog, editable and regenerable
- **Scene four-view prompt (`polished_prompt`)**: after scene extraction, a complete four-view image prompt is generated asynchronously, shown in the edit dialog, consistent with the character/prop experience
- **Structured shot-angle triplets**: new `angleService.js` defines 8 horizontal directions × 4 vertical angles × 3 shot sizes = 96 combinations; the storyboard table gains `angle_h`, `angle_v`, and `angle_s` fields; the storyboard editor's single-line text input is replaced with three dropdowns (shot size / tilt / direction), with a live label beside them (e.g. "Close-up · High angle · Front")
- **Auto-link storyboard props**: storyboard AI generation now auto-extracts the prop IDs used in each shot and writes them to the `storyboard_props` table; storyboard cards show linked props, adjustable in the edit dialog
- **Storyboard segment grouping**: storyboard generation has the AI assign acts/segments (`segment_index` + `segment_title`); the frontend groups shots by segment title (e.g. "Act 1: The Encounter")
- **Character role type dropdown**: the edit-character dialog changes "Role" from a text box to a dropdown (Lead / Supporting / Minor), aligned with the AI-extracted fixed values `main/supporting/minor`; character cards show a color tag next to the name
- **Bilingual style prompts**: each of the 24 creation styles gains a `promptEn` (English) field, while `prompt` keeps the Chinese description; image/video AI calls automatically use the English version (better results), the Chinese version is for UI display; `getSelectedStylePrompt()` returns English, `getSelectedStylePromptZh()` returns Chinese
- **Storyboard image/video prompts fully in Chinese**: `generateImagePrompt` / `generateVideoPrompt` were rebuilt to output fully Chinese prompts, with Chinese labels for angles (e.g. "Close-up · High angle · Front"); video prompts also include English parenthetical notes for bilingual models
- **Unified config file**: `config.yaml` and `config.example.yaml` merged into a single `config.yaml`, simplifying config management; both the Electron build and dev environment now only depend on `config.yaml` (desktop build removed in this fork — see the v1.2.9 note)

### Changed

- **Edit dialog experience**: character, prop, and scene edit dialogs changed from a fixed 720px width to 75% of the screen; all multi-line text boxes now use `autosize` height (min 3–5 rows, growing to max 16 rows with content), so prompt boxes no longer need manual scrolling
- **Default style quality descriptions**: `config.yaml`'s `default_role_style`, `default_scene_style`, and `default_prop_style` are now style-neutral generic quality descriptors instead of preset art styles, so they don't override the style the user picks in the UI

### Fixed

- **Scene `polished_prompt` frontend polling never ends**: fixed the over-nested path caused by the Axios interceptor auto-unwrapping the `data` layer (`res?.data?.scene` → `res?.scene`); polling now correctly detects completion
- **Storyboard segments lost on refresh after generation**: `dramaService.rowToStoryboard` and `storyboardService` now also return `segment_index`, `segment_title`, `angle_h`, `angle_v`, and `angle_s`, so grouping and angle info survive a page refresh
- **Missing batch save of storyboard props**: `saveStoryboards` (the batch save path) now also writes prop links, matching `insertOneStoryboard` (the streaming one-by-one path)
- **Style switching not working**: fixed `backgroundExtractionService.js` not passing the request `style` parameter through to async `generateScenePromptOnly`; fixed `generationStyleOptions` values having been changed to long descriptions, which broke v-model matching for older projects

### Architecture

- New `angleService.js`: structured angle definitions, `toChineseLabel()`, `toPromptFragment()`, `parseFromLegacyText()` methods
- New migration files: `15_storyboard_angle_structured.sql`, `16_character_polished_prompt.sql` (auto-run by `migrate.js`)
- `characterLibraryService` gains `generateCharacterPromptOnly()`; `sceneService` gains `generateScenePromptOnly()`; `propService` gains `generatePropPromptOnly()`
- New API routes: `GET /characters/:id`, `POST /characters/:id/generate-prompt`; `GET /scenes/:id`, `POST /scenes/:id/generate-prompt`; `GET /props/:id`, `POST /props/:id/generate-prompt`

---

## [1.1.16] - 2026-03-14

### Fixed

- **Scene four-view images not showing after generation**: `createAndGenerateImage` now supports a `scene_id` parameter; the image storage directory changed from hard-coded `characters/` to dynamic selection (`scenes/` / `characters/`); on success it writes back `scenes.image_url` / `scenes.local_path` automatically
- **Storyboard images still coming out as a grid layout**: fixed the Gemini multimodal input structure — reference-image captions and image data now strictly alternate (`[caption] → [image] → [caption] → [image] → [generation instruction]`), the wrong `systemInstruction` field was removed, and the generation instruction explicitly requires a single image output
- **Character reference images interfering with storyboard layout**: split single panels are now preferred as references (scenes use `quad_panel_0` for the wide shot, characters use `quad_panel_1` for the front full-body); falls back to the four-view composite when no split panels exist
- **Split character panels not queryable by ID**: `splitQuadGridToImages` INSERT now includes the `character_id` field so panel images link to their character
- **Reference-image labels misaligned with image count**: the `extra_images` push logic moved into the main-image-exists branch, `refLabels` is force-trimmed to `refs.length`, and Gemini parts are built in sync

### Architecture

- `imageClient.js`: `callGeminiImageApi` rebuilt the multimodal parts construction; `MAX_GEMINI_REF_IMAGES` raised from 3 to 4 (1 scene reference image + up to 3 character reference images); `createAndGenerateImage` supports `scene_id` and writes back to the `scenes` table
- `imageService.js`: `splitQuadGridToImages` INSERT adds `character_id`; Step 2 reference-image resolution prefers split panels; removed the redundant Step 2.5 `CRITICAL OUTPUT REQUIREMENT` text injection; `callImageApi` now receives `system_prompt` (with the reference-image label mapping)
- `sceneService.js`: `createAndGenerateImage` calls now pass `scene_id`

---

## [1.1.15] - 2026-02-28

### Added

- **Multi-episode script generation**: the story generation area gains an "Episode Count" dropdown (1 / 2 / 3 / 4 / 5 / 6 episodes, default 1); the AI outputs a continuous script for that many episodes in one go; the response is a uniform JSON array, each episode with `episode` (number), `title`, and `content` (~800 characters of body text), with coherent plot across episodes and cliffhanger endings; the frontend auto-saves all episodes to the project and selects episode 1 by default
- **Label improvements**: in the story generation area, "Style" became "Story Style" and "Type" became "Script Type" — clearer wording
- **Concurrent AI generation (images & videos)**: "AI Config → Generation Settings" gains "Image concurrency" and "Video concurrency" options (default 3 each; 1/2/3/5/8/10 or custom); the one-click pipeline (character images → scene images → storyboard images → storyboard videos) and "Complete & Generate" now run via `runConcurrently()` instead of waiting serially
- **Live task progress**: while the pipeline runs, the bottom status bar shows labels for all currently running concurrent tasks (e.g. "Storyboard Image #3", "Character Image #1"), with a pulsing animation
- **Visual style picker (`StylePickerButton`)**: the one-click video generation "Generation Style" upgraded from a plain dropdown to an image+text picker dialog; each style shows a thumbnail (local `public/style-thumbs/`) with a gradient swatch fallback, browsable by category and searchable by name; the dialog is `90vw` (max 1100px) to preview more styles at once
- **Stronger AI JSON output**: storyboard generation, character extraction, scene extraction, and prop extraction now all enable `json_mode: true` (sending `response_format: { type: "json_object" }` to compatible models), reducing invalid JSON output at the model level
- **jsonrepair auto-fix**: `safeParseAIJSON` integrates the `jsonrepair` library as a fallback repair strategy, automatically fixing common AI malformed JSON — unquoted string values, bracket contents, trailing commas, etc.; repairs log a WARN with the repair strategy, number of salvaged entries, original length, etc., to help track breakage rates
- **`min_max_tokens` mechanism**: `aiClient.generateText` gains a `min_max_tokens` parameter so callers can declare a minimum token need; if the user's AI config `settings.max_tokens` is below it, it's auto-raised with a WARN log, so long outputs like multi-episode scripts aren't truncated
- **Persistent global settings**: the backend adds a `global_settings` table and `settingsService` (`getGlobalSetting` / `setGlobalSetting`), exposing `GET/PUT /settings/generation` to persist global generation settings like concurrency
- **AI config endpoint preview**: after picking a vendor/protocol in the AI config dialog, the actual request URLs are shown automatically (image submit URL, video submit URL) to help verify the config; Google Gemini's endpoint-joining rules are handled specially

### Fixed

- **Vendor-locked `api_protocol` lost**: `applyVendorLock`'s `INSERT` statement now includes the `api_protocol` field, fixing video API protocol routing errors in the vendor-locked packaged exe (e.g. Vidu returning `images is required`)
- **Imported configs lost `api_protocol`**: the `aiAPI.create` call in `importConfigs` now includes `api_protocol`, fixing the protocol field being lost after importing old configs
- **Packaged exe storyboard images `fetch failed`**: image downloading in `uploadService.js` switched from Node.js native `fetch` to a custom `downloadBufferViaNodeHttp` (`http`/`https` modules), with 3 retries, 30s timeout, automatic redirect following, and a `User-Agent` — fixing network compatibility in the Electron packaged environment (desktop app removed in this fork — see the v1.2.9 note)
- **`no such table: storyboard_characters` warning**: `migrate.js` now adds `CREATE TABLE IF NOT EXISTS storyboard_characters`, removing the database error during nine-grid prompt generation
- **Endpoint preview URL duplicated `/v1`**: the OpenAI image endpoint and MiniMax video endpoint preview URLs no longer append `/v1` twice

### Architecture

- **Backend**: `safeJson.js` imports the `jsonrepair` package; `migrate.js` adds the `storyboard_characters` and `global_settings` tables; `settingsService.js` adds global KV setting read/write; `routes/settings.js` exposes the concurrency API; `routes/index.js` registers the new routes and passes `db` to `settingsRoutes`; `storyGenerationService.js` rewritten to multi-episode JSON array mode; `aiClient.js` supports `min_max_tokens`; storyboard/character/background/prop services all enable `json_mode`
- **Frontend**: new `StylePickerButton.vue` visual style picker component; `FilmCreate.vue` gains the `runConcurrently()` concurrency helper, the `pipelineActiveTasks` task progress set, `storyEpisodeCount` episode control, and multi-episode `onGenerateStory` logic; `AIConfigContent.vue` gains a "Generation Settings" tab (image/video concurrency) and an endpoint preview panel; `api/prompts.js` gains `generationSettingsAPI`; `public/style-thumbs/` gains 30 local style thumbnails

---

## [1.1.14] - 2026-02-28

### Added

- **Official repo links**: `README.md`, `backend-node/README.md`, and `CHANGELOG.md` all gain GitHub and Gitee official repo badge links, so users can file Issues or PRs directly
- **Docs standardization**: `backend-node/README.md` gains an official repo note and Issue guidance at the top

---

## [1.1.13] - 2026-03-09

### Added

- **Storyboard camera angle perspective fix**: `framePromptService.js` gains `expandAngleDescription()`, which translates a storyboard's `angle` field (eye-level / low / high / side / back) into a full camera perspective description injected into the image prompt context, so AI-generated background perspectives match the shot angle
- **Quad-grid sequence image mode (backend split)**: the storyboard config area gains a global "Quad-Grid Sequence" toggle. When enabled:
  - When generating a storyboard image, `frame_type: 'quad_grid'` is passed; the backend generates 4 frame prompts in parallel (first frame / 2 key frames / tail frame) and assembles them into a 2×2 quadrant-layout prompt for a single image API call
  - After the image is saved locally, the backend uses `sharp` to split it into 4 sub-images (top-left / top-right / bottom-left / bottom-right), each with a position label overlaid in its top-left corner, stored as separate `image_generation` records (`frame_type = quad_panel_0~3`)
  - The 4 sub-images behave exactly like normal generated images — click thumbnails to switch the main image, regeneration auto-updates them, history is kept
  - The main image choice is persisted to `storyboard.image_url / local_path` and restored from the backend automatically after a refresh

### Fixed

- **Storyboard main image restored after refresh**: `dramaService.rowToStoryboard()` and `storyboardService.getStoryboardById()` now also return `image_url`, `local_path`, and `main_panel_idx`, so the frontend `restoreSelectionsFromBackend()` can correctly restore the main image selection from backend data
- **Quad-grid regeneration shows no change**: after removing the frontend Canvas split logic, regenerating triggers a fresh backend split, no longer affected by the old in-memory cache
- **Quad-grid image white borders**: the prompt now says "NO borders of any color (black, white, gray), panels must be seamlessly adjacent with no gaps", eliminating borders of any color

### Architecture

- **Backend**: `imageService.js` gains `splitQuadGridToImages()` (depends on `sharp`), auto-triggered at Step 7; `buildQuadGridPrompt()` assembles the quad-grid prompt; the `storyboards` table gains `image_url`, `local_path`, and `main_panel_idx` columns (auto-migrated by migrate.js)
- **Frontend**: removed all Canvas splitting code (`sbQuadPanels`, `splitImageIntoQuadrants`, `triggerSplitQuadGrid`, `_persistPanelToBackend`, ~120 lines); quad-grid sub-images now fully reuse the normal single-image display and selection flow; the thumbnail strip auto-shows position labels for `quad_panel_*` images

---

## [1.1.11] - 2026-03-06

### Added

- **Batch-generate storyboard images / batch-generate storyboard videos**: two new right-aligned batch buttons next to "Regenerate Storyboards" generate images for all shots missing images and videos for all shots missing videos in one click, with live progress, error logs, and stop-anytime
- **Character/scene affected-storyboards panel**: character and scene cards gain an "Affected storyboards: #XX #ZZ" tag row below the description plus a "↻ Regenerate Storyboard Images" button, which batch-regenerates all storyboard images linked to that asset, with a confirmation dialog and live progress
- **Independent spinners for concurrent AI generation**: clicking "AI Generate" or "Regenerate" on multiple characters/props/scenes at once keeps each button spinning independently (implemented by changing `ref(null)` to `reactive(new Set())`)
- **Prompt management dynamic sync**: `promptOverrides.js`'s `default_body` and `locked_suffix` are now read dynamically from `promptI18n.js`, with new `getDefaultPromptBody(key)` and `getLockedSuffix(key)` exports, so the UI text and runtime prompts always match — no more dual maintenance
- **Unified userData path**: `desktop/main.js` pins the user data directory to `localminidrama-desktop` for both dev mode and the packaged exe, and auto-migrates data from the old `LocalMiniDrama` path on first run, fully fixing data loss when switching between dev and release (desktop app removed in this fork — see the v1.2.9 note)

### Fixed

- **Manually selected characters not included in storyboard generation**: `onStoryboardCharacterChange` / `onStoryboardSceneChange` in `FilmCreate.vue` were empty, so manually multi-selecting characters or switching scenes on a storyboard card never persisted to the backend. They now call `storyboardsAPI.update`, so storyboard generation uses the user's manual choices
- **Prop/character reference images not working**: fixed the `isLocalhost` check in `imageClient.js`'s `resolveImageRef` so it also detects whether the URL string itself contains `localhost/127.0.0.1`; fixed `imageService.js` not reading the `extra_images` field when building the storyboard reference-image list
- **Storyboard count control improved**: when the user specifies a shot count, a HIGHEST PRIORITY count-constraint override is dynamically appended to the end of the system prompt, preventing the system prompt's "match the count of independent actions" rule from conflicting with the user's count
- **Character count mismatch with storyboard actions**: strengthened `character_constraint`, `getStoryboardUserPromptSuffix`, and the system prompts in `promptI18n.js` to require the `characters` array to list only characters with actual described behavior in the shot's `action/dialogue`, with the count matching the people appearing in the action description

### Architecture

- `promptI18n.js` gains `getDefaultPromptBody(key)` / `getLockedSuffix(key)` exports as the single source of default prompt content
- `promptOverrides.js` slimmed down to only prompt metadata (key / label / description), removing all redundant content copies

---

## [1.1.10] - 2026-03-05

### Added

- **Google Gemini image generation**: new `callGeminiImageApi` using the `generateContent` endpoint, supporting `gemini-2.5-flash-image`, `gemini-3.1-flash-image-preview`, `gemini-3-pro-image-preview`, and more
- **Google Gemini (Veo) video generation**: new `callGeminiVideoApi`, supporting `veo-3.1-generate-preview`, `veo-3.0-generate-preview`, `veo-3.0-fast-generate-preview`, and more, with async task polling
- **Gemini reference images (image-host approach)**: when generating storyboard images, reference images are first uploaded to a relay image host to get a public URL, then passed to Gemini via `fileData.fileUri` — fully fixing the 503 out-of-memory errors caused by `inlineData` base64
- **Image-host upload cache**: new `image_proxy_cache` table mapping local image paths to image-host URLs one-to-one; the same image is uploaded only once, and cache hits skip the upload (see `migrations/12_image_proxy_cache.sql`)
- **API spec field**: the database gains an `api_protocol` column (`migrations/11_add_api_protocol.sql`); each AI config can explicitly specify its API type (`openai` / `volcengine` / `dashscope` / `gemini` / `nano_banana`), taking priority over vendor auto-detection and fixing custom relay configs hitting the wrong API
- **AI Config page "API Spec" field**: a dropdown appears for custom vendors to pick the API type; preset vendors auto-fill it
- **Gemini as a storyboard image provider**: on the AI Config page, the storyboard image (`storyboard_image`) service type gains Gemini model options
- **Gemini as a video provider**: on the AI Config page, the video (`video`) service type gains Google Gemini (Veo) model options
- **Image/video style expansion**: style options in `DramaDetail.vue`, `FilmCreate.vue`, and `FilmList.vue` expanded from 8 to 29, grouped with `el-option-group` into six categories: realistic, anime, Chinese style, painting, fantasy, and digital
- **New 3:4 portrait ratio**: the aspect-ratio options gain "3:4 Portrait"
- **Storyboard generation count limit raised**: the frontend `storyboardCount` maximum raised from 50 to 200
- **Full-pipeline generation logs**: every step of image generation (receive request → parse reference images → upload to image host → Gemini API → save image) prints timed structured logs, making it easy to find time bottlenecks
- **Adaptive `max_tokens` cap**: `aiClient.generateText` reads the AI config's `settings.max_tokens` as the cap; caller values above it are auto-truncated with a warning, avoiding 400 errors from differing model limits

### Fixed

- **Fixed Gemini `MALFORMED_FUNCTION_CALL` error**: in the `generateContent` request body, `aspectRatio` / `numberOfImages` must sit directly at the top level of `generationConfig`, not nested under `imageGenerationConfig` (that field belongs to the standalone Imagen API); nesting breaks the model's internal `google:image_gen` tool call
- **Fixed storyboard generation `max_tokens` overflow 400 error**: removed the hard-coded `32768` in `episodeStoryboardService.js`; the AI config's `settings.max_tokens` now controls it, or the model default applies
- **Fixed silent storyboard generation failure**: `onGenerateStoryboard` polling timeout extended from 6 to 15 minutes; `pollRes.status` is now correctly checked so the success message only shows on `completed`; timeout/failure give a clear message
- **Fixed vague HTTP 500 error messages**: the `request.js` Axios interceptor now writes the backend's specific error message back into `error.message`, removing the vague "Request failed with status code 500"
- **Image-host upload retries**: `uploadToImageProxy` auto-retries up to 3 times on upload failure, logging the attempt number and duration each time

### Architecture

- Confirmed `desktop/backend-app` is auto-generated at build time by `copy-backend.js` from `backend-node`, so no manual sync is needed — only `backend-node` needs day-to-day maintenance (desktop app removed in this fork — see the v1.2.9 note)

---

## [1.1.9] - 2026-02-xx

### Added

- **Vendor lock mode**: `config.yaml` gains a `vendor_lock` option; when enabled, the specified vendor's config is forced — users can only change the API key and default model, not add or delete configs; the packaged exe syncs the lock policy on every launch (desktop app removed in this fork — see the v1.2.9 note)
- **Full-page UI refresh**: all four pages (home / drama management / production / AI config) upgraded to an aurora gradient background + frosted-glass header + glassmorphism cards; the header is now `sticky`
- **Two-line brand logo**: the top-left now shows a two-line "LocalMiniDrama" logo in purple gradient text
- **Breadcrumb navigation**: the drama management and production page headers gain a `›` separator + project name tag; the back button moved to the right of the project name
- **NanoBanana image provider**: NanoBanana added as a standalone image provider, supporting nano-banana-2 / nano-banana-pro / nano-banana
- **AI config export / import**: one-click export of all AI configs as a JSON file; import directly when switching machines or sharing with a team
- **Configurable endpoint fields**: image, storyboard, and video type configs can each manually set "submit endpoint" and "query endpoint"

### Fixed

- **Character extraction improved**: removed the wrong fixed count limit — now extracts all named characters in the script; dropped the unused `personality` field, strengthened Chinese-output constraints, ~40% faster
- **Storyboard truncation fix**: `max_tokens` raised from 8192 to 32768, plus a new `repairTruncatedJsonArray` smart repair for truncated JSON
- **Storyboard reference images improved**: character and scene reference images now prefer reading local files and converting them to Base64 for the image API
- **doubao-seedream parameter fix**: the reference-image field name corrected from `imageUrls` to the official `image`, the `n` parameter auto-removed, and watermark disabled

---

## [1.1.8] - 2026-02-xx

### Added

- **Advanced prompt settings**: the AI Config page gains an "Advanced Settings (Prompts)" tab supporting customization of 9 core prompts, effective immediately; the JSON output format section is lock-protected; one-click restore to defaults anytime
- **Custom AI vendor option**: a "Custom" option added at the bottom of the vendor dropdown

### Fixed

- **Multiple UI/UX improvements**: aurora gradient background, glassmorphism cards, two-line logo; DramaDetail / FilmCreate / AiConfig page styles unified
- **Persistent prompts**: custom prompts are stored persistently in SQLite (the `prompt_overrides` table), with an in-memory backend cache for fast reads

---

## [1.1.6] - 2026-01-xx

### Added

- **Project export/import**: pack a whole project as a ZIP (images, videos, text, config) — switch machines or share with one file
- **Aspect ratio setting**: pick a ratio when creating a project (16:9 / 9:16 / 1:1 / 4:3, etc.); all later generation adapts automatically
- **More video parameters**: video generation supports `resolution`, `seed`, `camera_fixed`, `watermark`, and more
- **Video merge progress display**: the frontend shows live merge progress while assembling a full episode video

### Fixed

- **Watermark removed from image generation**: Volcengine image generation now passes `watermark: false` by default
- **Export ZIP fix**: fixed exported files being only 9 bytes
- **Import data linking fix**: import now correctly creates `episode_characters`, fixing characters/scenes/props being invisible after import

---

## [1.1.4] - 2026-01-xx

### Added

- **Drama management page**: a new standalone drama management page (`/drama/:id`) unifying drama info, the drama's asset library, and the episode list
- **Library layering**: the per-drama asset library (filtered by drama) is strictly isolated from the global asset library
- **Asset library import**: one-click import of characters/scenes/props from the global asset library on the drama management page
- **Light/dark theme toggle**: dark and light modes with persisted preference

---

## [1.1.x] - Early Versions

- One-click generation pipeline: auto-skips existing content, auto-retries failures up to 3 times
- Live progress display: the pipeline shows steps and error logs in real time
- Video/image prompt editing: each storyboard's prompts can be viewed and edited individually
- AI config improvements: connection testing for multiple providers

---

## [1.0.x] - 2026-01-xx

- Project kickoff and base architecture (Vue 3 + Node.js + Electron)
- Script generation, character/scene/prop extraction
- Core storyboard and image/video generation flows
- SQLite data persistence
- Windows exe packaging

# In-Process Mastra Short-Drama Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use conversation inside the existing desktop app to operate on the current short drama: write scripts, edit characters/scenes/storyboards, generate images, read skills — with confirmation required before deletion.

**Architecture:** The Electron 44 main process keeps `require`ing the existing CommonJS backend. Mastra lives in `.mjs` files, loaded with `import()` before `listen`. Tools call existing services directly; drama and episode ids come only from the request context. The frontend uses its own SSE and doesn't mount Mastra's full HTTP stack.

**Tech Stack:** Electron 44, electron-builder 27, Express, Vue 3, `@mastra/core`, `@mastra/memory`, `@mastra/libsql`, better-sqlite3, Node built-in tests.

**Spec:** `docs/superpowers/specs/2026-10-16-mastra-agent-design.md`

This is not split into multiple plans. The spec's implementation order is a single delivery line: after Task 1 the existing app still runs, and later tasks all build on the same context interfaces.

## Global Constraints

- Electron `^44.0.0`, electron-builder `^27.0.0`. The installer stays Windows x64 nsis and portable — no ia32 added.
- The backend stays CommonJS. Mastra only appears in `backend-node/src/mastra/*.mjs`, loaded via `import()`.
- Only add `/api/v1/agent/chat`, `/approve`, `/decline`, `/history`. Don't mount Mastra's `/api`.
- Tools only operate on the drama in context. Drama and episode ids in model parameters are ignored.
- `delete_item` has `requireApproval` true. Deleting something outside the current drama shows no card — it's rejected directly.
- The text model is the config with `service_type = text`, `is_default = 1`, not deleted and enabled; with multiple rows, the first by `priority` descending, `id` ascending. `url` is `base_url` with trailing slashes removed — no `endpoint` or `/chat/completions` appended; `api` is `chat`.
- Image generation goes through the existing image service; tool parameters don't accept `provider` or `apiKey`.
- The built-in skill is at `backend-node/skills/short-drama/SKILL.md`. User skills live in `data/skills/<directory-name>/SKILL.md`. Don't put `openclaw-skill/` into the Agent.
- One thread per drama, with `threadId` and `resourceId` both `drama-<id>`. The memory file is `data/agent.db`.
- If the assistant fails to initialize, only the assistant endpoints return 503 `Assistant not ready`; `/health` and other routes stay available.
- Out of scope: video, assembly, import/export, props, creating or deleting whole dramas.
- Success results contain only `ok`, `summary`, plus the needed `id`, `name`, `taskId`, `imageUrl`, `localPath`. Failures are `{ ok: false, error }`, with the error in Chinese and no stack trace.

## File Structure

| File | Responsibility |
|------|------|
| `desktop/package.json` | Electron 44, builder 27, the same Mastra dependencies as the backend, `asarUnpack` if needed |
| `desktop/scripts/copy-backend.js` | Copy `skills/` into `backend-app` |
| `desktop/main.js` | `await initAgent` before `listen` |
| `backend-node/package.json` | Mastra dependencies |
| `backend-node/src/server.js` | The dev server also does `await initAgent` |
| `backend-node/src/response.js` | `serviceUnavailable` → 503 |
| `backend-node/src/routes/index.js` | Register the four assistant routes |
| `backend-node/src/routes/agent.js` | HTTP and SSE |
| `backend-node/src/mastra/context.mjs` | Drama/episode parsing, ownership, chat body validation |
| `backend-node/src/mastra/model.mjs` | Default text model |
| `backend-node/src/mastra/skills.mjs` | Built-in + user directories |
| `backend-node/src/mastra/tools.mjs` | The 12 tools' execute functions and `deleteItemSpec` |
| `backend-node/src/mastra/sse.mjs` | Mastra chunks → the spec's SSE events |
| `backend-node/src/mastra/index.mjs` | Agent, Memory, `initAgent`, streaming chat, approvals, history |
| `backend-node/skills/short-drama/SKILL.md` | Built-in guidance |
| `backend-node/test/helpers/agentTestDb.js` | In-memory DB and fixed seeds for two dramas |
| `backend-node/test/agent-context.test.js` | Ownership and episode selection |
| `backend-node/test/agent-model-skills.test.js` | Model URL and skill skipping |
| `backend-node/test/agent-tools.test.js` | Tool behavior |
| `backend-node/test/agent-routes.test.js` | 400 / 503 / SSE / approval ownership |
| `frontweb/src/stores/agentContext.js` | Current episode id |
| `frontweb/src/utils/agentStream.js` | Parse one SSE data line |
| `frontweb/src/api/agent.js` | The four requests |
| `frontweb/src/components/AgentDrawer.vue` | Drawer |
| `frontweb/test/agentStream.test.js` | SSE parsing |

## Review Focus

These five kinds of input are the most likely to damage user data or send requests to the wrong address. Each has a matching test case, written in the task that owns that code.

1. If saving one episode's script goes through `saveEpisodes`, the drama's other episodes get soft-deleted. Expected: only the target episode is updated; the other episodes' `deleted_at` stays empty. Test case in Task 4.
2. If adding a character to this episode goes through `saveCharacters` with `episode_id`, the episode's existing character links get wiped. Expected: the existing links remain, and the new character is added via `INSERT OR IGNORE`. Test case in Task 5.
3. The model tries to delete a character from another drama. Expected: no approval card appears, it's rejected immediately, and the character remains. Test case in Task 7.
4. The text config's `base_url` is already `https://example.test/v1` and `endpoint` is `/chat/completions`. Expected: the model `url` is still `https://example.test/v1`. Test case in Task 3.
5. A drama has two episodes and the request carries no `episodeId`. Expected: tools that need an episode return `Please specify which episode`, with no database writes. Test case in Task 4.

## Interfaces

Later tasks only use the names and shapes defined here.

```js
// context.mjs
export function dramaThreadId(dramaId) // => `drama-${Number(dramaId)}`
export function resolveEpisode(db, dramaId, episodeId)
// { ok: true, episodeId: number | null } | { ok: false, error: 'Project not found' | 'This episode does not belong to the current drama' | 'Please specify which episode' | 'This drama has no episodes yet' }
// When episodeId is empty and the drama has only one episode, return that episode. Reads that don't need an episode can then check episodeId === null.
export function assertOwned(db, dramaId, type, id)
// type: 'character' | 'scene' | 'storyboard' | 'task'
// { ok: true, label: string } | { ok: false, error: string }
export function validateChatBody(db, body)
// When episodeId is not passed, it's ok with episodeId null. When passed, it must belong to the drama.
// { ok: true, dramaId, episodeId: number | null } | { ok: false, status: 400, message }

// model.mjs
export function resolveTextModel(db)
// { ok: true, model: { id, url, apiKey, api: 'chat' } }
// | { ok: false, error: 'Please add a text model in the AI settings first' | 'The text model base_url or model name is empty' }

// skills.mjs
export function listSkillDirectories({ builtinDir, userSkillsDir, log, validate })
// validate(markdown) => { valid: boolean }
// Returns the absolute paths of directories that pass validation. Invalid files are skipped with a log.warn.

// tools.mjs — the success/failure shape of each execute is in Global Constraints
export function executeGetCurrentProject(db, dramaId, episodeId)
export function executeSaveEpisodeScript(db, dramaId, episodeId, input)
// input: { title?: string, scriptContent: string, description?: string }
export function executeUpdateCharacter(db, log, dramaId, episodeId, input)
// input: { id?: number, name: string, role?: string, appearance?: string, personality?: string, description?: string }
export function executeUpdateScene(db, log, dramaId, episodeId, input)
// input: { id?: number, location: string, time?: string, prompt?: string }
export function executeUpdateStoryboard(db, log, dramaId, input)
// input: { id: number, dialogue?: string, action?: string, description?: string, imagePrompt?: string }
export function executeGenerateStory(db, log, dramaId, deps)
export function executeGenerateCharacters(db, cfg, log, dramaId, episodeId, deps)
export function executeGenerateScenes(db, cfg, log, dramaId, episodeId, deps)
export function executeGenerateStoryboards(db, log, dramaId, episodeId, input, deps)
// input: { storyboardCount?: number }
export async function executeGenerateImage(db, log, cfg, dramaId, input, deps)
// input: { type: 'character' | 'scene' | 'storyboard', id: number, view?: 'single' | 'four', prompt?: string }
export function executeGetTask(db, dramaId, input) // input: { taskId: string }
export function executeDeleteItem(db, log, dramaId, input) // input: { type, id }
export const deleteItemSpec // { id: 'delete_item', requireApproval: true }

// sse.mjs
export function toAgentSseEvent(chunk)
// Recognize chunks of type text-delta, tool-call, tool-result, tool-call-approval and map them to the spec's events.
// Other types return null.

// index.mjs
export async function initAgent({ db, log })
export function isAgentReady()
export async function streamChat({ dramaId, episodeId, message, writeEvent })
export async function resumeApproval({ dramaId, runId, toolCallId, approved, writeEvent })
export async function getHistory(dramaId)

// response.js
serviceUnavailable(res, message) // 503 SERVICE_UNAVAILABLE

// routes/agent.js
createAgentHandlers(db, log, runtime) // runtime defaults to { isAgentReady, streamChat, resumeApproval, getHistory }
```

When `runtime` is omitted, it reads the exports of `index.mjs`. Tests pass a fake `runtime`.

The seed DB `createAgentTestDb()` / `seedTwoDramas(db)` returns:

```js
{
  dramaA: 1, episodeA1: 1, episodeA2: 2,
  dramaB: 2, episodeB1: 3,
  characterA: 1, characterB: 2,
  sceneA: 1, sceneB: 2,
  storyboardA: 1, storyboardB: 2,
  taskA: 'task-a', taskB: 'task-b'
}
```

`taskA.resource_id` is `'1'` (drama A). Insert another `taskEpisode` with id `task-ep` and `resource_id` `'1'` (episode A1). Drama B's task id is `task-b` with `resource_id` `'2'`.

---

### Task 1: Upgrade Electron

**Files:**
- Modify: `desktop/package.json`

**Interfaces:**
- Consumes: none
- Produces: Electron main-process Node major version ≥ 22, with `better-sqlite3` and `sharp` loadable in that Electron

- [ ] **Step 1: Change versions**

Change `devDependencies.electron` in `desktop/package.json` to `^44.0.0` and `devDependencies.electron-builder` to `^27.0.0`. Keep `build.win.target` as `["nsis", "portable"]`; don't add ia32.

- [ ] **Step 2: Install and verify the runtime**

Run `npm install` in `desktop/` with the system Node 22. The install script copies the backend and rebuilds native modules against the Electron ABI.

Run: `npx electron -e "const [major]=process.versions.node.split('.').map(Number); if(major<22) process.exit(2); require('better-sqlite3'); require('sharp'); console.log(process.versions.electron); console.log(process.versions.node)"`

Expected: exit code 0. The first line starts with `44.`, the second line's major version is ≥ 22.

- [ ] **Step 3: Commit**

```bash
git add desktop/package.json desktop/package-lock.json
git commit -m "chore: upgrade Electron to 44 for Mastra"
```

### Task 2: Drama Context

**Files:**
- Create: `backend-node/src/mastra/context.mjs`
- Create: `backend-node/test/helpers/agentTestDb.js`
- Test: `backend-node/test/agent-context.test.js`

**Interfaces:**
- Consumes: none
- Produces: `dramaThreadId`, `resolveEpisode`, `assertOwned`, `validateChatBody`, `createAgentTestDb`, `seedTwoDramas`

- [ ] **Step 1: Write failing tests**

`agent-context.test.js` loads `context.mjs` with dynamic `import()`. Assertions:

- `dramaThreadId(3) === 'drama-3'`
- When drama A is called without `episodeId`, `resolveEpisode`'s `error === 'Please specify which episode'`, and `characters` still has B's row with `deleted_at` empty
- When drama B is called without `episodeId`, `episodeId === episodeB1`
- When drama A is passed `episodeB1`, `error === 'This episode does not belong to the current drama'`, and `characters` still has B's row with `deleted_at` empty
- `assertOwned(db, dramaA, 'character', characterB).ok === false`, and B's `deleted_at` in `characters` is still empty
- `assertOwned(db, dramaA, 'task', 'task-ep').ok === true`
- `assertOwned(db, dramaA, 'task', 'task-b').ok === false`
- `validateChatBody(db, { message: 'hi', dramaId: 99 })` has `message === 'Project not found'`
- `validateChatBody(db, { message: 'hi', dramaId: dramaA })` is ok with `episodeId === null`
- `validateChatBody(db, { message: 'hi', dramaId: dramaA, episodeId: episodeB1 }).message === 'This episode does not belong to the current drama'`

The in-memory DB must at least have `dramas(id, title, deleted_at)`, `episodes(id, drama_id, episode_number, title, script_content, description, deleted_at)`, `characters(id, drama_id, name, deleted_at)`, `scenes(id, drama_id, location, deleted_at)`, `storyboards(id, episode_id, storyboard_number, description, deleted_at)`, `async_tasks(id, resource_id, deleted_at)`.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-context.test.js` (working directory `backend-node`)

Expected: FAIL — `context.mjs` or its exports are missing.

- [ ] **Step 3: Implement `context.mjs` and the seed DB**

For `assertOwned`'s `label`: characters use `name`, scenes use `location`, storyboards use `String(storyboard_number)`, tasks use the task `type`; when a task has no type, the label uses `taskId`. Task ownership: `resource_id` equals the drama id, or equals an undeleted episode id in that drama.

`validateChatBody` requires `message` to be a non-empty string and `dramaId` a positive integer. When `episodeId` is not passed, it returns ok with `episodeId` null — it doesn't reject the whole conversation just because there are multiple episodes. When `episodeId` is passed, it must belong to the drama, otherwise the message is `This episode does not belong to the current drama`.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-context.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/context.mjs backend-node/test/helpers/agentTestDb.js backend-node/test/agent-context.test.js
git commit -m "feat: resolve the current drama for agent tools"
```

### Task 3: Text Model & Skill Directories

**Files:**
- Create: `backend-node/src/mastra/model.mjs`
- Create: `backend-node/src/mastra/skills.mjs`
- Test: `backend-node/test/agent-model-skills.test.js`

**Interfaces:**
- Consumes: none
- Produces: `resolveTextModel`, `listSkillDirectories`

- [ ] **Step 1: Write failing tests**

Build `ai_service_configs(id, service_type, base_url, api_key, model, priority, is_default, is_active, deleted_at, endpoint)` in the in-memory DB.

Assertions:

- With no rows, `error === 'Please add a text model in AI Config first'`
- Two rows with `is_default = 1`: id 2 has `priority` 1, id 1 has `priority` 5. The result `id === 'custom/from-priority'`, from the priority 5 row
- The selected row has `base_url` `https://example.test/v1/`, `endpoint` `/chat/completions`, `model` `qwen-plus`, `api_key` `sk-test`. The result has `url === 'https://example.test/v1'`, `api === 'chat'`, `apiKey === 'sk-test'`, `id === 'custom/qwen-plus'`. The result object has no `endpoint`
- When `base_url` is empty, `error === 'The text model's base_url or model name is empty'`
- Rows with `is_active = 0` or a non-empty `deleted_at` don't participate in selection
- A temp directory with one valid skill and one skill whose `validate` returns `{ valid: false }`. The returned array contains only the valid directory. `log.warn` is called once

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-model-skills.test.js`

Expected: FAIL

- [ ] **Step 3: Implement both modules**

`listSkillDirectories` only collects `SKILL.md` from direct subdirectories. If `builtinDir` itself contains a `SKILL.md`, it counts as one too. When `validate` throws, treat it as invalid and `warn` — don't rethrow.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-model-skills.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/model.mjs backend-node/src/mastra/skills.mjs backend-node/test/agent-model-skills.test.js
git commit -m "feat: resolve the agent text model and skill folders"
```

### Task 4: Read Project & Save Script

**Files:**
- Create: `backend-node/src/mastra/tools.mjs`
- Test: `backend-node/test/agent-tools.test.js`

**Interfaces:**
- Consumes: `resolveEpisode`, `seedTwoDramas`
- Produces: `executeGetCurrentProject`, `executeSaveEpisodeScript`

- [ ] **Step 1: Write failing tests**

Write 12001 characters into seed episode A1. `executeGetCurrentProject(db, dramaA, episodeA1)`:

- `project.script` is 12000 characters long, `project.scriptTruncated === true`
- `project.episodes` contains A1 and A2's ids, numbers, and titles
- Characters only include A's id and `name`; scenes only A's `location`
- Storyboard summaries are ≤ 200 characters

`executeGetCurrentProject(db, dramaA, null).ok === true`, `project.episodeSpecified === false`, `project.script` is empty, and `project.episodes` still contains A1 and A2. It doesn't guess one episode. `executeGetCurrentProject(db, dramaB, null)` has only one episode, so `episodeSpecified === true` and includes that episode's script.

`executeSaveEpisodeScript(db, dramaA, null, { scriptContent: 'will not be written' }).error === 'Please specify which episode'`, and neither episode's script changes.

After `executeSaveEpisodeScript(db, dramaA, episodeA1, { scriptContent: 'new script', dramaId: dramaB })`: A1's `script_content === 'new script'`, A2's `deleted_at` is empty, and B's script is unchanged. The passed-in `dramaId` causes no writes.

When saving for a new drama with no episodes, insert `episode_number = 1` with `script_content` as the passed text.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-tools.test.js`

Expected: FAIL

- [ ] **Step 3: Implement both functions**

Saving uses a single `UPDATE ... WHERE id = ? AND drama_id = ?`. When there are no episodes, `INSERT` episode 1. Never call `dramaService.saveEpisodes`.

When `get_current_project` is called without an episode and the drama has multiple episodes, it doesn't take the failure path that returns "Please specify which episode": it lists the episodes, `episodeSpecified` is false, and no script or storyboard details are included. Only with a single episode or a caller-passed episode is `episodeSpecified` true. `summary` contains the drama title. The script field is named `script`, the truncation flag `scriptTruncated`. Storyboard summaries take `description`, falling back to `image_prompt`, truncated to 200 characters.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-tools.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/tools.mjs backend-node/test/agent-tools.test.js
git commit -m "feat: let the agent read a drama and save one script"
```

### Task 5: Update Characters, Scenes, Storyboards

**Files:**
- Modify: `backend-node/src/mastra/tools.mjs`
- Modify: `backend-node/test/agent-tools.test.js`
- Modify: `backend-node/test/helpers/agentTestDb.js` (add `episode_characters`)

**Interfaces:**
- Consumes: the modules containing `assertOwned` and `executeSaveEpisodeScript`
- Produces: `executeUpdateCharacter`, `executeUpdateScene`, `executeUpdateStoryboard`

- [ ] **Step 1: Write failing tests**

The seed already has `(episodeA1, characterA)` in `episode_characters`.

After `executeUpdateCharacter(db, log, dramaA, episodeA1, { name: 'Newcomer' })`: the new row belongs to drama A; `(episodeA1, characterA)` remains; the new id also has a link row.

When `executeUpdateCharacter` updates `characterA` passing only `name: 'Renamed'`, that row's `name` changes while `image_url` keeps its old value. Calling it on `characterB` gives `ok === false` and B's name is unchanged.

`executeUpdateScene` fails for `sceneB`. When creating for this drama it writes `location`, not an `image_url` the test never passed.

`executeUpdateStoryboard` writes `imagePrompt: 'rainy night'` to `storyboardA.image_prompt` without touching `video_prompt`. It fails for `storyboardB`.

With multiple episodes and `episodeId` null, creating a character returns `Please specify which episode` and the `characters` row count is unchanged.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-tools.test.js`

Expected: FAIL — the new cases fail, Task 4's cases still pass.

- [ ] **Step 3: Implement the three functions**

Updating a character calls `characterLibraryService.updateCharacter`, with the parameter object containing only the set fields among `name`, `role`, `appearance`, `personality`, `description`. Creating uses the same columns as the single-row INSERT in `saveCharacters`, then `INSERT OR IGNORE INTO episode_characters`. Never call `saveCharacters`.

Updating a scene calls `sceneService.updateScene` or `createSceneForEpisode`, with only `location`, `time`, `prompt` as parameters.

Updating a storyboard calls `storyboardService.updateStoryboard`, passing only `dialogue`, `action`, `description`, and mapping `imagePrompt` to `image_prompt`.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-tools.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/tools.mjs backend-node/test/agent-tools.test.js backend-node/test/helpers/agentTestDb.js
git commit -m "feat: let the agent edit characters, scenes, and shots"
```

### Task 6: Generation Tasks, Image Generation & Task Queries

**Files:**
- Modify: `backend-node/src/mastra/tools.mjs`
- Modify: `backend-node/test/agent-tools.test.js`

**Interfaces:**
- Consumes: Task 5's execute functions
- Produces: `executeGenerateStory`, `executeGenerateCharacters`, `executeGenerateScenes`, `executeGenerateStoryboards`, `executeGenerateImage`, `executeGetTask`

Dependency object method names:

```js
deps.startStoryGeneration(db, log, { drama_id }) // returns taskId
deps.generateCharacters(db, cfg, log, { drama_id, episode_id })
deps.extractBackgroundsForEpisode(db, cfg, log, episodeId, undefined, undefined, undefined)
deps.generateStoryboard(db, log, episodeId, undefined, undefined, storyboardCount, undefined, undefined, false, false)
deps.generateCharacterFourViewImage(db, log, cfg, characterId, undefined, undefined)
deps.generateSceneSingleImage(db, log, cfg, sceneId, undefined, undefined)
deps.generateSceneFourViewImage(db, log, cfg, sceneId, undefined, undefined)
deps.updateStoryboard(db, log, id, { image_prompt })
deps.createImage(db, log, { drama_id, storyboard_id, prompt })
```

The default `deps` wires these names to `storyGenerationService.startStoryGeneration`, `characterGenerationService.generateCharacters`, `backgroundExtractionService.extractBackgroundsForEpisode`, `episodeStoryboardService.generateStoryboard`, `characterLibraryService.generateCharacterFourViewImage`, the two `sceneService` image functions, `storyboardService.updateStoryboard`, and `imageService.create`.

- [ ] **Step 1: Write failing tests**

All tests use fake `deps`, each method recording its parameters and returning `'task-new'`, `{ image_url: '/static/a.png', local_path: 'a.png' }`, or `{ task_id: 'task-img' }`.

Assertions:

- `executeGenerateStory` is called once, with `drama_id` as drama A's number, even when the input names drama B
- `executeGenerateStoryboards`' 9th and 10th parameters are `false, false`, and the 4th and 5th are `undefined`. When `storyboardCount` is not passed, the 6th is also `undefined`
- In `executeGenerateImage`'s character call, the 5th and 6th parameters are `undefined`. It returns `{ ok: true, no taskId, imageUrl: '/static/a.png' }`
- For scene with `view: 'four'` it calls the four-view function; by default it calls the single-image function
- For storyboard with `prompt: 'rainy night'`, `updateStoryboard` runs before `createImage`. The `createImage` object has no `provider` or `apiKey`
- `executeGetTask(db, dramaA, { taskId: 'task-ep' }).ok === true`
- `executeGetTask(db, dramaA, { taskId: 'task-b' }).ok === false`
- When drama A is called without an episode, `executeGenerateScenes(...).error === 'Please specify which episode'` and the fake dependency is called 0 times

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-tools.test.js`

Expected: FAIL

- [ ] **Step 3: Implement the six functions**

Generation functions normalize service return values to `{ ok: true, taskId, summary }`. When a service throws, return `{ ok: false, error: err.message }` without appending a stack trace. Character and scene image generation waits for the existing function to return — no self-polling. `createImage`'s return uses `task_id` as `taskId`.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-tools.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/tools.mjs backend-node/test/agent-tools.test.js
git commit -m "feat: let the agent start generation and image tasks"
```

### Task 7: Delete Approval

**Files:**
- Modify: `backend-node/src/mastra/tools.mjs`
- Modify: `backend-node/test/agent-tools.test.js`
- Create: `backend-node/src/mastra/sse.mjs`
- Test: `backend-node/test/agent-routes.test.js` (this task only holds `guardDeleteApproval` and `toAgentSseEvent` cases)

**Interfaces:**
- Consumes: `assertOwned`
- Produces: `executeDeleteItem`, `deleteItemSpec`, `guardDeleteApproval(db, dramaId, args)`, `toAgentSseEvent`

`guardDeleteApproval` returns `{ action: 'decline', error }` or `{ action: 'ask', type, id, label }`.

- [ ] **Step 1: Write failing tests**

- `deleteItemSpec.requireApproval === true`
- `guardDeleteApproval(db, dramaA, { type: 'character', id: characterB })` has `action === 'decline'`
- After that same call, `characterB`'s `deleted_at` is still empty
- `guardDeleteApproval(db, dramaA, { type: 'character', id: characterA }).action === 'ask'`, with `label` as character A's name
- `executeDeleteItem(db, log, dramaA, { type: 'character', id: characterB }).ok === false`, and the row remains
- After `executeDeleteItem` deletes `characterA`, that row's `deleted_at` is non-empty
- `toAgentSseEvent({ type: 'text-delta', textDelta: 'you' })` yields `{ type: 'text-delta', text: 'you' }`
- `toAgentSseEvent({ type: 'unknown' }) === null`

Both `textDelta` and `payload.text` must map to `text`. The `result.summary` in a tool result chunk maps to the event's `summary`.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-tools.test.js test/agent-routes.test.js`

Expected: FAIL

- [ ] **Step 3: Implement deletion and SSE mapping**

`executeDeleteItem` runs `assertOwned` first, then calls `characterLibraryService.deleteCharacter`, `sceneService.deleteScene`, or `storyboardService.deleteStoryboard`. `createTool` uses `deleteItemSpec.requireApproval`. This task may export the spec first and wrap it into the Agent in Task 8.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-tools.test.js test/agent-routes.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend-node/src/mastra/tools.mjs backend-node/src/mastra/sse.mjs backend-node/test/agent-tools.test.js backend-node/test/agent-routes.test.js
git commit -m "feat: require approval before the agent deletes"
```

### Task 8: Start the Agent & Expose the APIs

**Files:**
- Create: `backend-node/src/mastra/index.mjs`
- Create: `backend-node/src/routes/agent.js`
- Create: `backend-node/skills/short-drama/SKILL.md`
- Modify: `backend-node/src/response.js`
- Modify: `backend-node/src/routes/index.js`
- Modify: `backend-node/src/server.js`
- Modify: `desktop/main.js`
- Modify: `desktop/scripts/copy-backend.js`
- Modify: `backend-node/package.json`
- Modify: `desktop/package.json`
- Modify: `backend-node/test/agent-routes.test.js`

**Interfaces:**
- Consumes: all exports from Tasks 2–7
- Produces: `initAgent`, `isAgentReady`, `streamChat`, `resumeApproval`, `getHistory`, `createAgentHandlers`, `serviceUnavailable`

- [ ] **Step 1: Write failing tests**

Call `createAgentHandlers` with a fake `runtime`; the mocked `res` records `status` and `json`:

- When `ready: false`, chat returns 503 with message `Assistant not ready`
- When the drama doesn't exist, 400 with message `Project not found`
- On a DB where `resolveTextModel` fails, with ready true, 400 with message `Please add a text model in AI Config first`
- The fake `resumeApproval` is not called when `runId` doesn't start with `drama-1` for this request's thread. A request with `dramaId: 1`, `runId: 'other-run'` returns 404
- The fake `getHistory`'s `pendingApprovals` are placed unchanged into `response.success`'s data

The built-in skill file contains the frontmatter `name: short-drama`, the body lists all 12 tool names, and includes the sentence: `There are no tools for video generation, import/export, props, or creating/deleting whole dramas`.

`copy-backend.js`'s `dirsToCopy` includes `'skills'`.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agent-routes.test.js`

Expected: FAIL

- [ ] **Step 3: Install dependencies and implement startup and routes**

Install `@mastra/core`, `@mastra/memory`, `@mastra/libsql`, and `zod` in `backend-node`. Write the installed versions unchanged into `desktop/package.json`'s `dependencies`. If a `@libsql` `.node` file appears in `desktop/node_modules`, add that package path to `asarUnpack`, alongside `better-sqlite3`.

`initAgent` creates `data/skills` and `data`. The Memory file URL points to `path.join(process.cwd(), 'data', 'agent.db')`. The Agent's `skills` use `listSkillDirectories`, with `builtinDir` resolved from `import.meta.url` to `../../skills/short-drama`. The returned list doesn't include `openclaw-skill`. The `model` function calls `resolveTextModel(db)` on every call.

When `initAgent` throws, catch it, log it, and `isAgentReady()` is false.

`streamChat` doesn't set HTTP status before writing SSE; the route handles 400 and 503. Approval chunks in the stream first pass through `guardDeleteApproval`: on `decline`, call Mastra's `declineToolCall` and `writeEvent` a failed `tool-result`; on `ask`, `writeEvent` the spec's `tool-call-approval`. At the end, write `{ type: 'done' }`.

`resumeApproval` only accepts a `runId` that `getHistory` or a Mastra suspended run proves belongs to `dramaThreadId(dramaId)`; otherwise the route returns 404. Approving uses `approveToolCall`, declining uses `declineToolCall`.

Change `server.js` to start asynchronously: `const { app, config, db } = createApp()`, `await initAgent({ db, log: logger })`, then `listen`. `desktop/main.js`'s `startBackend` likewise does `await initAgent` before `createServer`. Initialization failure doesn't `process.exit`.

`setupRouter` registers before returning:

```js
r.post('/agent/chat', handlers.chat)
r.post('/agent/approve', handlers.approve)
r.post('/agent/decline', handlers.decline)
r.get('/agent/history', handlers.history)
```

`serviceUnavailable` uses `error(res, 503, 'SERVICE_UNAVAILABLE', message)`.

Wrap the 12 execute functions with `createTool`. Don't set `requireApproval` except on `delete_item`. Tool `inputSchema`s don't include `dramaId` or `episodeId`.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agent-context.test.js test/agent-model-skills.test.js test/agent-tools.test.js test/agent-routes.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

Only add this task's files and the two lockfiles. Don't add unrelated workspace changes.

```bash
git add backend-node/src/mastra/index.mjs backend-node/src/routes/agent.js backend-node/src/routes/index.js backend-node/src/response.js backend-node/src/server.js backend-node/skills/short-drama/SKILL.md backend-node/package.json backend-node/package-lock.json backend-node/test/agent-routes.test.js desktop/main.js desktop/scripts/copy-backend.js desktop/package.json desktop/package-lock.json
git commit -m "feat: stream the drama agent from the existing API"
```

### Task 9: Assistant Drawer

**Files:**
- Create: `frontweb/src/stores/agentContext.js`
- Create: `frontweb/src/utils/agentStream.js`
- Create: `frontweb/src/api/agent.js`
- Create: `frontweb/src/components/AgentDrawer.vue`
- Modify: `frontweb/src/App.vue`
- Modify: `frontweb/src/views/FilmCreate.vue`
- Modify: `frontweb/src/views/DramaCanvas.vue`
- Modify: `frontweb/src/views/DramaDetail.vue`
- Test: `frontweb/test/agentStream.test.js`

**Interfaces:**
- Consumes: Task 8's four endpoints and SSE events
- Produces: `parseSseBlock`, `useAgentContextStore`, `AgentDrawer`

- [ ] **Step 1: Write failing tests**

`parseSseBlock('data: {"type":"text-delta","text":"you"}')` returns that object. Empty lines return null. Malformed JSON like `data: {` returns null without throwing. All six `type` values (including `done` and `error`) are returned unchanged.

- [ ] **Step 2: Run the tests to confirm failure**

Run: `node --test test/agentStream.test.js` (working directory `frontweb`)

Expected: FAIL

- [ ] **Step 3: Implement the drawer and page wiring**

`useAgentContextStore` has id `agentContext`, state with only `episodeId`, and actions `setEpisodeId` and `clear`.

`FilmCreate.vue` watches `useFilmStore().currentEpisode`'s id and writes it via `setEpisodeId`; `onBeforeUnmount` calls `clear`. `DramaCanvas.vue` does the same for `filterEpisodeId`. `DramaDetail.vue` doesn't auto-write on entry. The drama page's drawer additionally shows a "Current Episode" dropdown, with options from the existing drama detail endpoint's `episodes` (id, number, title). Selecting one calls `setEpisodeId`; unselected means null. The production and canvas pages don't show this dropdown.

`App.vue` mounts `AgentDrawer`. The bottom-right "Assistant" button shows only for routes named `drama-detail`, `film`, `film-canvas`. The drawer is 400px wide.

`api/agent.js` exports `chat` (POST, `responseType: 'stream'` or fetch reading the body), `approve`, `decline`, `history`. Paths are `/agent/chat`, `/agent/approve`, `/agent/decline`, `/agent/history`, under the existing `request` `/api/v1` prefix. If the chat stream is awkward to read with `axios`, use `fetch` for that one and `request` for the other three.

When the drawer opens, it requests history and renders `messages` and `pendingApprovals`. Approval cards show `label` with "Allow" and "Reject" buttons. When `tool-result.ok === true` and the tool isn't `get_current_project` or `get_task`, dispatch `window.dispatchEvent(new CustomEvent('lmd-agent-changed', { detail: { dramaId } }))`.

The three pages listen for that event, and when `detail.dramaId` equals the current drama: `DramaDetail` calls `loadDrama`, `loadCharList`, `loadSceneList`; `FilmCreate` calls `loadDrama`; `DramaCanvas` calls `loadDrama(true)`.

A `taskId` in a `tool-result` or later task object is polled with `taskAPI.get` every 3 seconds until `completed` or `failed`, writing the status back into the same tool row. The timer stops when the component unmounts. `imageUrl` or `localPath` shows a thumbnail via the existing static-address approach.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test test/agentStream.test.js`

Expected: PASS

Then run Task 8's four tests in `backend-node`; Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontweb/src/stores/agentContext.js frontweb/src/utils/agentStream.js frontweb/src/api/agent.js frontweb/src/components/AgentDrawer.vue frontweb/src/App.vue frontweb/src/views/FilmCreate.vue frontweb/src/views/DramaCanvas.vue frontweb/src/views/DramaDetail.vue frontweb/test/agentStream.test.js
git commit -m "feat: add the drama assistant drawer"
```

### Task 10: Desktop Manual Test Record

**Files:**
- No new code. This item only runs after Tasks 1 and 9 are both done.

**Interfaces:**
- Consumes: a launchable Electron app and drawer

- [ ] **Step 1: Start the desktop app**

Run `npm start` in `desktop/`. The window opens and the project list shows existing projects.

- [ ] **Step 2: Run three conversations**

Open a drama. Click "Assistant", send "take a look at this project", and the reply includes the drama title. Then have it delete a test character: the card pauses; click "Reject" and the character remains; delete again and click "Allow" — the character disappears and the current page list refreshes.

- [ ] **Step 3: Confirm failures don't affect existing features**

If the machine has no text model, sending a message shows `Please add a text model in AI Config first`, and the project page still opens. Don't turn this manual test into an automated test, and don't call a real image generation endpoint for it unless the operator chooses to.

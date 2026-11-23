# In-Process Mastra Short Drama Assistant Design

Date: 2026-10-16  
Status: Finalized (pending implementation)

> Note: this design predates the web-only fork — it describes the Electron desktop architecture (Electron 28 → 44, `desktop/main.js`). This fork removed the desktop app; the design is kept as a historical reference for the assistant's tools, boundaries, and APIs.

## Background

The local short drama assistant can already complete scripts, characters, scenes, storyboards, and image generation in the UI. Users want to do these operations by chatting inside the client, and let the assistant read the built-in skill plus `SKILL.md` files users drop in themselves.

The desktop app currently `require`s the backend into the Electron 28 main process. That process is Node 18 + CommonJS. Mastra needs Node.js 22.13 or higher and uses ESM. The local dev machine runs Node 22.15, so the backend in dev can load Mastra; the packaged Electron 28 cannot.

## Decision Summary

| Decision | Choice |
|------|------|
| Where it runs | The existing Express app inside the Electron main process, no separate process |
| Electron | 28 → 44 (Node 24). Installer target stays Windows x64, no ia32 build |
| Packaging tool | `electron-builder` 24 → 27 |
| How Mastra loads | The backend stays CommonJS; Mastra lives in `.mjs` files loaded with `import()` |
| HTTP | Only add the assistant's own endpoints. Don't mount Mastra's whole `/api` |
| Scope | The currently open drama: script, characters, scenes, storyboards, image generation |
| Deletion | `delete_item` carries `requireApproval`; only executes after the user allows it in the conversation |
| Model | The default config with `service_type = text` in AI Config |
| Image generation | Existing image service and image model config. The assistant doesn't add another image vendor |
| Skills | One built-in short drama skill, plus user skills in `data/skills/` |
| Conversation | One thread per drama. Memory uses a separate `data/agent.db` |

Out of scope: video generation, assembly, import/export, props, creating or deleting whole dramas, handing `openclaw-skill/` to this assistant, giving the assistant shell access or whole-disk file read/write.

## Runtime Structure

```
Electron 44 main process
  require(backend-node/src/app.js)     CommonJS, existing business logic
  await initAgent(app, db, log, cfg)   on failure, only mark the assistant unavailable
  listen 127.0.0.1

initAgent
  import('./mastra/index.mjs')
    Agent drama-assistant
      model ← default text config
      tools ← existing services
      skills ← built-in directory + data/skills
      memory ← data/agent.db
```

`createApp()` stays synchronous. `desktop/main.js` and `backend-node/src/server.js` `await initAgent(...)` before `listen`. If initialization throws, log it and keep the process starting. At that point `GET /health`, projects, and the canvas still work; the assistant endpoints return 503 with a body saying the assistant isn't ready.

Modules:

| Path | Responsibility |
|------|------|
| `backend-node/src/mastra/index.mjs` | Create Mastra, Agent, Memory; export `streamChat`, `approve`, `decline`, `getHistory`, `listPendingApprovals` |
| `backend-node/src/mastra/tools.mjs` | 12 tools |
| `backend-node/src/mastra/context.mjs` | Take the current drama and episode from `requestContext` and check ownership |
| `backend-node/src/routes/agent.js` | CommonJS route, converts the Mastra stream to SSE |
| `backend-node/skills/short-drama/SKILL.md` | Built-in skill |
| `frontweb/src/components/AgentDrawer.vue` | Drawer |
| `frontweb/src/api/agent.js` | Chat, approvals, history |
| `frontweb/src/stores/agentContext.js` | Current episode id |

`data/skills` and `data/agent.db` are both relative to the process working directory. In dev the working directory is `backend-node/`. After packaging, `desktop/main.js` does a `chdir` into the backend directory inside user data, so user skills land in that directory's `data/skills/`. The directory is created on startup.

If `@mastra/libsql` brings native modules, put them in `asarUnpack` the same way as `better-sqlite3`, and rebuild them with the existing `electron-builder install-app-deps`. If a native module fails to load, handle it as an initialization failure above — don't kill the whole app.

The Electron upgrade also rebuilds `better-sqlite3` and `sharp`. The first check after upgrading: the window opens, `/health` is fine, and the existing project list and an existing image still display.

## Current Drama Boundary

Each conversation's `requestContext` only carries the `dramaId` passed in by the route, plus an optional `episodeId`. Drama and episode ids come only from there. Drama or episode ids written in the model's tool parameters are always ignored.

Ownership rules:

- When `episodeId` is set, it must belong to this drama, otherwise the endpoint returns 400.
- When a tool needs a specific episode but the request didn't carry `episodeId`: if the drama has only one episode, use it; if it has no episodes, return "This drama has no episodes yet"; if it has more than one, return "Please specify which episode" — don't guess.
- Characters, scenes, storyboards, and tasks must be traceable to this drama before being modified or read. On mismatch, return `{ ok: false, error }` and don't write to the database.

`get_task` allows `async_tasks.resource_id` values equal to the current `dramaId`, or equal to an episode id in this drama. Story generation and character generation use the drama id as the resource id; scene extraction and storyboard generation use the episode id.

## Tools

When a tool fails, return `{ ok: false, error: "Chinese reason" }` — don't hand the stack trace to the model. On success return `{ ok: true, ... }` containing only ids, names, statuses, task numbers, and image addresses. Calls with existing async tasks return the task number immediately; tools never poll internally.

| Tool | Calls | Notes |
|------|------|------|
| `get_current_project` | `dramaService.getDrama`, episode list, characters, scenes, current episode's storyboards | See the size limits below |
| `generate_story` | `storyGenerationService.startStoryGeneration` | Returns an existing or new task number |
| `save_episode_script` | Single-row update of `episodes.script_content` | See below; `saveEpisodes` is forbidden |
| `generate_characters` | `characterGenerationService.generateCharacters` | Returns a task number |
| `update_character` | Single-row insert or `characterLibraryService.updateCharacter` | See below; `saveCharacters` is forbidden because it rewrites `episode_characters` |
| `generate_scenes` | `backgroundExtractionService.extractBackgroundsForEpisode` | Returns a task number. Errors when the episode has no script |
| `update_scene` | `sceneService.createScene` / `createSceneForEpisode` / `updateScene` | Only writes `location`, `time`, `prompt` |
| `generate_storyboards` | `episodeStoryboardService.generateStoryboard` | `model` and `style` are not passed — project metadata applies. `includeNarration = false`, `universalOmni = false`. `storyboardCount` is only passed when the user specifies a shot count |
| `update_storyboard` | `storyboardService.updateStoryboard` | Only changes dialogue, action, visual description, and the image prompt |
| `generate_image` | See the three kinds below | Doesn't accept provider or apiKey |
| `get_task` | `taskService.getTask` | Ownership check first |
| `delete_item` | The matching existing delete function | `requireApproval: true` |

`get_current_project` size limits:

- Drama: title, style, aspect ratio.
- Episodes: id, number, title. The current episode also carries its script, truncated past 12000 characters with a note.
- Characters: id, name, role, whether an image exists.
- Scenes: id, `location`, whether an image exists.
- Current episode's storyboards: id, shot number, a visual summary under 200 characters, whether an image exists.

`save_episode_script` only runs one `UPDATE episodes SET title, script_content, description WHERE id = ? AND drama_id = ?`. When there are no episodes, it inserts episode 1 — it never calls `dramaService.saveEpisodes`, which would soft-delete the other episodes not submitted this time.

`update_character` only submits name, role, appearance, personality, and summary on update. It doesn't change `image_url`, `local_path`, or asset fields. On create, it inserts one row with the same fields as the single-row `INSERT` in `saveCharacters`; if there's a current episode, it also writes `episode_characters` with `INSERT OR IGNORE`. It doesn't delete the episode's existing character links.

`generate_image`:

| `type` | Behavior |
|--------|------|
| `character` | `characterLibraryService.generateCharacterFourViewImage`, the same as the existing "Generate Character Image". Waits for the existing function to return and puts the image address in the result |
| `scene` | Parameter `view` is `single` (default) or `four`. Calls `sceneService.generateSceneSingleImage` / `generateSceneFourViewImage` respectively |
| `storyboard` | Parameters may include `prompt`. If present, first write that shot's image prompt via `updateStoryboard`. Then `imageService.create`, passing only `drama_id`, `storyboard_id`, and that prompt. Returns a task number |

`delete_item` takes only `type` (`character`, `scene`, `storyboard`) and `id`. Mastra issues the approval before `execute`. When translating to SSE, first look up the id against the current drama: if it doesn't belong to the current drama, immediately `declineToolCall` and send a failed `tool-result`, without showing a card. Only when it belongs to the current drama is a `tool-call-approval` sent, with `label` as the character name, scene `location`, or storyboard shot number. After the user allows it, `execute` checks ownership once more, then calls `characterLibraryService.deleteCharacter`, `sceneService.deleteScene`, or `storyboardService.deleteStoryboard`.

## Skills

The built-in directory is `backend-node/skills/short-drama/`, containing only one `SKILL.md`. It follows the Agent Skills spec for its frontmatter (`name`, `description`); the body teaches the assistant when to call the tools above. It states clearly: only the current drama can be operated on; there are no tools for video generation, import/export, props, or creating/deleting whole dramas; if a user skill asks for those, explain that it can't be done. Deletion must go through approval — it can't be replaced by clearing fields.

User skills are `data/skills/<directory-name>/SKILL.md`. On load, Mastra's validation function checks them; invalid ones are skipped and logged, without failing the conversation. A user skill is only guidance — it never registers new tools.

The assistant therefore ships with `skill`, `skill_read`, and `skill_search`. `openclaw-skill/` stays as-is for external OpenClaw use and is not added to this Agent's `skills` list.

## Model & Memory

Each request reads the config in `ai_service_configs` with `service_type = text`, `is_default = 1`, not deleted and enabled. With multiple rows, take the first by `priority` descending, `id` ascending. With none, `POST /agent/chat` returns 400 saying to add a text model in AI Config first.

The model object passed to Mastra:

- `id`: `custom/` plus the model name from the config
- `url`: the config's `base_url` with trailing slashes removed. Don't append `endpoint` or `/chat/completions`
- `apiKey`: the config's key
- `api`: `chat`

One thread per drama, with `threadId` and `resourceId` both `drama-<id>`. Memory lives in `data/agent.db`. Runs awaiting approval are also written here, so after refreshing the drawer, `listSuspendedRuns` can show unconfirmed deletions again.

## APIs

All under the existing `/api/v1`.

### `POST /api/v1/agent/chat`

Request body: `{ message: string, dramaId: number, episodeId?: number }`.

The response is a `text/event-stream`. Each line is `data: {JSON}\n\n`. The event name is in the JSON's `type`:

| type | Fields |
|------|------|
| `text-delta` | `text` |
| `tool-call` | `toolName` |
| `tool-result` | `toolName`, `ok`, `summary` |
| `tool-call-approval` | `runId`, `toolCallId`, `toolName`, `type`, `id`, `label` |
| `error` | `message` |
| `done` | None |

The route translates Mastra's stream into the table above; the frontend doesn't parse raw Mastra chunks.

### `POST /api/v1/agent/approve` and `POST /api/v1/agent/decline`

Request body: `{ dramaId, runId, toolCallId }`. `runId` must belong to this drama's thread, otherwise 404. Approving calls `approveToolCall`, declining calls `declineToolCall`. The continued stream uses the same SSE events.

### `GET /api/v1/agent/history?dramaId=`

Returns the drama's message list, plus still-pending approvals (`runId`, `toolCallId`, the deleted object's type, id, and display name).

## UI

`App.vue` mounts `AgentDrawer`. The "Assistant" button appears at the bottom-right only on `/drama/:id`, `/film/:id`, and `/film/:id/canvas`. `dramaId` comes from the route parameter. The production and canvas pages write the current episode into the Pinia store `agentContext.episodeId` when switching episodes, and clear it when leaving those pages. The drawer sends that `episodeId` along. The drama management page doesn't write it.

The drawer is 400px wide, with a message list, an input box, and a tool status line. Delete events render as a card: object type, name, allow, reject. Local image addresses in image results show as thumbnails. A `task_id` in a result is polled with the existing task endpoint, and a result line is appended under the same tool status when it finishes.

After a successful write, the drawer dispatches `lmd-agent-changed` with `dramaId`. The drama, production, and canvas pages listen and re-fetch their current data.

## Errors

| Situation | Behavior |
|------|------|
| No text model configured | 400, prompt to go to AI Config |
| Drama doesn't exist, or the episode doesn't belong to it | 400 |
| Assistant initialization failed | Assistant endpoints return 503, everything else works |
| Tool business failure | The SSE `tool-result` is a failure; the model explains it to the user with the returned Chinese reason |
| Invalid user skill | That file is skipped |
| User rejects a deletion | `declineToolCall`; the assistant says it wasn't deleted |

## Tests

Don't call real model vendors.

`backend-node/test/agent-tools.test.js`:

- Tools get the drama id from context. If the model writes another drama's id in a parameter, writes still only happen in the context's drama.
- Calling update, delete, or query on another drama's characters, scenes, storyboards, or task numbers returns failure and leaves the database unchanged.
- `delete_item` is defined with `requireApproval: true`.
- After `save_episode_script` updates one episode, the drama's other episodes remain.
- After `update_character` adds a character to the current episode, the episode's existing character links remain.
- An invalid user `SKILL.md` is skipped, and valid directories still appear in the skill list.
- With no default text config, the chat endpoint returns 400.

Desktop manual test: after the upgrade the window opens; in a drama, send "take a look at this project"; when deleting a character the card pauses — rejecting leaves the character in place, allowing removes it, and the current page list refreshes.

## Implementation Order

1. Upgrade Electron 44 and electron-builder 27, confirming the existing window, database, and images still work.
2. Connect Mastra, memory, the built-in skill, and the chat and history endpoints. Start with only the `get_current_project` tool.
3. Add the remaining tools and delete approvals.
4. Build the drawer, task status, and `lmd-agent-changed` refresh.

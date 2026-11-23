# Free Canvas & Canvas Agent Design

Date: 2026-11-21  
Status: Finalized (pending implementation)

## Background

The existing `/film/:id/canvas` is a structural view of one drama. Nodes are projected from characters, scenes, props, episodes, scripts, storyboards, and media, with coordinates stored only in `metadata.canvas_layout`. The assistant drawer edits the drama's tables and doesn't own the canvas.

The free canvas is a separate graph with its own home-page entry. The document itself stores the nodes and edges. The agent only changes this graph through commands, and runs script, storyboard, image, video, voiceover, and assembly through it. To get into the list, export, or the old canvas, a person clicks "Materialize as Project" to write it into a drama.

It references dramaclaw's Freezone: the graph is the source of truth, writes go through command receipts, and paid steps need confirmation first. Its code is not copied. The existing `/film/:id/canvas`, list mode, and the per-drama assistant stay as they are. The existing "Free Create" one-shot form is not replaced, and its entry stays collapsed.

## Decision Summary

| Decision | Choice |
|------|------|
| Entry | "Free Canvas" on the home page. List at `/studio`, editor at `/studio/:id` |
| Source of truth | The canvas document. Generation never writes the drama tables |
| Old canvas | Keeps reading only the drama tables |
| Agent | A separate `canvas-assistant` per canvas, not reusing the drama assistant's tools |
| Conversation | One thread per canvas. `threadId` is `studio-<canvas id>`, memory still uses `data/agent.db` |
| Generation | Text, image, video, voiceover, and ffmpeg assembly all go through existing services |
| Paid confirmation | Image, video, and voiceover never call a vendor before the user allows it |
| Materialize | Only via the top-bar button. Materializing again updates the same drama |
| Delete nodes | Only executes after the user allows it in the conversation |

Out of scope: 360° panoramas, 3D worlds, previews, HTML works, skill nodes, video breakdown, grid splitting, vector images, animated images, multi-segment conversations, real-time reconciliation between canvas and drama tables, and making materialization an agent command.

## Data

New table `free_canvases`:

| Column | Meaning |
|----|------|
| `id` | Primary key |
| `title` | Title |
| `revision` | Integer, +1 on each successful write |
| `aspect_ratio` | `9:16` (default), `16:9`, `1:1` |
| `materialized_drama_id` | The drama id after materializing; empty before |
| `document` | JSON: `viewport`, `nodes`, `edges` |
| `created_at` / `updated_at` | Timestamps |

Style is not a canvas column — it lives only in style nodes. `update_canvas` only changes the title and aspect ratio.

Uploaded files go in `storage/free-canvases/<canvasId>/uploads/`. For image, video, voiceover, and assembly, if the existing service decides the path, the node records the returned `local_path` and URL.

Common node fields: `id`, `type`, `position`, `data`, `status`, `error`, `parent_id`. `status` is `idle`, `awaiting_confirm`, `running`, `succeeded`, or `failed`. The server generates `id`. The agent can't write `status`, `error`, generation record ids, or file addresses.

| Type | Writable fields | Server-side fields |
|------|----------|------------|
| `text` | `text` | None |
| `script` | `title`, `premise`, `text` | None |
| `character` | `name`, `prompt` | `generation_id`, `image_url`, `local_path` |
| `scene` | `name`, `prompt` | Same as above |
| `prop` | `name`, `prompt` | Same as above |
| `storyboard` | `shot_number`, `action`, `dialogue`, `prompt`, `duration` | None. Duration only allows 3, 5, 8, 10; default 5 |
| `upload` | None. Files can only be written by the upload endpoint | `image_url`, `local_path`, `source_file_name` |
| `image` | `prompt`. Can be omitted and taken from upstream at run time | `aspect_ratio` falls back to the canvas ratio when empty; `generation_id`, `image_url`, `local_path` |
| `video` | `prompt`, `duration`. Both can be omitted | `generation_id`, `video_url`, `local_path` |
| `audio` | `text`, `voice_id`. Both can be omitted | `audio_url`, `local_path` |
| `compose` | None | `video_url`, `local_path` |
| `style` | `text` | None |
| `group` | `title` | None. Child nodes use `parent_id` |

After materializing, a node's `data.bound_id` records the matching row id in the project. Only materialization writes this field.

Text length limits: script text 20000, premise 2000, prompt 2000, action 500, dialogue 300, node display name 80.

## Edges

Edges: `id`, `source`, `target`, `relation`. Cycles are not allowed.

| `relation` | Allowed source → target |
|------------|-------------------|
| `prompt_for` | Text or style → script, storyboard, image, video. Script → storyboard. Storyboard → image or video. One image can have at most one `prompt_for` edge from a storyboard. One storyboard can have at most one incoming edge from a script |
| `media_input_for` | Uploaded image → image or video. Image → video. One video can have at most 9 `media_input_for` edges from images/uploaded images (multi-reference) |
| `context_for` | Character, scene, prop → storyboard or image |
| `composition_input_for` | Video or voiceover → compose |

When no coordinates are given, the server lays storyboards to the right of the script, expanding vertically, images to the right of their storyboard, videos further right, voiceover below the video, and compose at the far right of the chain. Hand-dragged coordinates are written into the document.

## Commands

Except reads and `select_nodes`, every write command carries the `revision` the caller saw. On mismatch the whole command is rejected, the document is unchanged, and the response carries the current `revision`. The agent re-reads first, then retries once.

Success receipt: `ok`, the new `revision`, the official ids of newly created nodes, the ids of changed nodes, and a one-sentence Chinese summary. Failure receipt: `ok: false` and a Chinese reason. The UI refreshes from the receipt. The model's reply never changes the document.

| Command | Effect |
|------|------|
| `get_canvas` | Summary: types, statuses, shot numbers, truncated text, edges, revision. Doesn't write the document |
| `get_node` | The full text of one node |
| `create_node` | Create one node. Temporary ids can be used within the same `apply_ops` |
| `add_next_node` | Add a downstream node from a node and connect them. When no type is given: script→storyboard, storyboard→image, image→video, video→compose. Text, character, scene, prop, uploaded image, voiceover, style, group, and compose have no default next step — the target type must be given |
| `update_node` | Only changes that type's writable fields |
| `create_edge` / `delete_edges` | Connect / disconnect edges. Disconnecting needs no approval |
| `move_nodes` | Change coordinates |
| `layout_nodes` | Re-lay out the given nodes per the default rules above; re-lay out the whole graph when none are given |
| `group_nodes` | Create a group and set the child nodes' `parent_id` |
| `select_nodes` | Doesn't change the document or increase the revision. Selects these nodes in the UI via SSE |
| `update_canvas` | Change the title and aspect ratio |
| `apply_ops` | The create / update / connect / disconnect / move / layout / group operations above, up to 40 steps per batch, all-or-nothing, adding a single revision. Can't include node deletion or running |
| `delete_nodes` | Delete nodes and their edges. Requires approval first. Deleting a group only removes the group box; child nodes stay; to delete the children too, they must be listed in the approval card |
| `run_node` | See the next section |

A storyboard that already has an image or video connected can't be split off and rebuilt inside the same `apply_ops` batch. Use `delete_nodes` first.

When the user types, drags, or uploads in the UI, the same write and version checks apply. Drag saves need debouncing and still carry the `revision`.

## Running

`run_node` can take multiple node ids with the same action.

| Node | Action | Execution |
|------|------|------|
| Script | `generate_text` | Immediately uses the default text model, writing `text` from the premise, existing body, and this session's additions |
| Script | `split_storyboards` | Immediately uses the text model. Only allowed when the script has no storyboards yet. After returning, writes all storyboards and edges in one go. Over 30 shots rejects the whole run — no nodes are created. A model failure also creates no nodes |
| Storyboard | `generate_text` | Immediately revises this shot's action, dialogue, and prompt from the upstream script |
| Character, scene, prop, image | `generate_image` | After approval, goes through the existing image generation. Doesn't call the functions that write to the character, scene, or prop tables |
| Video | `generate_video` | After approval, goes through the existing video generation. The request carries the assembled prompt, duration, aspect ratio, and upstream image URLs, with `drama_id` and `storyboard_id` empty. If the existing entry point forces a storyboard id, add a separate entry that doesn't write to the storyboard table; records still go into the existing video table |
| Voiceover | `generate_audio` | After approval, goes through the existing `ttsService.synthesize`. When `voice_id` is empty, it behaves the same as list mode with no voice specified |
| Compose | `compose_video` | Immediately goes through the existing ffmpeg assembly. Doesn't call a vendor |

Text, uploaded image, style, and group nodes have no run action.

Only one unconfirmed card can exist per canvas at a time. While a card is pending, new image, video, and voiceover requests are rejected directly. No generation records are inserted before approval. The server writes these nodes as `awaiting_confirm` and increases the `revision`, with the receipt `{ ok: true, pending: true, revision, nodeIds, summary }`. After a refresh, all `awaiting_confirm` nodes are re-combined into this one card. On rejection, the agent receives "The user cancelled this generation" and the nodes return to `idle`. After approval the nodes are `running` and the task id is recorded. A pending delete-node approval is saved like the drama assistant's existing pending approvals and can still be allowed or rejected after a refresh.

At run time the server assembles the prompt and writes the actual string sent back into the node:

- Image: the node's own `prompt`; if missing, the upstream storyboard's `prompt`, plus `context_for` characters, scenes, and props. Style nodes arriving via `prompt_for` are appended after, in ascending node id order. Video prompt assembly appends these style words the same way.
- Video: the node's own `prompt` and `duration`; if missing, the storyboard's. If an image edge exists, that image is used as the visual input.
- Voiceover: the node's own `text`; if missing, the upstream storyboard's dialogue.
- Compose: ordered by storyboard shot number, then edge order. Voiceover is mixed in when connected. If any video has no file, or ffmpeg is missing on the machine, the compose node is `failed` and `error` names the shot or the missing ffmpeg.

When a task finishes, the backend writes the result back into the node and increases the `revision`. On write-back it compares against the current revision and re-reads and rewrites on conflict, so it doesn't overwrite a hand drag or a command. It finishes writing even if the page is closed. The agent reads results with `get_node`.

When text, image, video, or voiceover config is missing, the document is not changed and the error is "Please add the matching model in AI Config first". Paid failures are not auto-retried.

If the assistant fails to initialize, hand edits and top-bar buttons still work, and the chat area shows the assistant as not ready.

## Materialize as Project

Top-bar button, with a confirmation dialog first. Only nodes reachable from the selected script along the edges are carried over. With multiple scripts, one must be selected. With no script but storyboards, they are written into episode 1 by shot number with an empty script body. The confirmation dialog lists the counts of characters, scenes, props, and storyboards, plus which images, videos, and voiceovers have files and whether a finished film exists.

The first materialization creates a new drama, using the canvas title, writing the aspect ratio into the drama metadata, and recording `materialized_drama_id`. The drama style comes from style nodes connected to this chain — with multiple, they are joined with commas in ascending node id order; empty when none.

| Node | Written as |
|------|------|
| Script | Episode 1 title and `script_content`. Uses a single-row update, not the save function that would soft-delete other episodes |
| Character | The drama character's name, appearance prompt, and image address |
| Scene | Location name, prompt, and image address |
| Prop | Name, prompt, and image address |
| Storyboard | Shot number, action, dialogue, duration, `image_prompt`, `video_prompt`. The `context_for` scene goes into `scene_id`; characters go into that shot's character list |
| Image, video, voiceover | Not regenerated. If a file isn't in the drama's directory, copy it into the drama's storage first, then attach the address to the storyboard; the canvas node still points at the original file. Generation records get the drama id and storyboard id filled in |
| Compose | Not re-rendered. Write one assembly record for the episode pointing at the copied finished film |

`failed` nodes, or nodes without files, are written as text only. If copying fails for a shot, that shot is written as text only and the result notes which shot's file is missing.

The whole materialization is one database transaction. On failure it rolls back — no half drama is left, and neither `materialized_drama_id` nor `bound_id` is written.

Materializing again updates the same drama: rows with an existing `bound_id` get single-row updates; only new nodes are inserted. Characters, scenes, props, and storyboards removed from the canvas but still in the project are listed in the confirmation dialog, not deleted by default — only deleted when checked.

After finishing, offer an entry to open the drama in list mode. From then on, the list and the old canvas edit the drama tables, and the free canvas edits the document. To bring the project up to date with the canvas, materialize again.

## APIs

All under the existing `/api/v1`.

- `GET /free-canvases`, `POST /free-canvases`: list and create a blank canvas.
- `GET /free-canvases/:id`: read the document.
- `POST /free-canvases/:id/commands`: the shared command entry for hand edits and the agent; the request body has the command name, parameters, and `revision`.
- `POST /free-canvases/:id/upload`: write a file into an upload node.
- `POST /free-canvas-agent/chat`: SSE. Request body `{ message, canvasId }`. Event shapes match the existing drama assistant, plus a `select` event.
- Allow / reject: reuse the existing approval endpoint's shape, distinguishing node deletion from paid runs.
- `POST /free-canvases/:id/materialize`: the request body contains the selected script node id and the list of `bound_id`s checked for deletion in the confirmation dialog.

The drama assistant's tool list does not gain canvas commands. The canvas id is only taken from the request context; a canvas id written in the model's parameters is ignored.

## Tests

Backend `node --test`, with the text model and image, video, and voiceover generation replaced by fakes:

- `apply_ops` can build script → storyboard → image. Illegal edges, cycles, a 41st step, or editing server-side fields make the whole batch not apply.
- A mismatched revision is rejected.
- `delete_nodes` without approval doesn't delete. After deleting a group, the child nodes remain.
- Script `generate_text` and `split_storyboards` write back into nodes. Splitting is rejected when downstream images already exist. Over 30 shots is rejected with no nodes left behind.
- Image, video, and voiceover create no generation records before approval. Only after approval are services called, with an empty drama id, and the node records the task id.
- On task completion the file address is written back into the node; with a concurrent drag save conflicting, the address still lands.
- Image prompts contain the style words and character context.
- Materialization creates the drama, episode, characters, scenes, props, and storyboards, attaching existing images. Materializing again updates the same drama. When not checked, a storyboard removed from the canvas stays in the project. If the transaction fails midway, neither the drama nor `materialized_drama_id` remains. When file copying fails, that shot still has its text and no image address.

Frontend puts the pure functions into `node --test`: whether an edge is legal, how receipts merge into the document, the assistant's natural language not changing the graph, one confirmation card per canvas, and the materialization dialog counts.

Implementation lands in four stages, with this document as the authority: document & hand edits, commands & conversation, running, materialization.

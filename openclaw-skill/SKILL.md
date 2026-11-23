---
name: local-mini-drama
version: 1.1.0
description: LocalMiniDrama — control the full short drama pipeline with natural language: create scripts, generate characters/scenes/props, generate storyboards, batch-generate images, produce videos, assemble the finished episode; supports novel import and project import/export
trigger: "generate a short drama|create a short drama|make a short drama|short drama creation|generate storyboards|generate video|generate image|generate character|generate scene|generate prop|export project|import project|import novel|assemble video|short drama project|short drama assistant|help me write a script|write a short drama|I want to shoot a short drama|generate this episode|continue production|view projects|view script|view storyboard|character library|scene library|prop library|AI config|configure API key|configure API"
config:
  base_url:
    type: string
    description: LocalMiniDrama backend address, e.g. http://localhost:5679 or http://your-server-IP:5679
    default: "http://localhost:5679"
  default_aspect_ratio:
    type: string
    description: Default aspect ratio
    default: "16:9"
  default_video_duration:
    type: number
    description: Default duration of a single video clip (seconds)
    default: 5
tools: [http, memory]
requiredContext:
  - drama_id
  - episode_id
author: xuanyustudio
homepage: https://github.com/xuanyustudio/LocalMiniDrama
---

# LocalMiniDrama

Control the LocalMiniDrama backend with natural language to complete the full AI generation pipeline, from zero to a finished short drama.

## Core Concepts

- **Drama**: a short drama project, containing multiple episodes
- **Episode**: a single episode, containing a script (story) and storyboards
- **Storyboard**: a single shot, with dialogue, action, visual description, image, and video
- **Character**: a character in the drama; the global character library supports reuse
- **Scene**: a scene in the drama; the global scene library supports reuse
- **Prop**: a prop in the drama; the global prop library supports reuse

## When to Use

Use this skill when the user wants to create, manage, or generate short drama content.

---

## ⚡ Quick Start

### 1. Get the Backend Address

```js
const baseUrl = config.base_url || "http://localhost:5679";
```

### 2. List Existing Projects (to decide whether to create a new one)

```
GET {baseUrl}/api/v1/dramas?page=1&page_size=20
```

### 3. Create a New Drama Project

```
POST {baseUrl}/api/v1/dramas
Content-Type: application/json

{
  "title": "The Young Cultivator",
  "style": "Ancient xianxia",
  "type": "short_drama",
  "metadata": {
    "aspect_ratio": "16:9",
    "video_duration": 5
  }
}
```

> `metadata.aspect_ratio` supports `16:9` (landscape), `9:16` (portrait), `1:1` (square)

### 4. Generate the Script (streaming supported)

**Streaming (recommended)**: receive the AI-generated script content in real time
```
POST {baseUrl}/api/v1/generation/story/stream
Content-Type: application/json

{
  "premise": "A young man unexpectedly inherits an ancient cultivation legacy...",
  "style": "Ancient xianxia",
  "episode_count": 3,
  "genre": "Xianxia"
}
```

**Non-streaming**: wait for the complete result and return it in one go
```
POST {baseUrl}/api/v1/generation/story
Content-Type: application/json

{
  "premise": "...",
  "style": "Ancient xianxia",
  "episode_count": 3
}
```

Streaming response format (SSE):
- `{ "type": "start" }` — started
- `{ "type": "progress", "text": "generated text so far..." }` — incremental text
- `{ "type": "done", "result": { "episodes": [...] } }` — done, with structured episodes attached
- `{ "type": "error", "message": "..." }` — error

**Save the generated script into the project's episodes**:
> Field names: `script_content` (not `content`), `title` (episode title), `episode_number`

```
PUT {baseUrl}/api/v1/dramas/{drama_id}/episodes
Content-Type: application/json

{
  "episodes": [
    {
      "episode_number": 1,
      "title": "A Chance Encounter in the Mountain Stream",
      "script_content": "Full script text for episode 1..."
    }
  ]
}
```

---

## 📋 Project Management

### Get Project Details
```
GET {baseUrl}/api/v1/dramas/{drama_id}
```

### Update Project Info
```
PUT {baseUrl}/api/v1/dramas/{drama_id}
Content-Type: application/json

{
  "title": "New title",
  "style": "Modern romance",
  "metadata": { "aspect_ratio": "9:16" }
}
```

### Delete a Project (soft delete)
```
DELETE {baseUrl}/api/v1/dramas/{drama_id}
```

### Get Project Stats
```
GET {baseUrl}/api/v1/dramas/stats
```

---

## 👤 Character Management

### Get the Project's Character List
```
GET {baseUrl}/api/v1/dramas/{drama_id}/characters
```

### AI-Extract Characters from the Script (async task)
```
POST {baseUrl}/api/v1/generation/characters
Content-Type: application/json

{
  "drama_id": "project ID"
}
```
→ Returns `{ "task_id": "...", "status": "pending" }`; poll with `GET /api/v1/tasks/{task_id}`

### Save Characters Manually
```
PUT {baseUrl}/api/v1/dramas/{drama_id}/characters
Content-Type: application/json

{
  "characters": [
    { "name": "Li Xiaoyao", "description": "Young swordsman", "appearance": "Young man in white robes, sharp brows and bright eyes" },
    { "name": "Zhao Ling'er", "description": "Fairy", "appearance": "Young woman in green robes" }
  ]
}
```

### Generate a Character Portrait (AI)
```
POST {baseUrl}/api/v1/characters/{character_id}/generate-image
Content-Type: application/json

{
  "prompt_override": "Ancient xianxia, young man in white robes, sharp brows and bright eyes..."
}
```

### Generate a Character Four-View Sheet
```
POST {baseUrl}/api/v1/characters/{character_id}/generate-four-view-image
```

### Extract a Character Description from an Image
```
POST {baseUrl}/api/v1/characters/{character_id}/extract-from-image
Content-Type: application/json

{
  "image_url": "/static/storage/..."
}
```

### Global Character Library
```
GET  {baseUrl}/api/v1/character-library
POST {baseUrl}/api/v1/character-library   # Create a character
PUT  {baseUrl}/api/v1/character-library/{id}
DELETE {baseUrl}/api/v1/character-library/{id}
```

---

## 🏠 Scene Management

### Get the Project's Scenes
```
GET {baseUrl}/api/v1/dramas/{drama_id}/scenes
```

### Extract Scenes (from an episode's script)
```
POST {baseUrl}/api/v1/episodes/{episode_id}/extract-backgrounds
```

### Generate a Scene Image
```
POST {baseUrl}/api/v1/scenes/{scene_id}/generate-image
```

### Global Scene Library
```
GET  {baseUrl}/api/v1/scene-library
POST {baseUrl}/api/v1/scene-library
PUT  {baseUrl}/api/v1/scene-library/{id}
DELETE {baseUrl}/api/v1/scene-library/{id}
```

---

## 🎬 Prop Management

### Get the Project's Props
```
GET {baseUrl}/api/v1/dramas/{drama_id}/props
```

### Extract Props
```
POST {baseUrl}/api/v1/episodes/{episode_id}/extract-props
```

### Generate a Prop Image
```
POST {baseUrl}/api/v1/props/{prop_id}/generate
```

### Global Prop Library
```
GET  {baseUrl}/api/v1/prop-library
POST {baseUrl}/api/v1/prop-library
PUT  {baseUrl}/api/v1/prop-library/{id}
DELETE {baseUrl}/api/v1/prop-library/{id}
```

---

## 🎥 Storyboard Management

### Generate Storyboards (async task)
```
POST {baseUrl}/api/v1/episodes/{episode_id}/storyboards
Content-Type: application/json

{
  "model": "qwen-plus",          // optional, AI model name
  "style": "Ancient xianxia",            // optional, overrides the project style
  "storyboard_count": 8,         // optional, number of shots (auto by default)
  "video_duration": 5,            // optional, seconds per video clip
  "aspect_ratio": "16:9",        // optional, overrides the aspect ratio
  "include_narration": false      // whether to include narration
}
```
→ Returns `{ "task_id": "...", "status": "pending" }`

### Get an Episode's Storyboard List
```
GET {baseUrl}/api/v1/episodes/{episode_id}/storyboards
```

### Get a Single Storyboard's Details
```
GET {baseUrl}/api/v1/storyboards/{storyboard_id}
```

### Update a Storyboard
```
PUT {baseUrl}/api/v1/storyboards/{storyboard_id}
Content-Type: application/json

{
  "dialogue": "Adjusted dialogue",
  "action": "Adjusted action",
  "image_prompt": "Adjusted visual description"
}
```

### Delete a Storyboard
```
DELETE {baseUrl}/api/v1/storyboards/{storyboard_id}
```

### Add a Storyboard (insert before a given shot)
```
POST {baseUrl}/api/v1/storyboards/{storyboard_id}/insert-before
```

### Batch-Infer Camera Parameters (milliseconds, no AI needed)
```
POST {baseUrl}/api/v1/storyboards/batch-infer-params
Content-Type: application/json

{
  "episode_id": "episode ID",
  "overwrite": false   // whether to overwrite existing parameters
}
```

### Polish a Storyboard's Visual Description (AI)
```
POST {baseUrl}/api/v1/storyboards/{storyboard_id}/polish-prompt
```

### Generate a Storyboard's First/Tail Frame Prompts
```
POST {baseUrl}/api/v1/storyboards/{storyboard_id}/frame-prompt
Content-Type: application/json

{
  "frame_type": "first",   // "first" | "last" | "key"
  "panel_count": 3,
  "model": "qwen-plus"
}
```

### Upscale a Storyboard Image (2x)
```
POST {baseUrl}/api/v1/storyboards/{storyboard_id}/upscale
```

---

## 🖼️ Image Generation

### Batch-Generate Images (recommended)
```
POST {baseUrl}/api/v1/images/episode/{episode_id}/batch
Content-Type: application/json

{
  "types": ["image"]          // or ["image", "video"] for images and videos together
}
```

### Query an Image Task
```
GET {baseUrl}/api/v1/images/{image_gen_id}
```

### Get a Storyboard's Associated Images
```
GET {baseUrl}/api/v1/storyboards/{storyboard_id}/images
```

### Manually Upload an Image to Replace a Storyboard's Image
```
POST {baseUrl}/api/v1/storyboards/{storyboard_id}/upload
Content-Type: multipart/form-data

file: <image file>
```

---

## 🎞️ Video Generation

### Batch-Generate Videos
```
POST {baseUrl}/api/v1/videos/episode/{episode_id}/batch
Content-Type: application/json

{
  "types": ["video"]
}
```

### Query a Video Task
```
GET {baseUrl}/api/v1/videos/{video_gen_id}
```

### Query Merge Progress
```
GET {baseUrl}/api/v1/episodes/{episode_id}/merge-status
```

---

## ✂️ Video Assembly

### Trigger Assembly
```
POST {baseUrl}/api/v1/video-merges
Content-Type: application/json

{
  "episode_id": "episode ID",
  "merge_type": "concatenate"   // concatenate all storyboard videos
}
```

### Query an Assembly Task
```
GET {baseUrl}/api/v1/video-merges/{merge_id}
```

### Get the Final Video Download
```
GET {baseUrl}/api/v1/episodes/{episode_id}/download
```

---

## ⏳ Async Task Queries

All generation tasks (characters, storyboards, images, videos) are async — **you must poll for status**:

```
GET {baseUrl}/api/v1/tasks/{task_id}
```

Task status response:
```json
{
  "task_id": "...",
  "status": "pending" | "processing" | "completed" | "failed",
  "progress": 65,
  "result": { ... },
  "error": "failure reason (on failure)"
}
```

**Polling strategy**:
- Initial wait: 500ms
- pending/processing: query once every 2s
- More than 60 polls (2 minutes) counts as a timeout; tell the user it continues in the background

---

## 📖 Project Import & Export

### Export a Project ZIP
```
GET {baseUrl}/api/v1/dramas/{drama_id}/export
```
→ Returns a ZIP file download

### Import a Project ZIP
```
POST {baseUrl}/api/v1/dramas/import
Content-Type: multipart/form-data

file: <xxx.zip>
```

### Import from Novel Text (auto-splits chapters into the drama structure)
```
POST {baseUrl}/api/v1/dramas/import-novel
Content-Type: multipart/form-data
(or a JSON body)

text: <full novel text>
title: "novel title"
max_chapters: 20
ai_summarize: true   // whether to use AI to compress chapters
```

---

## 🤖 AI Config Management

### Get All AI Configs
```
GET {baseUrl}/api/v1/ai-configs
```

### Create an AI Config
```
POST {baseUrl}/api/v1/ai-configs
Content-Type: application/json

{
  "name": "Qwen",
  "vendor": "dashscope",
  "api_key": "sk-...",
  "model": "qwen-plus",
  "api_base": "https://dashscope.aliyuncs.com/compatible-mode/v1"
}
```

### Test Connection
```
POST {baseUrl}/api/v1/ai-configs/{config_id}/test
```

### One-Click Presets
```
POST {baseUrl}/api/v1/ai-configs/preset/dashscope   # Qwen
POST {baseUrl}/api/v1/ai-configs/preset/volcengine   # Doubao / Volcengine
```

### Bulk-Update API Keys
```
PUT {baseUrl}/api/v1/ai-configs/bulk-update-key
Content-Type: application/json

{
  "api_key": "sk-..."
}
```

---

## 💾 Global Settings

### Get/Set Language (prompt language)
```
GET  {baseUrl}/api/v1/settings/language
PUT  {baseUrl}/api/v1/settings/language   { "language": "zh" | "en" }
```

### Get/Set Default Generation Parameters
```
GET  {baseUrl}/api/v1/settings/generation
PUT  {baseUrl}/api/v1/settings/generation
```

### Prompt Overrides
```
GET  {baseUrl}/api/v1/settings/prompts
PUT  {baseUrl}/api/v1/settings/prompts/{key}   { "value": "..." }
DELETE {baseUrl}/api/v1/settings/prompts/{key}
```

---

## 📰 Content Improvement (one-click original / translate / mix-cut)

### One-Click Translate for Overseas Release (with subtitles and BGM)
```
POST {baseUrl}/api/v1/globalize/start
Content-Type: multipart/form-data

file: <video file>
bgm: <BGM audio>
subtitle_file: <subtitle file>
target_lang: "en"
```

### One-Click Originalization
```
POST {baseUrl}/api/v1/original/start
```

### Script Improvement
```
POST {baseUrl}/api/v1/rewrite/start
```

### Batch Mix-Cut
```
POST {baseUrl}/api/v1/mixcut/start
Content-Type: multipart/form-data

videos: <up to 120 video files>
```

---

## 🔄 Standard Workflow (correct order)

> ⚠️ **Order matters! You must extract characters/scenes/props before generating storyboards.**
> Otherwise the storyboard's `characters` list will be empty and `background` null, and character portraits and scenes can't be linked to specific shots.

### Full Production Flow

**Step 1: Create the project**
```
POST /api/v1/dramas
→ Note the returned drama_id
```

**Step 2: Generate the script (streaming)**
```
POST /api/v1/generation/story/stream
```
> body fields: `premise` (premise), `style` (style), `genre` (genre), `episode_count` (episode count)

**Step 3: Save the script into episodes**
```
PUT /api/v1/dramas/{drama_id}/episodes
```
> Field names: `script_content` (not `content`), `title` (episode title), `episode_number`

**Step 4: Extract characters (AI analyzes the script automatically)**
```
POST /api/v1/generation/characters
Content-Type: application/json

{
  "drama_id": "project ID",
  "episode_id": "episode ID (optional)",
  "outline": "script summary (optional, defaults to the current episode's script content)",
  "count": 10
}
→ Returns { "task_id": "..." }; poll the task status — characters are written to the database automatically when done
```

**Step 5: Extract scenes (AI analyzes the script automatically)**
```
POST /api/v1/images/episode/{episode_id}/backgrounds/extract
→ Returns { "task_id": "..." }; poll the task — it returns a scene list with location/time/atmosphere
```

**Step 6: Extract props (AI analyzes the script automatically)**
```
POST /api/v1/episodes/{episode_id}/props/extract
→ Returns { "task_id": "..." }; poll the task — it returns a prop list
```

**Step 7: Generate character portraits (optional, recommended before storyboards)**
```
POST /api/v1/characters/{character_id}/generate-image
→ Once generated, portraits are linked to the character library and the storyboard AI uses them automatically
```

**Step 8: Generate scene images (optional)**
```
POST /api/v1/scenes/{scene_id}/generate-image
```

**Step 9: Generate storyboards (characters are ready now; scenes are inferred automatically)**
```
POST /api/v1/episodes/{episode_id}/storyboards
→ Poll the task; the storyboard's characters field is filled automatically and background is inferred
```

**Step 10: Batch-generate images**
```
POST /api/v1/images/episode/{episode_id}/batch
→ Poll the image tasks until done
```

**Step 11: Batch-generate videos**
```
POST /api/v1/videos/episode/{episode_id}/batch
→ Poll the video tasks until done
```

**Step 12: Assemble the final video**
```
POST /api/v1/video-merges
→ Poll until completed
→ GET /api/v1/episodes/{episode_id}/download to download it
```

---

### ❌ Wrong Flow (deprecated)

```
Generate script → save script → ❌ generate storyboards directly
```
This leaves the storyboard with `characters=[]` and `background=null`, because the storyboard AI doesn't yet know which characters and scenes exist.

### Quick Q&A Flows (no new project needed)

**Q: "I have a xianxia script — make it for me"**
1. `POST /api/v1/dramas` to create the project
2. `POST /api/v1/generation/story/stream` to generate the script
3. Then follow the steps above

**Q: "Generate an image for this character"**
1. `GET /api/v1/dramas/{drama_id}/characters` to get the character list
2. `POST /api/v1/characters/{id}/generate-image`

**Q: "Is this episode's video ready?"**
1. `GET /api/v1/episodes/{episode_id}/merge-status` to check the assembly status
2. Or `GET /api/v1/episodes/{episode_id}/storyboards` to check each storyboard's video status

**Q: "Make this short drama for me"**
→ Run the full production flow (Steps 1–12)

---

## 📝 Response Format

All success responses:
```json
{
  "success": true,
  "data": { ... },
  "timestamp": "2026-03-31T..."
}
```

All error responses:
```json
{
  "success": false,
  "error": { "code": "ERROR_CODE", "message": "error description" },
  "timestamp": "..."
}
```

Common error codes:
- `VALIDATION_ERROR`: parameter validation failed
- `NOT_FOUND`: resource not found
- `INTERNAL_ERROR`: server error
- `AI_ERROR`: AI service call failed (check the API key and model config)

---

## ⚠️ Notes

1. **base_url must include the protocol**: `http://` or `https://`, with no trailing `/`
2. **Async tasks must be polled**: don't assume a task completes right after creation
3. **If image/video generation fails, check first**:
   - Whether the image/video API keys are configured in AI Config
   - Whether the account has enough quota
4. **Portrait production**: `metadata.aspect_ratio = "9:16"`, and the video API parameters should match
5. **Project file import**: only ZIP files exported from `LocalMiniDrama` are supported
6. **Novel import**: keep a single import under 30 chapters; for very long texts, ask the user to split them first

---

## Common Conversation Templates

| User intent | Recommended action |
|---------|---------|
| "Create a xianxia short drama for me" | Create project → generate script (streaming) → save script → extract characters/scenes/props → generate storyboards |
| "Make this short drama for me" | Run the full production flow, Steps 1–12 |
| "Generate this episode's storyboards" | Confirm characters/scenes/props exist → POST storyboards |
| "Is this episode ready?" | GET merge-status |
| "Generate an image for Li Xiaoyao" | Get the character → POST generate-image |
| "I uploaded an image — extract the character for me" | POST extract-from-image |
| "Export this project" | GET export |
| "I have a novel — make a short drama from it" | POST import-novel → generate script → follow the flow |
| "Set up Qwen for me" | POST preset/dashscope or POST ai-configs |
| "Add a storyboard" | POST insert-before |
| "Polish this storyboard's description" | POST polish-prompt |

> **⚠️ Important**: before every "generate storyboards" run, confirm that "extract characters/scenes/props" is done. Generating storyboards without extracting first leaves the storyboard with characters=[] and background=null.

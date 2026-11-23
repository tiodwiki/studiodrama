# LocalMiniDrama Backend Service

**Node.js + Express + SQLite · Pure JavaScript · No TypeScript**

→ [Project Home](../README.md) | [Quick Start](../docs/quickstart.md) | [AI Configuration](../docs/configuration.md) | [Version History](../docs/changelog.md) | [Author's Story](../docs/story.md) | [English](../docs/en.md)

**Official repositories:**
[![GitHub](https://img.shields.io/badge/GitHub-xuanyustudio%2FLocalMiniDrama-181717?logo=github)](https://github.com/xuanyustudio/LocalMiniDrama)
[![Gitee](https://img.shields.io/badge/Gitee-bi__shang__a%2Flocalminidrama-C71D23?logo=gitee)](https://gitee.com/bi_shang_a/localminidrama)
[![AtomGit](https://img.shields.io/badge/AtomGit-xuanyustudio%2FLocalMiniDrama-0052D9)](https://atomgit.com/xuanyustudio/LocalMiniDrama)

> If you run into problems or have feature suggestions, please submit feedback in [GitHub Issues](https://github.com/xuanyustudio/LocalMiniDrama/issues) or [Gitee Issues](https://gitee.com/bi_shang_a/localminidrama/issues).

> **This package version:** `1.2.9` (aligned with the repo-root [CHANGELOG](../CHANGELOG.md) and the frontend `package.json`)

---

## Contents

- [Requirements](#requirements)
- [Installation and Setup](#installation-and-setup)
- [Directory Structure](#directory-structure)
- [Configuration File](#configuration-file)
- [API Overview](#api-overview)
- [Database](#database)
- [Platform Relay Example Configurations](#platform-relay-example-configurations)
- [AI Service Integration](#ai-service-integration)
- [Development Notes](#development-notes)

---

## Requirements

| Dependency | Version |
|------|------|
| Node.js | >= 18 |
| npm | Bundled with Node.js |

---

## Installation and Setup

```bash
cd backend-node

# Install dependencies
npm install

# Copy the configuration file
cp configs/config.example.yaml configs/config.yaml
# Windows: copy configs\config.example.yaml configs\config.yaml

# Edit config.yaml and fill in your AI API configuration (you can also manage it from the frontend "AI Config" page)

# First run: initialize the database tables
npm run migrate

# Start in production (default port 5679)
npm start

# Development mode (nodemon hot reload)
npm run dev
```

When startup succeeds, the terminal prints:
```
Server started on port 5679
```

---

## Directory Structure

```
backend-node/
├── configs/
│   ├── config.example.yaml     # Configuration template (committed to Git)
│   └── config.yaml             # Actual configuration (not committed; create it yourself)
├── data/
│   ├── drama_generator.db      # SQLite database
│   └── storage/                # Locally stored generated images/videos
│       ├── images/             # Storyboard images
│       ├── characters/         # Character images
│       ├── scenes/             # Scene images
│       ├── videos/             # Generated video clips
│       └── merged/             # Merged full videos
├── migrations/
│   ├── 01_init.sql             # Initial table creation
│   ├── 02_local_path.sql       # Local path fields
│   └── 03_async_tasks_frame_prompts.sql
├── src/
│   ├── app.js                  # Express app (route registration, middleware)
│   ├── server.js               # HTTP server entry point
│   ├── logger.js               # Logging (pino)
│   ├── response.js             # Unified response format helpers
│   ├── config/
│   │   └── index.js            # YAML configuration loading
│   ├── db/
│   │   ├── index.js            # better-sqlite3 connection
│   │   └── migrate.js          # Automatic column patching on startup (ensureColumns)
│   ├── routes/
│   │   ├── index.js            # Main router entry point
│   │   ├── drama.js            # Dramas / export / import
│   │   ├── videos.js           # Video generation tasks
│   │   ├── images.js           # Image generation tasks
│   │   ├── tasks.js            # Async task queries
│   │   ├── aiConfig.js         # AI provider configuration CRUD
│   │   ├── settings.js         # Global settings
│   │   └── static.js           # Static file serving (/static)
│   └── services/
│       ├── dramaService.js             # Drama CRUD and data assembly
│       ├── episodeStoryboardService.js # Core storyboard generation logic
│       ├── imageService.js             # Image generation task handling
│       ├── videoService.js             # Video generation task handling
│       ├── videoMergeService.js        # Video merging (ffmpeg)
│       ├── videoClient.js              # Video API calls (Volcengine, etc.)
│       ├── imageClient.js              # Image API calls (DashScope, etc.)
│       ├── characterGenerationService.js  # Character extraction and generation
│       ├── characterLibraryService.js     # Character library management
│       ├── backgroundExtractionService.js # Scene background extraction
│       ├── propExtractionService.js       # Prop extraction
│       ├── propImageGenerationService.js  # Prop image generation
│       ├── framePromptService.js          # First/last frame prompt generation
│       ├── dramaExportService.js          # Project export as ZIP
│       ├── dramaImportService.js          # ZIP project import
│       ├── promptI18n.js                  # Multilingual prompt templates
│       └── uploadService.js              # Local file storage management
└── tools/                      # Helper scripts (data migration, etc.)
```

---

## Configuration File

Main settings in `configs/config.yaml`:

```yaml
server:
  port: 5679                      # HTTP server port

database:
  path: ./data/drama_generator.db # SQLite file path

storage:
  local_path: ./data/storage      # Local storage root for images/videos

language: en                      # Prompt language (en only)

style:
  default_style: realistic         # Default drawing style
  default_image_ratio: "16:9"      # Default image aspect ratio
  default_video_ratio: "16:9"      # Default video aspect ratio
```

> AI service configuration (API keys, model names, endpoint URLs) is managed from the frontend "AI Config" page and stored in the database `ai_service_configs` table — no need to edit the YAML by hand.

---

## Platform Relay Example Configurations

[`platform-relay-configs/`](https://github.com/xuanyustudio/LocalMiniDrama/tree/main/platform-relay-configs) at the repo root (next to `backend-node`) provides **complete JSON examples** for several common relay providers. Import one directly into the frontend "AI Config" page and replace it with your own key and address.

| File | Description |
|------|------|
| `usage-instructions.txt` | After importing, replace the `api_key` in **every** service with your own |
| `302ai-302.json` | 302.AI example |
| `yunwu-ai.json` | Yunwu AI example |
| `vector.json` | Vector example |
| `feier-api-ffir.cn.json` | Fei'er API example |

**Screenshots (complementing the JSON):**

- [Official Jimeng 2.0 configuration](https://github.com/xuanyustudio/LocalMiniDrama/blob/main/platform-relay-configs/%E5%AE%98%E6%96%B9%E5%8D%B3%E6%A2%A62.0%E9%85%8D%E7%BD%AE.png)
- [Local reverse-proxy Jimeng Free API configuration](https://github.com/xuanyustudio/LocalMiniDrama/blob/main/platform-relay-configs/%E8%B0%83%E7%94%A8%E6%9C%AC%E5%9C%B0%E5%8F%8D%E5%90%91%E4%BB%A3%E7%90%86%E5%8D%B3%E6%A2%A6freeapi%E7%9A%84%E9%85%8D%E7%BD%AE.png)

If a relay provider's dashboard lists a product name (e.g. "Jimeng 2.0") that differs from the **model ID** in the example (e.g. `doubao-seedream-4-0-250828`), go by the model ID the provider actually offers, and keep it consistent with the JSON in this system. For more end-user guidance, see the "AI and Platform Relays" section of the project home page [`index.html`](../index.html) (shown on the published page).

---

## API Overview

All endpoints share the prefix: `/api/v1`

Unified response format:
```json
{
  "success": true,
  "data": { ... },
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```
Error response:
```json
{
  "success": false,
  "error": { "code": "INTERNAL_ERROR", "message": "..." },
  "timestamp": "..."
}
```

### Dramas

| Method | Path | Description |
|------|------|------|
| GET | `/dramas` | List dramas (paginated) |
| POST | `/dramas` | Create a new drama |
| GET | `/dramas/:id` | Get drama details (episodes, characters, scenes, etc.) |
| PUT | `/dramas/:id` | Update drama info |
| DELETE | `/dramas/:id` | Soft-delete a drama |
| GET | `/dramas/:id/export` | Export the project as a ZIP |
| POST | `/dramas/import` | Import a project ZIP (multipart/form-data, field name `file`) |
| GET | `/dramas/stats` | Statistics |

### Episodes

| Method | Path | Description |
|------|------|------|
| GET | `/episodes/:id` | Get episode details |
| PUT | `/episodes/:id` | Update an episode (script content, title, etc.) |
| POST | `/dramas/:id/episodes` | Add an episode |
| DELETE | `/episodes/:id` | Delete an episode |

### Storyboards

| Method | Path | Description |
|------|------|------|
| GET | `/episodes/:id/storyboards` | Get all storyboards for an episode |
| POST | `/episodes/:id/generate-storyboard` | Trigger storyboard generation |
| PUT | `/storyboards/:id` | Update storyboard fields |

### Image Generation

| Method | Path | Description |
|------|------|------|
| POST | `/images` | Create an image generation task |
| GET | `/images/:id` | Query task status |
| GET | `/storyboards/:id/images` | Get all images for a storyboard |
| POST | `/storyboards/:id/images/upload` | Manually upload an image |

### Video Generation

| Method | Path | Description |
|------|------|------|
| POST | `/videos` | Create a video generation task |
| GET | `/videos/:id` | Query task status |
| POST | `/episodes/:id/merge-video` | Trigger video merging |
| GET | `/episodes/:id/merge-status` | Query merge progress |

### AI Config

| Method | Path | Description |
|------|------|------|
| GET | `/ai-configs` | Get all AI configurations |
| POST | `/ai-configs` | Add a configuration |
| PUT | `/ai-configs/:id` | Edit a configuration |
| DELETE | `/ai-configs/:id` | Delete a configuration |
| POST | `/ai-configs/:id/test` | Test the connection |
| POST | `/ai-configs/preset/dashscope` | Create the DashScope preset in one click |
| POST | `/ai-configs/preset/volcengine` | Create the Volcengine preset in one click |

### Async Tasks

| Method | Path | Description |
|------|------|------|
| GET | `/tasks/:id` | Query task status and progress |
| GET | `/tasks` | List tasks |

### Characters and Asset Libraries

| Method | Path | Description |
|------|------|------|
| GET | `/dramas/:id/characters` | Get a drama's characters |
| POST | `/dramas/:id/characters/extract` | Extract characters from the script (triggers a task) |
| POST | `/characters/:id/generate-image` | Generate a character image |
| GET | `/dramas/:id/scenes` | Get a drama's scenes |
| POST | `/episodes/:id/extract-backgrounds` | Extract scene backgrounds (triggers a task) |
| GET | `/dramas/:id/props` | Get a drama's props |
| POST | `/episodes/:id/extract-props` | Extract props from the script (triggers a task) |
| POST | `/props/:id/generate-image` | Generate a prop image |

### Static Files

| Path | Description |
|------|------|
| `GET /static/*` | Access image/video files under `data/storage/` |

---

## Database

Uses better-sqlite3 (synchronous API); the database is a single SQLite file.

**Main tables:**

| Table | Description |
|------|------|
| `dramas` | Drama basics (title, genre, style, metadata) |
| `episodes` | Episodes (parent drama, script content) |
| `storyboards` | Storyboards (parent episode, dialogue, actions, prompts, etc.) |
| `characters` | Characters (parent drama, appearance description, image path) |
| `episode_characters` | Character–episode join table (many-to-many) |
| `scenes` | Scenes (parent drama/episode, location, time, prompt) |
| `props` | Props (parent drama/episode, type, description) |
| `image_generations` | Image generation task records (status, local path) |
| `video_generations` | Video generation task records (status, local path, parameters) |
| `video_merges` | Video merge task records |
| `ai_service_configs` | AI provider configuration (API keys, models, endpoints) |
| `async_tasks` | Generic async tasks (storyboard generation, character extraction, etc.) |
| `character_libraries` | Global/drama character asset libraries |
| `scene_libraries` | Global/drama scene asset libraries |
| `prop_libraries` | Global/drama prop asset libraries |

**Field conventions:**
- `deleted_at IS NULL` — all queries filter out soft-deleted records
- `metadata TEXT` — JSON string holding extended attributes (e.g. `aspect_ratio`, `video_clip_duration`)
- `local_path TEXT` — path relative to the `storage/` root

**Database migrations:**
- `npm run migrate` — runs the SQL files in the `migrations/` directory
- On every service startup, `ensureColumns()` runs automatically to make sure all columns exist (supports upgrading older databases)

---

## AI Service Integration

### Image generation flow

1. The frontend calls `POST /images` → creates an `image_generations` record (status=pending)
2. `imageService.js` processes it asynchronously: calls the configured image API → downloads the image locally → updates the record (status=completed, local_path)
3. The frontend polls `GET /images/:id` until status=completed

**Supported image APIs:**
- DashScope (Tongyi Wanxiang): `POST /api/v1/services/aigc/text2image/image-synthesis`
- Volcengine (Doubao): `POST /api/v3/images/generations` (OpenAI-compatible format)

### Jimeng (Seedream) Volcengine image-to-image and text-to-image

- In storyboard **image-to-image** (`storyboard_image`) and **text-to-image** (`image`), any use of a `doubao-seedream-*` model goes through the **Volcengine image protocol** branch in `imageClient.js`; the config option **`api_protocol`** must be `volcengine`, and `base_url` and `endpoint` must match the relay provider's documentation — do not mix them with plain OpenAI-compatible entries.
- If a relay provider's UI labels a model "Jimeng 2.0" or similar, go by the **model ID** it returns (common examples in the samples: `doubao-seedream-4-0-250828`, `doubao-seedream-4-5-251128`) and adjust it against the JSON in [Platform Relay Example Configurations](#platform-relay-example-configurations).
- **Seedream 4.5+** has a minimum output size (about 1920×1920 equivalent area); `imageClient.js` scales up undersized requests proportionally before sending (`fixSeedreamSize`). If you still get an error, check the model and size against the relay provider's error message.

**Image size:** the system automatically computes a resolution from the project's `metadata.aspect_ratio` that meets the provider's minimum requirements (minimum 3,686,400 pixels).

### Video generation flow

1. The frontend calls `POST /videos` → creates a `video_generations` record
2. `videoService.js` processes it asynchronously: calls the video API → polls the task status → downloads the result locally
3. The frontend polls `GET /videos/:id` until status=completed

**Video parameters (Volcengine classic Seedance single-link example):**
```json
{
  "model": "doubao-seedance-1-0-pro-250528",
  "content": [{ "type": "text", "text": "..." }],
  "ratio": "16:9",
  "duration": 5,
  "resolution": "720p",
  "seed": null,
  "camera_fixed": false,
  "watermark": false
}
```

**Volcengine Ark Seedance 2.0 · Omni / multi-reference-image (`volcengine_omni`):**

- In the frontend, under "AI Config → Video Generation", select the interface spec **`volcengine_omni`**; the vendor is still Volcengine. The **Base URL** is usually `https://ark.cn-beijing.volces.com/api/v3`, and the **model** is the endpoint from your console (e.g. `doubao-seedance-2-0-260128`, `doubao-seedance-2-0-fast-260128`).
- Works with the storyboard **"Omni mode"** on the production page: the first item is a text prompt, and the remaining reference images are the scene/character/prop/storyboard main image, each with **`role: reference_image`**; Ark takes at most **9** of them.
- **Seedance 2.x** request durations snap to **4–15 seconds** on the backend; by default it calls `POST /v1/videos/generations` (overridable with the **Endpoint** config). See `videoClient.js` (the `volcengine_omni` branch).

**Kling Omni (`kling_omni`)** also supports multi-image references and description-only clip submission in storyboard Omni mode; see the frontend AI Config page for how to configure it.

### Prompt internationalization

`promptI18n.js` manages all prompt templates in English only; the `language` field in `config.yaml` is `en`.

---

## Development Notes

### Adding a new AI provider

1. Add a new `provider` branch in `imageClient.js` or `videoClient.js`
2. Implement the corresponding API call logic
3. Add the new provider option on the frontend "AI Config" page (`AIConfigContent.vue`)

### Jimeng AI API (self-hosted Jimeng OpenAI-compatible service)

If you use "Video → Vendor **Jimeng AI API (self-hosted Jimeng free API)**":

1. Clone and start a third-party Jimeng reverse-proxy/compatible service project (e.g. `jimeng-free-api-all`) yourself; install its dependencies and Chromium per its README. Its default listening port follows that project's docs (commonly `8000`).
2. In this system's AI Config, enter the **Base URL** (e.g. `http://127.0.0.1:8000`) and put the Jimeng **Session** in **API Key** (separate multiple sessions with English commas).
3. The backend requests the other service's `POST /v1/videos/generations` (the path is overridable with the **Endpoint** config). For Seedance multi-image scenes, the storyboard needs reference images; the response is synchronous `data[0].url`, so no polling is needed.

For a field-by-field comparison, see [`platform-relay-configs/local-reverse-proxy-jimeng-freeapi-config.png`](https://github.com/xuanyustudio/LocalMiniDrama/blob/main/platform-relay-configs/%E8%B0%83%E7%94%A8%E6%9C%AC%E5%9C%B0%E5%8F%8D%E5%90%91%E4%BB%A3%E7%90%86%E5%8D%B3%E6%A2%A6freeapi%E7%9A%84%E9%85%8D%E7%BD%AE.png) in the repo. That path is an **OpenAI-compatible local Jimeng proxy (video-first)** — it is not the same protocol as the **`volcengine` direct relay image API** described above under "Jimeng (Seedream) Volcengine image-to-image and text-to-image", so configure each one separately for its actual connection and do not mix their fields.

### Adding a new database field

1. Add the new field definition (type + default value) to `ensureColumns()` in `migrate.js`
2. Update the INSERT/SELECT statements in the corresponding Service file

### Log level

Controlled with the `LOG_LEVEL` environment variable:
```bash
LOG_LEVEL=debug npm run dev   # Verbose logs
LOG_LEVEL=info  npm start     # Production logs (default)
```

---

[← Back to Project Home](../README.md)

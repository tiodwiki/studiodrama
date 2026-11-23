```markdown
Contributed by Mr. Ou (@quan-li-yi-fu)

# ComfyUI OpenAI API Proxy

A high-performance reverse proxy built in Rust that seamlessly converts standard OpenAI image/video generation API calls into ComfyUI backend requests. It supports multi-backend health checks, smart load balancing, dual WebSocket channels, exponential backoff with full jitter, token-bucket rate limiting, idempotency-key caching, per-request response caching, and OpenTelemetry observability — production-grade reliability for generation services.

## Overview

`comfyui-openai-api` is the bridge between OpenAI API-compatible clients and the ComfyUI workflow engine. Its core responsibilities:

- **Receive** standard OpenAI-format image/video generation requests
- **Convert** request parameters into ComfyUI workflow injection format
- **Route** requests to healthy ComfyUI backends according to the configured strategy
- **Manage** async task lifecycles, with state persistence and querying
- **Deliver** responses conforming to the OpenAI API spec (Base64-encoded images/videos)

In the ecosystem of projects like **LocalMiniDrama** (a local AI short drama end-to-end creation tool), this proxy serves as the unified API base for the underlying generation engine, providing stable, scalable inference scheduling for the full pipeline from script to finished film.

## Key Features

### API Compatibility
- **OpenAI image generation** — `POST /v1/images/generations`, synchronously returns a Base64 image
- **Video generation extension** — `POST /v1/videos/generations`, asynchronously returns a `task_id`; query results via `GET /v1/tasks/{task_id}`
- **Task lifecycle management** — query, list, and delete tasks (`GET /v1/tasks`, `GET /v1/tasks/{task_id}`, `DELETE /v1/tasks/{task_id}`)
- **Model list** — `GET /v1/models` returns all available workflows (models)
- **Backend status query** — `GET /v1/backends` shows the health status of each backend
- **Health check** — `GET /v1/health` liveness probe
- **Video subsystem status** — `GET /v1/videos/health`
- **Prometheus metrics** — `GET /v1/metrics`
- **API help docs** — `GET /v1/help`

### Multi-Backend Management
- Configure multiple ComfyUI backend nodes; select one explicitly by name (`?backend=xxx`) or automatically
- **Periodic health checks**: each backend's `/system_stats` is polled; a backend is automatically removed after consecutive failures reach the threshold and rejoins automatically once recovered
- **Load balancing strategies**: Round Robin, Least Connections, Random — switchable in the config file

### Prerequisites
- Rust 1.70+
- ComfyUI backend (must be started in `--api` mode)


### Run

./target/release/comfyui-openai-api



## API Endpoints in Detail

All endpoints are prefixed with `/v1`. Full list:

| Endpoint | Method | Description |
|------|------|------|
| `/v1/models` | GET | List all available models (workflow file names) |
| `/v1/health` | GET | Simple liveness check |
| `/v1/backends` | GET | View health status of all backends |
| `/v1/images/generations` | POST | Image generation, synchronous response |
| `/v1/videos/generations` | POST | Video generation, async response with `task_id` |
| `/v1/tasks` | GET | List the status of all tasks |
| `/v1/tasks/{task_id}` | GET / DELETE | Query or delete a single task |
| `/v1/videos/health` | GET | Video generation subsystem status |
| `/v1/metrics` | GET | Prometheus metrics export |
| `/v1/help` | GET | API help docs (JSON) |

### 1. Image Generation `POST /v1/images/generations`

**Request example**
```bash
curl -X POST 'http://localhost:8080/v1/images/generations?backend=backend-a' \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "sdxl-workflow",
    "prompt": "a cat wearing a hat, masterpiece",
    "negative_prompt": "low quality, blurry",
    "size": "1024x1024",
    "n": 1,
    "seed": 42,
    "reference_images": [
      {"name": "ref1", "data": "data:image/png;base64,iVBOR..."}
    ]
  }'
```

**Request parameters (Body)**

| Parameter | Type | Required | Description |
|------|------|------|------|
| `model` | string | Yes | Workflow file name (without `.json`) |
| `prompt` | string | No | Positive prompt |
| `negative_prompt` | string | No | Negative prompt |
| `size` | string | No | Size, e.g. `"1024x1024"` (can be overridden by config) |
| `seed` | integer | No | Random seed |
| `n` | integer | No | Number of images to generate (batch size) |
| `reference_images` | array | No | Reference image array `[{name, data}]` |
| `image` | array | No | Array of Base64 image strings (equivalent to `reference_images`) |

**Query parameters**

| Parameter | Type | Required | Description |
|------|------|------|------|
| `backend` | string | No | Specify a backend name; if omitted, the load balancing strategy picks one automatically |

**Response format**
```json
{
  "created": 1704067200,
  "data": [
    {
      "b64_json": "iVBORw0KGgoAAAANSUhEUg..."
    }
  ]
}
```

### 2. Video Generation `POST /v1/videos/generations`

**Request example**
```bash
curl -X POST 'http://localhost:8080/v1/videos/generations?backend=backend-b' \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "video-workflow",
    "content": [
      {"type": "text", "text": "a dog running in the park"},
      {"type": "image_url", "image_url": {"url": "https://example.com/ref.png"}, "role": "reference_image"}
    ],
    "duration": 5,
    "resolution": "720p"
  }'
```

**Request parameters (Body)**

| Parameter | Type | Required | Description |
|------|------|------|------|
| `model` | string | Yes | Video workflow file name |
| `content` | array | Yes | Content array; each item can be `{"type":"text", "text":"..."}` or `{"type":"image_url", "image_url":{"url":"..."}, "role":"reference_image"}` |
| `duration` | integer | No | Duration (seconds), default 5 |
| `resolution` | string | No | `"720p"` or `"1080p"` |
| `ratio` | string | No | Aspect ratio, e.g. `"16:9"` |
| `local_prompts` | string | No | Multi-shot prompts, format `[start-end]\nDescription` |
| `global_prompt` | string | No | Global prompt |
| `guide_strengths` | array | No | Guide strength array |

**Response format**
```json
{
  "task_id": "vid-1715432100123-789"
}
```

### 3. Query a Task `GET /v1/tasks/{task_id}`

```bash
curl http://localhost:8080/v1/tasks/vid-1715432100123-789
```

Response example (processing):
```json
{
  "status": "processing"
}
```

Response example (completed):
```json
{
  "status": "completed",
  "video_url": "http://backend-b:8000/view?filename=video.mp4&subfolder=&type=output",
  "b64_json": "..."
}
```

Response example (failed):
```json
{
  "status": "failed",
  "error": "ComfyUI node error: ..."
}
```

### 4. List All Tasks `GET /v1/tasks`

```bash
curl http://localhost:8080/v1/tasks
```

Returns:
```json
{
  "tasks": [
    {
      "task_id": "vid-1715432100123-789",
      "status": "completed"
    },
    {
      "task_id": "img-1715432100456-123",
      "status": "processing"
    }
  ]
}
```

### 5. Delete a Task `DELETE /v1/tasks/{task_id}`

```bash
curl -X DELETE http://localhost:8080/v1/tasks/img-1715432100456-123
```
Returns HTTP `204 No Content` on success.

### 6. Other Endpoints

- **List models** `GET /v1/models`
```bash
curl http://localhost:8080/v1/models
```
Response:
```json
{
  "object": "list",
  "data": [
    { "id": "sdxl-workflow", "object": "model", "owned_by": "comfyui-openai-api" },
    { "id": "video-workflow", "object": "model", "owned_by": "comfyui-openai-api" }
  ]
}
```

- **Backend health status** `GET /v1/backends`
```json
{
  "backends": [
    { "name": "backend-a", "healthy": true },
    { "name": "backend-b", "healthy": false }
  ]
}
```

- **Liveness probe** `GET /v1/health`: returns `OK`

- **Prometheus metrics** `GET /v1/metrics`: returns standard Prometheus text-format metrics.


### Full Configuration Reference

```yaml
# Log level: trace, debug, info, warn, error
log_level: "info"

# Proxy service bind address and port
server:
  host: "0.0.0.0"
  port: 8080

# Multi-backend list; at least one backend is required
comfyui_backends:
  - name: "backend-a"        # Unique name, used to select via ?backend=
    host: "127.0.0.1"        # ComfyUI address
    port: 8000               # ComfyUI port
    default: true            # Whether this is the default backend (used for the WebSocket connection)
  - name: "backend-b"
    host: "192.168.1.100"
    port: 8188
    default: false

# Proxy internal settings
comfyui_backend:
  client_id: "comfyui-api"         # WebSocket client ID
  workflows_folder: "./workflows"  # Directory where workflow JSON files live
  use_ws: true                     # Whether to use a WebSocket connection to the default backend
  input_dir: "./cache"             # Image cache directory, stores uploaded reference images

# Routing and runtime config
routing:
  timeout_seconds: 3600            # Total ComfyUI task timeout (seconds)
  max_payload_size_mb: 500         # Max request body size (MB)
  Image_Width: 1280                # Default image width (can be overridden by size in the request)
  Image_Height: 704                # Default image height
  video_Width: 1024                # Default video width
  video_Height: 576                # Default video height
  fps: 24                          # Default frame rate
  free_model_before_video: true    # Whether to call ComfyUI /free to release VRAM before video generation

  # Load balancing strategy; options: RoundRobin, LeastConnections, Random
  lb_strategy: "RoundRobin"

  # Token-bucket rate limiting (optional; no limit applies if commented out or removed)
  rate_limit:
    max_tokens: 60       # Bucket capacity
    refill_rate: 1.0     # Tokens refilled per second

  # Per-request response cache (optional; no cache applies if commented out or removed)
  response_cache:
    ttl_secs: 600        # Cache lifetime (seconds)
    max_entries: 500     # LRU max entries

  # Whether to enable idempotency-key checks (Idempotency-Key header)
  enable_idempotency: true

  # Max wait time for graceful shutdown (seconds); force-quit after timeout
  graceful_shutdown_timeout_secs: 30

  # Health check interval (seconds) and consecutive failure threshold
  health_check_interval_secs: 15
  health_check_fail_threshold: 3
```

## Architecture & Request Flow

### Architecture Overview

```
┌──────────────────────────────────────┐
│         OpenAI-compatible client     │
│   (Python, JS, curl, LocalMiniDrama) │
└────────────────┬─────────────────────┘
                 │ HTTP POST /v1/images/generations
                 ▼
┌──────────────────────────────────────┐
│        comfyui-openai-api            │
│  ┌──────────┐ ┌────────────────┐     │
│  │ Rate     │ │ Idempotency    │     │
│  │ limiter  │ │ key check      │     │
│  └──────────┘ └────────────────┘     │
│  ┌──────────┐ ┌────────────────┐     │
│  │ Workflow │ │ Backend pool   │     │
│  │ injector │ │ & LB + health  │     │
│  │          │ │ checks         │     │
│  └──────────┘ └────────────────┘     │
│  ┌──────────────────────────────┐    │
│  │ WebSocket / HTTP polling     │    │
│  │ (full jitter backoff)        │    │
│  └──────────────────────────────┘    │
└────────────────┬─────────────────────┘
                 │
                 ▼
┌──────────────────────────────────────┐
│  ComfyUI backend A (healthy)         │
│  ComfyUI backend B (healthy)         │
│  ComfyUI backend C (unhealthy,      │
│  removed)                            │
└──────────────────────────────────────┘
```

## Working with LocalMiniDrama

- **Unified generation interface**: `LocalMiniDrama` calls this proxy through the standard OpenAI API, without caring about the underlying ComfyUI workflow details.
- **Batch storyboard generation**: the per-shot generation flow can use multi-backend load balancing for parallel speedup.
- **Character consistency**: the `X-Consistent-Role` header works with the seed tracker to keep the same character's appearance consistent across shots.
- **Video model support**: built-in workflow injection compatibility for Doubao Seedance, Qwen Wanx, Vidu, and more, covering the multi-model needs of short drama production.

## Troubleshooting

| Symptom | Likely cause | How to check |
|------|---------|---------|
| 502 Bad Gateway | ComfyUI backend unreachable | Check that host/port in the `comfyui_backends` config are correct and that ComfyUI was started with `--api` |
| 404 Workflow not found | No workflow file matching the `model` parameter | Confirm that a `{model}.json` file exists in the `workflows_folder` directory |
| 400 Invalid request | Bad request body format or Base64 decode failure | Check the JSON format and verify the Base64 encoding is valid |
| 504 Timeout | Generation took longer than `timeout_seconds` | Increase the timeout or check the ComfyUI logs for node errors |
| 429 Too Many Requests | Token-bucket rate limit triggered | Adjust the `rate_limit` config or lower the request rate |
| Backend removed | Consecutive health check failures | Check whether ComfyUI `/system_stats` returns normally, and network connectivity |

## Version History

### v0.3.0
- 🏗️ Modular architecture refactor, split into handlers/backend/transport/middleware/cache/workflows
- 🔄 Multi-backend health checks and load balancing (RoundRobin / LeastConnections / Random)
- 🔒 Token-bucket rate limiting middleware
- 🆔 Idempotency-key support
- 💾 Per-request LRU response cache
- 📡 OpenTelemetry distributed tracing
- 🧹 Graceful shutdown and task draining
- 🌱 Character seed stability tracker
- 📋 New `/v1/models`, `/v1/backends`, `/v1/tasks` list and delete endpoints

### v0.2.0
- Video generation support
- Manual multi-backend routing
- Task persistence (tasks.json)
- PromptRelayEncode / LTXVAddGuideMulti node injection

### v0.1.0
- Initial version, OpenAI image generation compatible

## Contributing

Contributions via Issues and Pull Requests are welcome. Please follow these guidelines:

- Add doc comments for new public functions and modules
- User-facing feature changes must also update the config examples and API docs (i.e. this README and the /v1/help endpoint)
- Test against multiple workflow configurations
- Follow the existing code style and module organization

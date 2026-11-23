# AI Configuration Guide

**Navigation: [Project Home](../README.md) | [Quick Start](quickstart.md) | [English](en.md)**

---

## Contents

- [Where to Configure](#where-to-configure)
- [Three Model Types](#three-model-types)
- [Alibaba Cloud DashScope (Qwen)](#alibaba-cloud-dashscope-qwen)
  - [Getting an API Key](#getting-an-api-key)
  - [Available Models](#available-models)
  - [Example Configuration](#example-configuration)
- [Volcengine (Doubao)](#volcengine-doubao)
  - [Getting an API Key](#getting-an-api-key-1)
  - [Available Models](#available-models-1)
  - [Example Configuration](#example-configuration-1)
- [Locally Deployed Models (Ollama, etc.)](#locally-deployed-models-ollama-etc)
- [Other OpenAI-Compatible Endpoints](#other-openai-compatible-endpoints)
- [One-Click Setup](#one-click-setup)
- [Connection Test](#connection-test)
- [FAQ](#faq)

---

## Where to Configure

Click the **"AI Config"** button in the top-right of the app to open the AI service management page.

The page has three tabs:
- **Text generation** — script generation, storyboard scripts, prompt writing, etc.
- **Image generation** — character portraits, scene backgrounds, storyboard frames
- **Video generation** — storyboard video clips

Each model type can use a different provider and model, independently of the others.

---

## Three Model Types

| Type | Used for | Recommended providers |
|------|------|----------|
| Text generation | Script generation, character extraction, storyboard scripts, prompt optimization | Qwen, Doubao Pro |
| Image generation | Character portraits, scene backgrounds, storyboard stills | Qwen Wanx, Doubao images |
| Video generation | Storyboard video clips | Doubao Seedance (classic single pipeline or **Seedance 2.0 multi-image / Universal mode**) |

---

## Alibaba Cloud DashScope (Qwen)

### Getting an API Key

1. Go to the [Alibaba Cloud Bailian console](https://bailian.console.aliyun.com/)
2. Register / sign in to your Alibaba Cloud account
3. Open the "Model Gallery" and enable the models you need (text, image, etc.)
4. In the left menu, click "API-KEY Management" and create a new API key
5. Copy the API key (starts with `sk-`)

> New users usually get free quota — test with that first.

### Available Models

**Text generation:**
| Model | Notes |
|--------|------|
| `qwen-turbo` | Fast and cheap, good for batch generation |
| `qwen-plus` | Balanced performance, recommended for daily use |
| `qwen-max` | Strongest text capability, good for script generation |
| `qwen-long` | Very long context, good for long scripts |

**Image generation:**
| Model | Notes |
|--------|------|
| `wanx2.1-t2i-turbo` | Fast general image generation |
| `wanx2.1-t2i-plus` | Higher quality |
| `wanx-v1` | Classic version |

**Video generation:**
| Model | Notes |
|--------|------|
| `wan2.1-t2v-turbo` | Text-to-video, faster |
| `wan2.1-t2v-plus` | Higher quality |

### Example Configuration

Add a new config on the "AI Config" page:

```
Provider: DashScope
Base URL: https://dashscope.aliyuncs.com/compatible-mode/v1
API Key: sk-xxxxxxxxxxxxxxxx
Model: qwen-plus (text) / wanx2.1-t2i-turbo (image) / wan2.1-t2v-turbo (video)
```

---

## Volcengine (Doubao)

### Getting an API Key

1. Go to the [Volcengine Ark console](https://console.volcengine.com/ark)
2. Register / sign in to your Volcengine account
3. Open the "Model Gallery" and enable the models you need (text / image / video)
4. Click "API Key Management" on the left and create an API key
5. Copy the API key

> 💡 Video generation (Seedance) must be enabled separately and is billed by generated duration — watch your usage.

### Available Models

**Text generation:**
| Model | API endpoint ID | Notes |
|--------|------------|------|
| `Doubao-pro-32k` | `doubao-pro-32k-241215` | General high-performance model |
| `Doubao-lite-32k` | `doubao-lite-32k-241215` | Low-cost model |
| `Doubao-pro-128k` | `doubao-pro-128k-241215` | Very long context |

**Image generation:**
| Model | API endpoint ID | Notes |
|--------|------------|------|
| `Doubao-seedream-4.5` | `doubao-seedream-4-5-251128` | High-quality image generation |

**Video generation:**
| Model | API endpoint ID | Notes |
|--------|------------|------|
| `Doubao-Seedance-1.0-pro-fast` | `doubao-seedance-1-0-pro-250528` | Faster |
| `Doubao-Seedance-1.5-pro` | `doubao-seedance-1-5-pro-251215` | Higher quality |
| `Doubao-Seedance-2.0-pro` | `doubao-seedance-2-0-260128` | **Seedance 2.0**, Ark multi-reference images; use with API spec **`volcengine_omni`** and the storyboard **Universal mode** |
| `Doubao-Seedance-2.0-fast` | `doubao-seedance-2-0-fast-260128` | Seedance 2.0 fast version |

> ⚠️ When you type a model name in the config, the system automatically maps it to the correct API endpoint ID — either form works.

**Storyboard "Universal Mode" and API specs (v1.2.5+, validation strengthened in v1.2.7):**

- A single storyboard shot on the production page can switch to **"Universal Mode"**: the middle editing area is a **segment description**, where you can use **`@Image1`, `@Image2`…** to refer to reference images in order (usually scene → character → props; not including the classic storyboard's middle main image; add a **half-width space** after `@ImageN`). If this box has content, only this text is sent when generating the video — the structured "video prompt" below is not appended.
- Under **AI Config → Video generation**, set the **API spec** to **`volcengine_omni`** (Volcengine Jimeng Seedance 2.0 multi-image reference) or **`kling_omni`** (Kling Omni). Seedance **2.x** clip length is snapped by the backend to **4–15 seconds**; Ark multi-image supports up to **9** reference images.
- **v1.2.7**: before each video generation, the config is checked for a match (`kling_omni`, or `volcengine_omni` + a Seedance 2.x model name); on mismatch a dialog explains the issue and offers to force-continue (falling back to the scene image / storyboard main image as reference). In **classic mode**, if a storyboard has no reference image you are prompted to generate the storyboard image first — plain text-only forced generation is not offered.
- You can also run the same Universal storyboard workflow with **Kling Omni** — see the inline notes on the AI Config page.

### Example Configuration

```
Provider: Volcengine
Base URL: https://ark.cn-beijing.volces.com/api/v3
API Key: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
Model: Doubao-pro-32k (text) / Doubao-seedream-4.5 (image) / Doubao-Seedance-1.0-pro-fast (video)
```

**Video generation parameters (optional):**
| Parameter | Notes | Default |
|------|------|--------|
| Resolution | `720p` / `1080p` / `480p` | `720p` |
| Video length | Seconds per storyboard clip (4 / 5 / 8 / 10s) | `5` |
| seed | Random seed — fixed seeds reproduce results | random |
| camera_fixed | Whether the camera is fixed | `false` |
| watermark | Whether to add a watermark | `false` |

---

## Locally Deployed Models (Ollama, etc.)

If you run an OpenAI-compatible model service locally or on your LAN (Ollama, LM Studio, vLLM, etc.):

```
Provider: Custom / OpenAI-compatible
Base URL: http://localhost:11434/v1   (Ollama example)
API Key: ollama   (or any string — local services usually don't validate it)
Model: qwen2.5:7b   (the model name you downloaded)
```

> ⚠️ Local models are only suitable for **text generation** — image and video generation usually need dedicated cloud APIs.

---

## Other OpenAI-Compatible Endpoints

Any endpoint supporting the OpenAI Chat Completions protocol works:

```
Base URL: https://your-api-endpoint/v1
API Key: your-api-key
Model: your-model-name
```

Common compatible providers: DeepSeek, SiliconFlow, Groq, OpenRouter, and others.

---

## One-Click Setup

On the "AI Config" page, click at the top:
- **"One-click Qwen setup"** — auto-creates text/image/video config templates for Alibaba Cloud DashScope
- **"One-click Volcengine setup"** — auto-creates text/image/video config templates for Volcengine
- **"One-click Agnes setup"** (v1.2.8+) — auto-creates text/image/video config templates for Agnes AI (`agnes-2.0-flash` / `agnes-image-2.1-flash` / `agnes-video-v2.0`)

After one-click setup, just fill in your API key — the other parameters are pre-filled — and click "Save".

---

## Image Hosting Config (v1.2.8+)

Some AI endpoints (e.g. Gemini image-to-image, Seedance 2.0 character verification) need local images uploaded to a public image host. Configure it in the `image_proxy` section of `backend-node/configs/config.yaml`:

```yaml
image_proxy:
  expire_hours: 2              # cache lifetime (hours)
  use_for_video: true
  upload_timeout_seconds: 180  # upload timeout (seconds), default 180
  upload_max_attempts: 2       # retry attempts on failure
  # upload_url: https://your-proxy.example.com/api/upload
```

If `upload_url` is not set, a built-in default relay is used. Cached URLs are probed for validity before use and re-uploaded automatically if expired.

---

## Connection Test

Each AI config record has a "Test" button on the right — clicking it sends a short request to verify the connection.  
A successful test shows a green message; a failure shows the specific error (e.g. auth failure, model not found).

---

## FAQ

### Q: What if my API key is wrong or expired?

Find the record on the "AI Config" page, click Edit, fix the API key, and save — it takes effect immediately.

---

### Q: Image generation reports "image size must be at least 3686400 pixels"

That's Volcengine's minimum pixel requirement for image generation. The system automatically computes a suitable resolution from the project's aspect ratio (minimum 2560×1440), so usually no action is needed. If it still errors, check whether a custom `size` parameter is configured.

---

### Q: Video generation reports "model does not exist"

Volcengine video models have API endpoint IDs that differ from their display names. Confirm the model is enabled in the Volcengine Ark console and that you use the correct model name. The system has built-in mappings for common model names, and both forms (display name / endpoint ID) are supported.

---

### Q: Generation is very slow — what can I do?

- Image generation usually takes 15–60 seconds
- Video generation usually takes 1–5 minutes (depending on length and resolution)
- Use models with a `turbo` or `fast` suffix to speed things up
- On frequent 429 rate limits, the system retries automatically — no manual action needed

---

[← Back to Project Home](../README.md)

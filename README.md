> **Arah baru (1 Des 2026):** repositori ini akan ditunjukkan ke Muse supaya Muse membangun Space drama di dalam aplikasinya. Mulai dari [muse-brief/README.md](muse-brief/README.md) dan [muse-brief/PROMPT.md](muse-brief/PROMPT.md). Kode aplikasi lama tetap utuh sebagai referensi pipeline.

<div align="center">

# 🎬 studiodrama

**Local AI short drama & comic drama generator — runs in the browser, fully open source, your data never leaves your machine**

*LocalMiniDrama · AI-powered short drama creator*

[![version](https://img.shields.io/badge/version-1.2.9-blue?style=flat-square)](https://github.com/xuanyustudio/LocalMiniDrama/releases)
[![license](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![platform](https://img.shields.io/badge/platform-Web-lightgrey?style=flat-square)](#-quick-start)
[![stack](https://img.shields.io/badge/Vue3%20%2B%20Node.js-informational?style=flat-square)](#-architecture)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](https://github.com/xuanyustudio/LocalMiniDrama/pulls)

**English · [Author's Story](docs/story.md)**

[![GitHub](https://img.shields.io/badge/GitHub-xuanyustudio%2FLocalMiniDrama-181717?logo=github&style=flat-square)](https://github.com/xuanyustudio/LocalMiniDrama)
[![Gitee](https://img.shields.io/badge/Gitee-bi__shang__a%2Flocalminidrama-C71D23?logo=gitee&style=flat-square)](https://gitee.com/bi_shang_a/localminidrama)
[![AtomGit](https://img.shields.io/badge/AtomGit-xuanyustudio%2FLocalMiniDrama-0052D9?style=flat-square)](https://atomgit.com/xuanyustudio/LocalMiniDrama)

[**🚀 Quick Start**](#-quick-start) · [**📖 Configure AI**](docs/configuration.md) · [**🗺 Canvas Docs**](docs/plans/2026-06-15-drama-canvas-workflow-plan.md)

</div>

---

## About This Fork

This branch (`web-only-en-xai`) is a **web-only, English-language** fork of [xuanyustudio/LocalMiniDrama](https://github.com/xuanyustudio/LocalMiniDrama) with an xAI-inspired theme. The Electron desktop app has been removed — the app runs entirely in the browser (backend on port 5679, frontend on port 3013). See [docs/upstream-sync.md](docs/upstream-sync.md) for how to sync with upstream.

---

<table>
<tr>
<td width="25%" align="center"><b>🔒 Local-first</b><br/>SQLite + local files, assets never go to the cloud</td>
<td width="25%" align="center"><b>🎬 Full pipeline</b><br/>Script → characters/scenes → storyboard → video</td>
<td width="25%" align="center"><b>🤖 Multi-model</b><br/>Qwen / Volcengine / Kling / Gemini and more</td>
<td width="25%" align="center"><b>🗺 Dual views</b><br/>List editing + canvas batch layout</td>
</tr>
</table>

There are plenty of AI short drama tools out there, but almost none that **run locally, work out of the box, and keep your assets off the cloud**.  
This project is built from scratch in pure JavaScript — plug in your own AI API keys and start generating complete AI short dramas.

> ✅ No subscription · ✅ Data stored locally · ✅ Multiple AI providers · ✅ Fully open source

---

## 📌 What's New (v1.2.9)

- 🆕 **In-drama assistant**: chat with the current drama from the drama page, production page, and canvas page (script, characters, scenes, storyboard, images); deletion requires confirmation
- 🔧 **Text models**: when multiple models are configured, the assistant now uses the default one instead of treating the whole list as a model name
- 🔧 **Web runtime**: this fork drops the Electron desktop shell — the app runs as a web app (see [About This Fork](#about-this-fork))

Full history → **[CHANGELOG.md](CHANGELOG.md)**

---

## Contents

- [Screenshots](#-screenshots)
- [Features](#-features)
- [Quick Start](#-quick-start)
- [AI Providers](#-ai-provider-support)
- [Architecture](#-architecture)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [Contact & Community](#-contact--community)

---

## 📸 Screenshots

<div align="center">
  <img src="project-screenshots/home-screenshot.png" alt="Home · project list" width="960"/><br/>
  <sub>Home · project cards at a glance, light mode</sub>
</div>

<br/>

<div align="center">
  <img src="project-screenshots/canvas-mode.png" alt="Canvas workflow · storyboard pipeline" width="960"/><br/>
  <sub>🆕 Canvas mode · storyboard pipeline visualization · edit/generate inside nodes · re-run whole workflow groups</sub>
</div>

<br/>

<table>
  <tr>
    <td align="center"><img src="project-screenshots/wuxia.png" alt="Drama management page" width="480"/><br/><sub>Drama management · episodes + asset library</sub></td>
    <td align="center"><img src="project-screenshots/wuxia-storyboard.png" alt="Storyboard editor page" width="480"/><br/><sub>Storyboard · one-click image + video generation</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="project-screenshots/new-4-grid-storyboard.png" alt="Character management page" width="480"/><br/><sub>Character generation · AI extracts and generates character portraits</sub></td>
    <td align="center"><img src="project-screenshots/professional-storyboard.png" alt="Pro storyboard parameters" width="480"/><br/><sub>Storyboard · pro video parameters (shot size / camera move / lighting / depth of field)</sub></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="project-screenshots/drama-scene-library.png" alt="Scene library for this drama" width="720"/><br/><sub>Scene library · one-click "Add to this episode" to reuse existing scene assets</sub></td>
  </tr>
</table>

---

## 🎬 AI-Generated Results

> The 3 clips below were generated by **this app's automatic workflow using Jimeng 1.0**, showing consistent character appearance across consecutive shots.

<table>
  <tr>
    <td align="center">
      <video src="project-screenshots/1.mp4" controls width="300"></video><br/>
      <sub>Shot 1 · Jimeng 1.0</sub>
    </td>
    <td align="center">
      <video src="project-screenshots/2.mp4" controls width="300"></video><br/>
      <sub>Shot 2 · consistent outfit</sub>
    </td>
    <td align="center">
      <video src="project-screenshots/3.mp4" controls width="300"></video><br/>
      <sub>Shot 3 · consistent character</sub>
    </td>
  </tr>
</table>

> 💡 Also supports Volcengine **Seedance 2.0**, Qwen Wanx, Vidu, Kling (incl. Omni), and more — newer models usually look better.

---

## ✨ Features

<details open>
<summary><b>🔄 Full creation pipeline (click to expand/collapse)</b></summary>

| Step | Feature | Notes |
|:----:|------|------|
| 1 | **Story generation** | Enter a premise + style, AI generates a multi-episode script |
| 2 | **Script editing** | Manage episodes, freely edit script text |
| 3 | **Character generation** | AI extracts the character list, generates a portrait for each |
| 4 | **Scene generation** | Scenes are auto-extracted from the script, background images generated |
| 5 | **Prop generation** | Props extracted from the script or added manually, prop images generated |
| 6 | **Storyboard generation** | Per-episode storyboard scripts, auto-generated (shot size / camera move / dialogue) |
| 7 | **Image/video generation** | Generate still frames and video clips shot by shot |
| 8 | **Video assembly** | All storyboard clips are auto-merged into the finished episode file |

</details>

<details>
<summary><b>⚡ One-click pipeline · project management · storyboard editing</b></summary>

- **One-click generate / complete & generate**: fully automatic from characters to assembled video; intelligently skips existing content
- **Auto-retry on failure**: up to 3 attempts per step to handle rate limits; live progress and error logs
- **Project ZIP export/import** · **global asset library** · **16:9 / 9:16 / 1:1 aspect ratios**
- **Classic / Universal storyboard** · **`@ImageN` multi-image references** · **tail-frame continuity** · **export storyboard as HTML**
- **Image/video prompts** fully editable · manually upload/drag-and-drop reference images

</details>

### 🗺 Canvas Workflow (LibTV-style)

Production page / drama detail → **Canvas mode** (`/film/:id/canvas`), sharing the **same data** as list mode:

| Capability | Notes |
|------|------|
| Vertical pipeline | One shot per row: classic "text → first/tail frame → video"; universal "universal storyboard text → video" |
| Script nodes | Edit the script directly from the canvas, AI-generate stories, extract characters/scenes/props |
| Node action panel | Click below a node to edit/generate, no need to keep switching to the list |
| Right-click / toolbar | New shot, episode, character, scene, prop; drag-select to create a workflow |
| Workflow groups | Select shots → create workflow → **re-run the whole group** (image/video/narration selectable) |
| Persistent layout | Drag to save positions; curved connectors; left-drag select, middle/right-drag pan |

See the screenshots [above](#-screenshots) · 📖 [Full canvas workflow docs](docs/plans/2026-06-15-drama-canvas-workflow-plan.md)

### 🤖 AI Config · 🌓 Light/Dark Theme · Custom Prompts

Three model types configured independently (image / video / text); one-click setup for Qwen / Volcengine; 9 prompt categories can be customized and overridden.

---

## 🚀 Quick Start

> Node.js ≥ 18

```bash
git clone https://github.com/tiodwiki/studiodrama.git
cd studiodrama

# Backend (port 5679)
cd backend-node && npm install
cp configs/config.example.yaml configs/config.yaml   # fill in your API keys
npm run migrate && npm start

# Frontend (port 3013, new terminal)
cd frontweb && npm install && npm run dev
```

Open `http://localhost:3013` in your browser, or double-click **`run_dev.bat`** in the repo root to start both with one click.

📖 [Detailed dev / packaging / Docker guide](docs/quickstart.md) · [AI configuration guide](docs/configuration.md)

---

## 🤖 AI Provider Support

| Provider | Text | Image | Video |
|--------|:----:|:----:|:----:|
| Alibaba Cloud DashScope (Qwen) | ✅ | ✅ | ✅ |
| Volcengine (Doubao / Seedance 2.0) | ✅ | ✅ | ✅ |
| Kling AI (incl. Omni) | — | ✅ | ✅ |
| Agnes AI | ✅ | ✅ | ✅ |
| Google Gemini (Imagen / Veo) | — | ✅ | ✅ |
| Vidu | — | — | ✅ |
| NanoBanana (incl. proxy) | — | ✅ | — |
| Local Ollama and other OpenAI-compatible APIs | ✅ | — | — |
| Other OpenAI-compatible endpoints | ✅ | ✅ | — |

---

## 🏗 Architecture

```
LocalMiniDrama/
├── backend-node/     # Express + SQLite, generation / assembly / import-export
├── frontweb/         # Vue 3 + Element Plus + @vue-flow/core
│   └── views/        # FilmList · DramaDetail · FilmCreate · DramaCanvas
└── docs/             # Docs and plans
```

| Layer | Tech |
|----|------|
| Frontend | Vue 3 · Vite · Element Plus · Pinia · @vue-flow/core |
| Backend | Node.js · Express · SQLite (better-sqlite3) |

---

## 🗺 Roadmap

| Status | Plan | Notes |
|:----:|------|------|
| ✅ | Seedance 2.0 + Universal mode | Multi-image `@ImageN` · `universal_segment_text` |
| ✅ | Canvas workflow | List/canvas dual views · group re-run · node panels |
| 📋 | **Scene image → panorama** | AI-expands a scene reference into an ultra-wide/360° panorama for wide shots, camera moves, and the scene library |
| 📋 | Free storyboard reference upload | Any image as a storyboard reference |
| 📋 | Free reference selection | Manually pick character/scene references when generating images |
| 📋 | Grid image → video | Multi-frame grid as video input (some models already support it) |

> Claim a feature or suggest one → [New Issue](https://github.com/xuanyustudio/LocalMiniDrama/issues/new)

<details>
<summary><b>📋 Highlights from earlier versions (v1.2.3 and before)</b></summary>

- **v1.2.3** Storyboard narration · export narration SRT
- **v1.2.2** Continuous-frame mode · novel/long-text import · ffmpeg auto-extract
- **v1.2.1** Kling · video history versions · scenes/props "Add to this episode"
- **v1.1.x** Multi-episode scripts · AI concurrency · quad-grid · batch image/video generation …

See **[CHANGELOG.md](CHANGELOG.md)** for details.

</details>

---

## 🎯 Who It's For

| User | Scenario |
|------|------|
| 📹 Content creators | Batch-produce AI short dramas / comic dramas |
| 🔒 Privacy-conscious | Scripts and assets stay entirely on your machine |
| 🛠 Developers | Extend it, plug in new AI providers |
| 🌱 Beginners | Low-cost way to try the full AI video pipeline |

---

## 🤝 Contributing

- 🐛 [Report a bug](https://github.com/xuanyustudio/LocalMiniDrama/issues/new)
- 💡 [Suggest a feature](https://github.com/xuanyustudio/LocalMiniDrama/issues/new)
- 🔧 Fork → PR
- ⭐ **Star** the project to help more people find it

**Suggested GitHub repo Topics** (add in repo Settings → Topics, to make it searchable):  
`ai-video` `short-drama` `storyboard` `vue3` `local-first` `seedance` `comic-drama`

---

<details>
<summary><b>☕ Buy me a coffee</b></summary>

The project is fully open source with no subscription. If it helped you, tips are welcome (voluntary, and they don't affect how issues/PRs are handled):

<table>
  <tr>
    <td align="center"><img src="project-screenshots/weixinpay.jpg" alt="WeChat Pay tip QR code" width="200"/><br/><sub>WeChat Pay</sub></td>
    <td align="center"><img src="project-screenshots/ali.jpg" alt="Alipay tip QR code" width="200"/><br/><sub>Alipay</sub></td>
  </tr>
</table>

</details>

---

## 💬 Contact & Community

[Author's story & notes](docs/story.md) · WeChat community group (QR codes are in the repo's `project-screenshots/` directory)

> Group QR codes are valid for about 7 days; if expired, add the author on WeChat to be invited.

---

## 📄 License

[MIT](LICENSE)

---

<div align="center">

**If this project helped you, please give it a ⭐ Star — that's the biggest encouragement for the author!**

[📖 Quick Start Docs](docs/quickstart.md) · [🗺 Canvas Docs](docs/plans/2026-06-15-drama-canvas-workflow-plan.md)

</div>

# Quick Start / Developer Guide

**Navigation: [Project Home](../README.md) | [English](en.md) | [AI Configuration](configuration.md) | [Version History](changelog.md)**

---

## Contents

- [Running in Dev Mode](#running-in-dev-mode)
  - [Requirements](#requirements)
  - [Start the Backend](#1-start-the-backend)
  - [Start the Frontend](#2-start-the-frontend)
  - [One-Click Start Scripts](#3-one-click-start-scripts)
- [Configuration](#configuration)
- [Database & Data Directories](#database--data-directories)
- [FAQ](#faq)

---

## Running in Dev Mode

This fork is web-only — there is no exe installer. You run the backend and frontend directly.

### Requirements

| Dependency | Version |
|------|----------|
| Node.js | >= 18 |
| npm | bundled with Node.js |
| Git | any version |

---

### 1. Start the Backend

```bash
cd backend-node

# Install dependencies
npm install

# Copy the config template
cp configs/config.example.yaml configs/config.yaml
# Windows PowerShell:
# copy configs\config.example.yaml configs\config.yaml

# Edit config.yaml and fill in your AI API URLs and keys (see the config guide)

# First run: initialize the database
npm run migrate

# Start the service (default port 5679)
npm start

# Dev mode (hot reload)
npm run dev
```

When the backend starts successfully, the terminal prints:
```
Server started on port 5679
```

---

### 2. Start the Frontend

**Open a new terminal window:**

```bash
cd frontweb

# Install dependencies
npm install

# Start the dev server (default port 3013, proxies to backend 5679)
npm run dev
```

Open `http://localhost:3013` in your browser.

---

### 3. One-Click Start Scripts

The repo root provides one-click scripts that **start the backend and frontend together**:

**Windows (double-click):**
```
run_dev.bat
```

**PowerShell:**
```powershell
.\run_dev.ps1
```

The scripts start the backend (port 5679) and frontend (port 3013) in two separate windows and open the browser automatically.

---

## Configuration

The config file is at `backend-node/configs/config.yaml`.

Key settings:

```yaml
server:
  port: 5679          # backend port

database:
  path: ./data/drama_generator.db   # SQLite database path

storage:
  local_path: ./data/storage        # local storage dir for generated images/videos

language: en          # UI and prompt language (en only)

style:
  default_style: realistic           # default art style
  default_image_ratio: "16:9"        # default image aspect ratio
  default_video_ratio: "16:9"        # default video aspect ratio
```

AI services are managed in the app's "AI Config" page — no need to edit YAML by hand.  
See the → [AI Configuration Guide](configuration.md) for details.

---

## Database & Data Directories

| Path | Notes |
|------|------|
| `backend-node/data/drama_generator.db` | SQLite database (dev mode) |
| `backend-node/data/storage/` | Generated images and videos |

> ⚠️ Back up the `data/` directory before upgrading; the database runs migrations automatically on startup, so manual steps are usually unnecessary.

---

## FAQ

### Q: The backend fails to start with `Cannot find module 'better-sqlite3'`

```bash
cd backend-node
npm install
```

If it still fails, your Node.js version may be incompatible — upgrade to >= 18.

---

### Q: The frontend reports `Failed to fetch` or API requests return 404

Make sure the backend is running (the terminal shows `Server started on port 5679`) and the frontend proxy points at the right port.  
Check the `proxy` config in `frontweb/vite.config.js` and confirm the target is `http://localhost:5679`.

---

### Q: Where are generated images/videos saved?

Dev mode: `backend-node/data/storage/`

Directory layout:
```
storage/
├── images/        # storyboard images
├── characters/    # character images
├── scenes/        # scene images
├── videos/        # generated video clips
└── merged/        # assembled full videos
```

---

### Q: How do I back up / migrate project data?

**Option 1 (recommended)**: on the app home page, click "Export" on a project card to download a ZIP project file, then import it on the new machine.

**Option 2**: back up the entire `data/` directory and copy it to the same location on the new machine.

---

### Q: Does it support Mac / Linux?

The backend (Node.js) and frontend (Vue 3) are cross-platform in theory, but only Windows has been tested so far.  
PRs adding Mac / Linux support are welcome.

---

[← Back to Project Home](../README.md)

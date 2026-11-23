# web2 - Single-Page AI Video Generation

A frontend project alongside the existing `web`, implementing the complete **single-page** flow from story to finished video, connecting to the existing Node backend `backend-node`.

**Package version:** `1.2.9` (matches [CHANGELOG](../CHANGELOG.md) in the repo root)

## Feature Flow

1. **Story generation**: enter a synopsis + style/type → create a project and save the first episode's script
2. **Script generation**: edit the script, title/language/storyboard style → save
3. **Character generation**: AI generates a character list → each character can be visualized with "AI Generate" (using the image model configured below)
4. **Prop generation**: extract from the script / add manually → each prop can get an image with "AI Generate"
5. **Scene generation**: extract scenes from the script → each scene can get an image with "AI Generate"
6. **Storyboard generation**: generate storyboards for the current episode
7. **Video config**: resolution, music, sound effects, quality, subtitles, watermark; **AI model config** (image generation model, video generation model)
8. **Generate video**: submit a merge task

## Running

```bash
# Install dependencies
npm install

# Develop (default port 3013, proxies to backend 5679)
npm run dev

# Build
npm run build
```

Start `backend-node` first (e.g. `http://localhost:5679`) and make sure the proxy target in `vite.config.js` matches the backend.

## Tech Stack

- Vue 3 + Vite
- Element Plus
- Pinia
- Vue Router
- Axios
- Pure JavaScript (no TypeScript)

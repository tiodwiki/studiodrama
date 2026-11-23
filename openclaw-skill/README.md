# LocalMiniDrama OpenClaw Skill

Let users control LocalMiniDrama through natural language in OpenClaw, covering the full AI short drama pipeline from script to finished film.

## Version

`1.1.0` — full backend API coverage, fixed path prefixes, added character/scene/prop management, AI config, project import/export, novel import, and more.

## Installation

### Option 1: Local Install

```bash
# Copy to the OpenClaw workspace skills directory
cp -r ./openclaw-skill ~/.openclaw/workspace/skills/local-mini-drama
```

### Option 2: Publish to SkillHub / ClawHub (later)

```bash
skillhub publish ./openclaw-skill
```

## Configuration

### Cloud Server Users

```bash
openclaw skill config local-mini-drama --set base_url=http://your-server-IP:5679
```

### Local Machine Users (requires LAN exposure / tunneling)

```bash
# Assuming you bound localhost:5679 with cpolar
openclaw skill config local-mini-drama --set base_url=https://xxx.cpolar.io
```

### Optional Settings

```bash
# Default aspect ratio (16:9 landscape / 9:16 portrait / 1:1 square)
openclaw skill config local-mini-drama --set default_aspect_ratio=9:16

# Default duration of a single video clip (seconds)
openclaw skill config local-mini-drama --set default_video_duration=5
```

## Usage

Just chat in OpenClaw to trigger it:

| User input | Triggered action |
|---------|---------|
| "Create a xianxia short drama for me" | Create project + stream-generate script |
| "Generate a modern romance short drama about..." | Full flow: create + script + characters + storyboards + images + videos |
| "Generate this episode's storyboards" | Generate storyboards for the current episode |
| "Batch-generate images" | Batch image generation |
| "Batch-generate videos" | Batch video generation |
| "Assemble this episode's video" | Trigger video assembly |
| "Is this episode ready?" | Query assembly progress |
| "Generate an image for Li Xiaoyao" | Generate a character portrait |
| "Export this project" | Export ZIP |
| "I have a novel — make a short drama from it" | Novel import + generation |
| "Set up Qwen for me" | AI config management |

## API Coverage (v1.1.0)

| Module | Coverage |
|------|---------|
| Drama CRUD | ✅ Complete |
| Script generation (streaming / non-streaming) | ✅ Complete |
| Character management + generation | ✅ Complete |
| Scene management + generation | ✅ Complete |
| Prop management + generation | ✅ Complete |
| Storyboard generation + management | ✅ Complete |
| Image generation | ✅ Complete |
| Video generation | ✅ Complete |
| Video assembly | ✅ Complete |
| Project import/export | ✅ Complete |
| Novel import | ✅ Complete |
| AI config management | ✅ Complete |
| Global settings | ✅ Complete |
| Character/scene/prop libraries | ✅ Complete |
| Content improvement (translate / originalize / mix-cut) | ✅ Complete |
| Async task queries | ✅ Complete |

## File Structure

```
openclaw-skill/
├── SKILL.md       # Main skill file (YAML frontmatter + full API instructions)
├── skill.json     # Manifest
├── tools.json     # Tool definitions
└── README.md      # This file
```

## Main Changes vs v1.0.0

1. **Fixed API paths**: all paths now include the `/api/v1` prefix
2. **New trigger words**: expanded from 5 to 30+
3. **New AI config management**: configure/test/preset API keys
4. **New character/scene/prop libraries**: global asset library management
5. **New project import/export**: ZIP project files
6. **New novel import**: auto-generate the drama structure from novel text
7. **New advanced storyboard operations**: polish prompts, upscale, frame prompts, batch-infer camera parameters
8. **New content improvement**: one-click translate for overseas release, originalization, mix-cut
9. **Improved async task polling strategy**: explicit polling intervals and timeout handling
10. **New skill config options**: `default_aspect_ratio`, `default_video_duration`

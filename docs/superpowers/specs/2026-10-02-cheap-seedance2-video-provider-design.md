# Low-Cost Seedance2 Video Provider Preset Design

Date: 2026-10-02  
Status: Finalized (pending implementation)

## Background

After the user connected the [ohmybb Video Workbench API](https://workbench.ohmybb.xyz/docs/api), task submission/polling succeeds, but the finished video URL is an authenticated `/v1/videos/{id}/content`. The browser `<video>` tag and the current local download both send no `Authorization`, so it can't play. Manual configuration is also error-prone: endpoints can mismatch, and the Sora default duration tiers (4/8/12) conflict with the provider's tiers (5/10/15).

Goal: add a "Low-Cost Seedance2" preset to the video providers in AI Config, so the user only needs to fill in the API key; Base URL, protocol, models, duration/resolution mapping, and authenticated local download are all handled automatically.

## Decision Summary

| Decision | Choice |
|------|------|
| Upstream API | Section 9 of the docs: **Sora-compatible** (`/api/openai`) |
| Implementation | Preset provider + **reuse the existing `sora` protocol** + provider-specific handling |
| Durations | Auto-mapped to 5/10/15 for this provider |
| Authenticated download | Enabled **only** for this new provider |

## Provider Preset

| Item | Value |
|----|-----|
| Display name | Low-Cost Seedance2 |
| Internal id | `cheap_seedance2` |
| Service type | `video` |
| `api_protocol` | `sora` |
| Base URL | `https://workbench.ohmybb.xyz/api/openai` |
| Submit endpoint | `/v1/videos` (can be left empty — Sora default applies) |
| Query endpoint | `/v1/videos/{taskId}` (can be left empty — Sora default applies) |
| Model list | `wb-seedance-2-fast`, `wb-seedance-2.5` |
| Default model | `wb-seedance-2-fast` |

### Frontend Changes

File: `frontweb/src/components/AIConfigContent.vue`

1. Add an item to `providerConfigs.video`: `{ id: 'cheap_seedance2', name: 'Low-Cost Seedance2', models: [...] }`
2. `providerProtocolMap.cheap_seedance2 = 'sora'`
3. `getBaseUrlForProvider`: `cheap_seedance2` → `https://workbench.ohmybb.xyz/api/openai`
4. When this provider is selected: protocol, Base URL, and model are auto-filled; endpoints can be left empty or filled with the defaults above

The user only needs to fill in the API key (`vw_…`) and save.

### Backend Changes (config defaults)

File: `backend-node/src/services/aiConfigService.js` (if it has logic that fills in default endpoints per provider)

- When `cheap_seedance2` is detected, use the same defaults as Sora/openai video: `/v1/videos` and `/v1/videos/{taskId}` (if the current logic already covers this via `api_protocol=sora`, no need to repeat it)

## Duration & Resolution Mapping

Only when `provider === 'cheap_seedance2'` (case-insensitive), override the generic Sora 4/8/12 durations and Sora size table inside `callSoraVideoApi` (or just before the call).

### Duration

| Requested seconds | `wb-seedance-2-fast` | `wb-seedance-2.5` |
|----------|----------------------|-------------------|
| ≤5 | 5 | 5 |
| 6–10 | 10 | 10 |
| ≥11 | 15 | 10 (no 15s tier) |
| Not passed | 10 | 10 |

`seconds` is still written as a string in multipart (same as existing Sora).

### Resolution

| Ratio | size |
|------|------|
| 16:9 | `1280x720` |
| 9:16 | `720x1280` |
| 1:1 | `1024x1024` |
| 4:3 | `960x720` |
| 3:4 | `720x960` |
| Other | `1280x720` |

Reference images: keep the existing Sora `input_reference` multipart logic; if the provider has image-size requirements, the existing resize-to-target-`size` behavior can be reused.

## Authenticated Download of the Finished Video

### Problem

The `video_url` returned by a task points to a same-origin `/content` URL that requires `Authorization: Bearer <api_key>`. The current `downloadVideoToLocal` does a bare `GET`.

### Behavior

1. Polling stays on the existing Sora branch and parses out `video_url`.
2. When `finalizeSuccessfulVideo` → `downloadVideoToLocal` runs: if the task's config `provider` is `cheap_seedance2`, the download request carries `Authorization: Bearer ${api_key}`.
3. On successful download: write `local_path`, and the frontend plays `/static/...`.
4. On download failure (401/404, etc.): log it (noting "authenticated download failed"); for this provider, do **not** mark the task as playable, and do **not** hand the authenticated remote URL to the frontend as a `<video src>` (to avoid a black-screen false success). The `video_url` may be kept for debugging, but with an empty `local_path` the status must let the user see the failure or retry the download.

### How to Pass It

Prefer extending `downloadVideoToLocal(storagePath, videoUrl, videoGenId, log, projectSubdir, options?)`, with `options` containing `{ apiKey }` or `{ authHeader }`; `finalizeSuccessfulVideo` / the call chain decides whether to pass it based on config.provider. Avoid changing download behavior globally for other providers.

### Explicitly Out of Scope

- Don't send the key for all same-origin `/content` URLs (only this provider)
- Don't auto-append `?compat=1` (H.265 compatibility transcoding); that can be a separate request later

## Error Handling

| Scenario | Behavior |
|------|------|
| Key invalid / not filled in | Submit or download returns 401 → task fails, prompt to check the API key |
| Upstream still returns 400 after mapping | Pass through the provider's error message |
| Task failed / insufficient quota | Use the existing polling failure path |
| Finished video download 401/404 | Don't mark as playable; log clearly that the authenticated download failed |
| `wechat_unbound` | Pass through the message (free accounts need to bind WeChat on the web) |

## Test Plan

1. UI: after selecting "Low-Cost Seedance2", Base URL / `api_protocol` / models are auto-filled correctly.
2. Unit: duration mapping table (incl. 2.5 having no 15s tier, default 10 when not passed).
3. Unit: download requests for this provider include `Authorization`; other providers' download requests don't.
4. (When quota is available) End-to-end: generate → poll to completed → local download succeeds → `/static` plays.

## Files Involved (expected)

- `frontweb/src/components/AIConfigContent.vue` — preset, protocol, Base URL
- `backend-node/src/services/videoClient.js` — provider-specific duration/resolution in Sora submit
- `backend-node/src/services/videoService.js` — download with key, parameter passing in the call chain
- Optional: `backend-node/src/services/aiConfigService.js` — default endpoints
- Optional: `backend-node/test/*.test.js` — mapping and download auth unit tests

## Non-Goals

- Don't implement a separate native `/api/v1/videos` protocol
- Don't change other Sora relay providers' default 4/8/12 behavior
- Don't build a generic video proxy playback endpoint

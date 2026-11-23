# Low-Cost Seedance2 Implementation Plan

Date: 2026-10-02  
Spec: `docs/superpowers/specs/2026-10-02-cheap-seedance2-video-provider-design.md`

## Tasks

1. **Frontend preset** — `AIConfigContent.vue`: vendor item, protocol, Base URL, clear endpoints when selected (use Sora defaults)
2. **Backend default endpoint** — `aiConfigService.js`: `cheap_seedance2` → `/v1/videos` + `/v1/videos/{taskId}`
3. **Duration/resolution mapping** — `videoClient.js`: export mapping functions; `callSoraVideoApi` uses them when the provider is `cheap_seedance2`
4. **Build content URL when completed without URL** — Sora polling: when `cheap_seedance2` is completed with no `video_url`, build `{base}/v1/videos/{id}/content`; relative `video_url` paths resolve against the Base origin
5. **Authenticated download** — `videoService.js`: `downloadVideoToLocal` optionally takes a Bearer token; `finalizeSuccessfulVideo` requires a successful local download for this provider, otherwise the task fails
6. **Unit tests** — `test/cheapSeedance2Video.test.js` for the mapping and content URL

## Acceptance

- The user only needs to fill in the Key to submit
- Durations land on 5/10/15
- The finished video lands in `/static` and plays

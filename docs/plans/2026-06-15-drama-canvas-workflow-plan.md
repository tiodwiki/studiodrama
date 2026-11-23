# Comic Drama Canvas Workflow (LibTV-Style) Implementation Plan

> Goal: On top of LocalMiniDrama's existing `project.json` / SQLite data, add a LibTV-style infinite canvas view; list mode (FilmCreate) and canvas mode as two views over a single data source.

**Last updated**: 2026-06-15 (Phase D: interaction improvements, media alignment, Universal mode)

## Design Principles

1. **Source of truth unchanged**: characters, storyboards, images, and videos stay in the existing tables and `project.json` structure.
2. **The canvas is a view layer**: it additionally persists `drama.metadata.canvas_layout` (coordinates, viewport) and `workflow_groups` (workflow groups).
3. **Old JSON compatibility**: auto-layout when there's no `canvas_layout`; import/export ignores unknown metadata fields, so old versions still work.
4. **Alignment with list mode**: the canvas reads storyboard images/videos/first-tail frames/universal segments with the same logic as `FilmCreate.vue` (via the `/images` and `/videos` APIs + `storyboardMedia.js`).
5. **Tech stack**: Vue 3 + `@vue-flow/core` ^1.48 (consistent with Element Plus / Pinia).

---

## Phase A: Read-Only Canvas MVP (done)

### Deliverables

- [x] Route `/film/:id/canvas`
- [x] "Canvas Mode" entry at the top of `FilmCreate` / `DramaDetail`
- [x] `dramaCanvasAdapter.js`: `drama` API data → auto-laid-out nodes/edges
- [x] `DramaCanvas.vue`: pan/zoom, minimap, episode filter
- [x] Double-click a storyboard node → jump to list mode at that episode

---

## Phase B: Layout Persistence + Asset Sidebar Interaction (done)

### Deliverables

- [x] Nodes are draggable, with debounced saving of `metadata.canvas_layout` (PUT `/dramas/:id/canvas-layout`)
- [x] On ZIP export, `canvas_layout` is written into `drama.metadata`
- [x] Clicking the left asset library highlights linked storyboards and edges
- [x] Two-way canvas ↔ list mode entries, keeping the episode filter query
- [x] Storyboard nodes show generation status, auto-polling to refresh while generating

---

## Phase C: Workflow Orchestration (Group Re-Run) (done)

### Deliverables

- [x] Drag-select / Ctrl-multi-select storyboards → "Create Workflow"
- [x] `metadata.workflow_groups` persisted (exported with the project)
- [x] Pipeline config: generate image → generate video → voiceover (selectable)
- [x] "Re-Run Group" executes in the group's storyboard order
- [x] Storyboard nodes show their workflow tag

### Data Structure (as implemented)

```json
{
  "canvas_layout": {
    "version": 1,
    "viewport": { "x": 0, "y": 0, "zoom": 0.75 },
    "nodes": { "sb:12": { "x": 360, "y": 144 } },
    "updated_at": "2026-06-15T12:00:00.000Z"
  },
  "workflow_groups": [
    {
      "id": "wg-1700000000-abc123",
      "title": "Scene 1 batch",
      "storyboard_ids": [12, 13, 14],
      "pipeline": ["image", "video", "audio"],
      "created_at": "2026-06-15T12:00:00.000Z"
    }
  ]
}
```

> Note: the early draft's `node_refs` became `storyboard_ids` (only storyboard IDs are stored; media nodes are generated dynamically by the adapter).

---

## Phase D: Interaction & Media Alignment (2026-06-15, done)

### Deliverables

#### 1. Edges & Layout

- [x] Edges changed to Vue Flow bezier curves (`type: default`, `curvature: 0.62`)
- [x] **Default layout changed to vertical**: each storyboard takes one row, top to bottom; within a row the "storyboard → media chain" still expands horizontally
- [x] The storyboard order chain now connects top-to-bottom (`chain-out` / `chain-in` anchors)

#### 2. In-Node Action Panels (no need to switch to list mode)

- [x] Click a storyboard / media / asset node to expand an action panel below; click empty canvas to close
- [x] Storyboard panel: edit action, dialogue, prompts; save / polish / generate image / generate video / voiceover
- [x] Media panel: preview + re-run the corresponding step
- [x] Asset panel: info display + generate reference image + highlight linked storyboards
- [x] Panel areas are `nodrag nopan` to avoid conflicting with canvas dragging

#### 3. Media Reading Aligned with List Mode

- [x] `useCanvasStoryboardMedia.js`: batch-fetches `/images` and `/videos` per episode on canvas entry
- [x] `storyboardMedia.js`: first frame / tail frame / main image / video resolution (aligned with `FilmCreate.getSbFirstImage`, etc.)
- [x] Backend `dramaService.rowToStoryboard` now includes the `first_frame_*` and `last_frame_*` fields
- [x] First/tail frame mode: the canvas shows **first frame** + **tail frame** image nodes (`sbimg-first` / `sbimg-last`)
- [x] Video generation from the canvas passes `first_frame_url` / `last_frame_url`

#### 4. Universal Mode (`creation_mode === 'universal'`)

- [x] Empty storyboard image nodes are not shown
- [x] Pipeline: `storyboard → universal segment → video` (node `sbuni:{id}`, kind `universal`)
- [x] Storyboard cards show a "Universal" badge; the action panel edits `universal_segment_text` and hides the image generation entry

#### 5. Drag-Select & Workflow Interaction Fixes

- [x] Vue Flow 1.48 removed `selection-on-drag`; `:selection-key-code="true"` now enables left-drag selection
- [x] `:pan-on-drag="[1, 2]"`: left-drag selects, middle/right-drag pans the canvas

---

## Default Layout Rules (2026-06-15)

```
┌─────────────────────────────────────────────────────────────────┐
│ Top bar: List mode | Episodes | Workflow bar (create/select/re-run group/delete) │
├──────────────┬──────────────────────────────────────────────────┤
│ Asset library│  Episode 1                                        │
│ 👤 Characters │  [SB#1] ─→ [Text] ─→ [First frame] ─→ [Tail frame] ─→ [Video] │
│ 🏞 Scenes    │  [SB#2] ─→ ...          (vertical, one shot per row) │
│ 🎭 Props     │  [SB#3] ─→ [Universal segment] ─→ [Video]  (Universal mode) │
│ Workflow list│                                                   │
└──────────────┴──────────────────────────────────────────────────┘
```

- Left column (x≈48): characters / scenes / props + workflow list
- Right column (x≥360): episode titles + vertical storyboard rows; media nodes arranged horizontally within a row
- Dashed lines (green): asset → storyboard
- Solid lines (purple/blue): storyboard → media, storyboard ↓ storyboard (order chain)
- Curves: all edges are bezier curves

> Projects that already have a `canvas_layout` keep their saved coordinates; clearing `canvas_layout.nodes` in metadata restores the new default vertical layout.

---

## Node ID Conventions

| ID format | Meaning |
|---------|------|
| `char:{id}` | Character |
| `scene:{id}` | Scene |
| `prop:{id}` | Prop |
| `episode:{id}` | Episode title |
| `drama:header` | Project title |
| `sb:{id}` | Storyboard |
| `sbtxt:{id}` | Storyboard text summary (classic mode) |
| `sbuni:{id}` | Universal segment (Universal mode) |
| `sbimg:{id}` | Storyboard image (classic single image) |
| `sbimg-first:{id}` | First frame image (first/tail frame mode) |
| `sbimg-last:{id}` | Tail frame image (first/tail frame mode) |
| `sbvid:{id}` | Storyboard video |
| `sbaud:{id}:dialogue` | Dialogue audio |

---

## User Guide

### Basic Canvas Operations

| Action | Effect |
|------|------|
| Left-drag on **empty space** | Select multiple storyboards |
| Ctrl + click a storyboard | Multi-select / deselect |
| Middle / right-drag | Pan the canvas |
| Scroll wheel | Zoom |
| Click a node | Expand the action panel below |
| Click empty space | Close the action panel |
| Double-click a storyboard | Jump to list mode at that spot |
| Drag a node | Save the layout (debounced) |

### Workflows (Batch Generation)

1. Drag-select or Ctrl-select multiple **storyboard nodes** (cards with `#N`, not media child nodes)
2. Check the steps: generate image / generate video / voiceover (for Universal mode storyboards, only check video)
3. Click **Create Workflow** and enter a name
4. Select the group in the **Select Workflow** dropdown (or the left list)
5. Click **Re-Run Group**: executes in the group's storyboard order; stops if one shot fails
6. **Delete Workflow** only deletes the group config, not the storyboards or media

### Classic / First-Tail Frame / Universal Pipeline Views

| Mode | Canvas media chain |
|------|------------|
| Classic | Text → storyboard image → video → (audio) |
| First/tail frame (`metadata.storyboard_use_first_last_frame`) | Text → first frame → tail frame → video → (audio) |
| Universal (`creation_mode: universal`) | Universal segment → video → (audio) |

---

## File Structure

```
frontweb/src/
  views/DramaCanvas.vue
  composables/
    useCanvasContext.js          # provide/inject canvas context
    useCanvasStoryboardMedia.js  # batch-load images/videos
    useCanvasWorkflowRunner.js   # single-step/group generation (exports runImageStep, etc.)
  utils/
    dramaCanvasAdapter.js        # drama → Vue Flow graph
    canvasLayout.js              # layout parsing/persistence
    canvasWorkflow.js            # workflow_groups CRUD
    storyboardMedia.js           # first frame/tail frame/video URL resolution (aligned with list mode)
    mediaUrl.js
  components/dramaCanvas/
    CanvasAssetNode.vue
    CanvasAssetPanel.vue
    CanvasEpisodeNode.vue
    CanvasDramaHeaderNode.vue
    CanvasLabelNode.vue
    CanvasStoryboardNode.vue
    CanvasStoryboardPanel.vue
    CanvasMediaNode.vue
    CanvasMediaPanel.vue

backend-node/src/services/
  dramaService.js                # rowToStoryboard includes first/tail frame fields
```

### API

- `GET /api/v1/dramas/:id` — project data (incl. metadata)
- `PUT /api/v1/dramas/:id/canvas-layout` — save `canvas_layout` and/or `workflow_groups`
- `GET /api/v1/images?storyboard_id=` — canvas loads the storyboard image list
- `GET /api/v1/videos?storyboard_id=` — canvas loads the storyboard video list

---

## Vue Flow Config Notes

```vue
<VueFlow
  :selection-key-code="true"
  :pan-on-drag="[1, 2]"
  :pan-on-scroll="true"
  :elements-selectable="true"
/>
```

> **Do not use** the deprecated `selection-on-drag` (@vue-flow/core 1.41+ removed it; setting it has no effect).

---

## Risks & Mitigations

| Risk | Mitigation |
|------|------|
| Too many storyboards make the canvas too long | Episode filter + fitView + minimap + vertical one-shot-per-row |
| metadata merge overwrites | Merge existing metadata on update |
| Canvas/list media mismatch | Route everything through `storyboardMedia.js` + the images/videos APIs |
| Accidental image generation in Universal mode | Universal storyboards hide image generation; workflow checkboxes are the user's call |
| Drag-select not working | Drag from empty space; or Ctrl-click to multi-select |
| Vue Flow bundle size | Canvas route is lazy-loaded |

---

## Future Options / TODO

### Canvas & Workflows

- [ ] Polish / stream-edit Universal segments inside the canvas in Universal mode
- [ ] Visual drag-to-reorder of storyboards inside a workflow group
- [ ] Node virtualization when showing multiple episodes (render only the viewport)
- [ ] Generate first/tail frame images separately in the canvas (via the frame-prompt module, matching list mode's full capability)
- [ ] Add a short help tooltip to the top-bar workflow area

### Scenes & Assets

- [ ] **Scene image → panorama**: based on an existing scene reference/background image, AI-expands or generates an ultra-wide/360° panorama; usable for scene library display, wide-shot camera move reference in storyboards, and as the environment image for Universal mode `@ImageN`; needs evaluation of how it connects with the existing `scenes` table, `generateImage`, and four-view flows

### Other

- [ ] Free storyboard reference-image upload (list mode already has partial capability; unify the entry on the canvas side)
- [ ] Free reference-image selection (manually pick character/scene references when generating storyboard images)

# Custom Visual Style Design

Date: 2026-08-06  
Status: Confirmed

## Background

A drama's "visual style" can currently only be picked from a preset list. The backend `mergeCfgStyleWithDrama` already supports non-preset text, but the frontend StylePicker / DramaDetail have no custom entry; the detail page and list still use outdated hard-coded options; and the backend has 7 fewer presets than the frontend.

This request covers only **visual style** (affecting character/scene/prop/storyboard image and video prompts) — not story style (`story_style`) or script type (`genre`).

## Goals

1. Users can write a Chinese style description for the current project and have it take effect.
2. The creation and detail pages share the same entry point, with a unified preset list.
3. Frontend and backend preset values align, so the backend can expand a stored `style` key alone.

## Non-Goals

- Cross-project style library / local favorites
- Separate Chinese/English input
- New database columns
- Custom story styles

## Data Conventions

| Field | Preset selected | Custom selected |
|------|--------|----------|
| `dramas.style` | Preset value (e.g. `realistic`) | Fixed short identifier `custom` |
| `metadata.style_prompt_zh` | Preset Chinese long text | User's Chinese description |
| `metadata.style_prompt_en` | Preset English long text | **Same** as zh |

- Constant: `CUSTOM_STYLE_VALUE = 'custom'` (frontend `styleOptions.js`).
- Clearing the style: `style` and both prompt fields are all cleared.
- The backend does not add `custom` to `generationStylePresets`; the generation pipeline reads `style_prompt_*` first, and the existing logic is enough.
- Loading a project: if `style === 'custom'`, refill the edit box from `metadata.style_prompt_zh`.

## UI

### StylePickerButton (main entry on the creation page)

- Add a "Custom" card at the end of the dialog grid (no thumbnail — a placeholder color block + "Custom").
- Clicking it expands/opens a textarea with placeholder text like: "Describe the visual style, e.g. cyberpunk ink wash, neon reflected on rice paper…"
- Confirm: `modelValue = 'custom'`, sync `customPrompt`; close the dialog; the trigger shows "Custom".
- When already custom, reopening lets you edit the existing description.
- In the search area, "Selected" shows "Custom" when custom is set, instead of going blank because no option matches.

### DramaDetail

- Delete the hard-coded `el-option` list.
- Switch to `StylePickerButton` + `generationStyleOptions`, the same custom flow as the creation page.
- Saving still goes through `saveInfo` → outline API, with metadata from the extended `stylePromptMetadataForSave`.

### FilmList

- `formatStyle`: `custom` → "Custom"; optionally switch to a shared label map based on `findStyleOption`, so new Chinese-animation values don't show as English keys (at minimum cover `custom` and the 7 missing ones).

## Code Changes

### Frontend

1. **`frontweb/src/constants/styleOptions.js`**
   - Export `CUSTOM_STYLE_VALUE`.
   - `stylePromptMetadataForSave(styleValue, customPrompt?)`:
     - Empty value → empty prompts.
     - `custom` → zh/en are both `trim(customPrompt)` (empty string if blank).
     - Preset match → use the preset prompt / promptEn.
     - Other non-preset strings (legacy data compatibility) → zh/en are both that string (keep current behavior).

2. **`frontweb/src/components/StylePickerButton.vue`**
   - Props: `customPrompt` (String).
   - Emits: `update:modelValue`, `update:customPrompt`, `change` (the change payload can be the value; parent components can use v-model).
   - Inline custom input UI; when a preset is selected, clear or ignore customPrompt (the parent saves based on value).

3. **`frontweb/src/views/FilmCreate.vue`**
   - Maintain `customStylePrompt`; refill it when loading a drama.
   - `projectStylePromptMetadata()` / saving the outline: pass the custom prompt.
   - StylePicker binds style + customPrompt two-way.

4. **`frontweb/src/views/DramaDetail.vue`**
   - Switch to StylePicker; pass the custom prompt when saving.

5. **`frontweb/src/composables/useStoryGeneration.js`**
   - `stylePromptMetadataForSave(generationStyle, customPrompt)`, so the literal `custom` is never written into a prompt.

6. **`frontweb/src/views/FilmList.vue`**
   - `formatStyle` supports `custom` and labels aligned with `styleOptions`.

### Backend

Append the same 7 items as the frontend to `backend-node/src/constants/generationStylePresets.js`:

- `2d gufeng`
- `xianxia 3d`
- `gufeng 3d`
- `neo chinese guochao`
- `neo gufeng`
- `urban romance comic`
- `korean romance webtoon`

Copy the wording from the matching `prompt` / `promptEn` in `styleOptions.js`.

## Data Flow

```
User picks "Custom" and writes a description
  → style=custom, style_prompt_zh=en=description
  → PUT outline / create drama metadata
  → Later generation: mergeCfgStyleWithDrama reads style_prompt_*
  → Prompts get the user's description injected as [Style · top priority]
```

## Errors & Edge Cases

- Custom selected but description empty: on confirm, prompt "Please enter a style description" and don't save.
- Switching from custom back to a preset: expand per the preset to overwrite `style_prompt_*` (consistent with existing saveOutline behavior).
- Old projects: when only a non-preset long text sits in the `style` field with no metadata, the backend still treats the legacy text as the whole description per current logic; this release doesn't force-migrate them to `custom`.

## Tests

- Frontend: assertions for `stylePromptMetadataForSave` with preset / custom / empty / unknown strings (add cases under `frontweb/test/`).
- Backend: `resolveStylePreset` covers the 7 new values; existing `dramaStyleMerge` custom cases keep passing.
- Manual: pick custom on the creation page → save and refresh still shows "Custom" with the description → generated character/storyboard prompts contain the description; changing the style on the detail page syncs.

## Acceptance Criteria

- [ ] The creation page can select custom and save it to the current project
- [ ] After refresh it's still custom and the description is editable again
- [ ] The detail page matches the creation page's options and supports custom
- [ ] The list shows "Custom" for `custom`
- [ ] The backend can resolve the 7 Chinese-animation/modern-romance presets above
- [ ] The generation pipeline uses the user's description, not the literal `custom`

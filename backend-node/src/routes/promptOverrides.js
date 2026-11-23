const promptOverridesService = require('../services/promptOverridesService');
const promptI18n = require('../services/promptI18n');
const response = require('../response');

// Prompt metadata: label / description are maintained here; the content (default_body / locked_suffix) is read dynamically from promptI18n
const PROMPT_META = [
  {
    key: 'story_expansion_system',
    label: 'Story generation prompt',
    description: 'Controls how the AI expands a story outline into a full script',
  },
  {
    key: 'storyboard_system',
    label: 'Storyboard breakdown prompt',
    description: 'Controls how the AI splits a script into a shot plan (output format requirements are locked)',
  },
  {
    key: 'character_extraction',
    label: 'Character extraction prompt',
    description: 'Controls how the AI extracts character info from a script (output format requirements are locked)',
  },
  {
    key: 'scene_extraction',
    label: 'Scene extraction prompt',
    description: 'Controls how the AI extracts scene backgrounds from a script (style/ratio and output format are locked)',
  },
  {
    key: 'prop_extraction',
    label: 'Prop extraction prompt',
    description: 'Controls how the AI extracts key props from a script (style/ratio and output format are locked)',
  },
  {
    key: 'storyboard_user_suffix',
    label: 'Storyboard output format requirements',
    description: 'Detailed element notes appended to the storyboard breakdown user prompt (JSON output format is locked)',
  },
  {
    key: 'first_frame_prompt',
    label: 'First-frame image prompt',
    description: 'Controls how the AI generates the first-frame (pre-action still) image prompt for a storyboard (style/ratio and JSON format are locked)',
  },
  {
    key: 'key_frame_prompt',
    label: 'Key-frame image prompt',
    description: 'Controls how the AI generates the key-frame (action climax) image prompt for a storyboard (style/ratio and JSON format are locked)',
  },
  {
    key: 'last_frame_prompt',
    label: 'Last-frame image prompt',
    description: 'Controls how the AI generates the last-frame (post-action still) image prompt for a storyboard (style/ratio and JSON format are locked)',
  },
];

// default_body and locked_suffix are read dynamically from promptI18n so they always match the runtime prompts
function getPromptDefinitions() {
  return PROMPT_META.map((m) => ({
    ...m,
    default_body: promptI18n.getDefaultPromptBody(m.key),
    locked_suffix: promptI18n.getLockedSuffix(m.key),
  }));
}

function routes(db, log) {
  return {
    list: (req, res) => {
      try {
        const defs = getPromptDefinitions();
        const overrides = promptOverridesService.listOverrides(db);
        const overrideMap = {};
        for (const o of overrides) overrideMap[o.key] = o.content;
        const prompts = defs.map((d) => ({
          key: d.key,
          label: d.label,
          description: d.description,
          default_body: d.default_body,
          locked_suffix: d.locked_suffix,
          current_body: overrideMap[d.key] || null,
          is_customized: !!overrideMap[d.key],
        }));
        response.success(res, { prompts });
      } catch (err) {
        log.error('prompts list', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    update: (req, res) => {
      const { key } = req.params;
      const { content } = req.body || {};
      const defs = getPromptDefinitions();
      if (!defs.some((d) => d.key === key)) {
        return response.badRequest(res, `Unknown prompt key: ${key}`);
      }
      if (!content || !content.trim()) {
        return response.badRequest(res, 'content must not be empty');
      }
      try {
        promptOverridesService.setOverride(db, key, content.trim());
        promptI18n.setOverrideInMemory(key, content.trim());
        log.info('prompt override updated', { key });
        response.success(res, { ok: true, key });
      } catch (err) {
        log.error('prompts update', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    reset: (req, res) => {
      const { key } = req.params;
      const defs = getPromptDefinitions();
      if (!defs.some((d) => d.key === key)) {
        return response.badRequest(res, `Unknown prompt key: ${key}`);
      }
      try {
        promptOverridesService.deleteOverride(db, key);
        promptI18n.clearOverrideInMemory(key);
        log.info('prompt override reset', { key });
        response.success(res, { ok: true, key });
      } catch (err) {
        log.error('prompts reset', { error: err.message });
        response.internalError(res, err.message);
      }
    },
  };
}

module.exports = { routes, getPromptDefinitions };

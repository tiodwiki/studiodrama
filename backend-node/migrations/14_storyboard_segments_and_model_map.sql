-- Add paragraph grouping fields to the storyboards table
ALTER TABLE storyboards ADD COLUMN segment_index INTEGER DEFAULT 0;
ALTER TABLE storyboards ADD COLUMN segment_title TEXT;

-- Model routing table: configure different AI models per business scenario
-- key: business key (storyboard_gen / character_gen / frame_prompt / image_polish, etc.)
-- service_type: text / image
-- config_id: corresponds to ai_service_configs.id (NULL = use the default config)
-- model_override: optional, use the specified model name under that config (NULL = use the default model of that config)
CREATE TABLE IF NOT EXISTS ai_model_map (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  key            TEXT NOT NULL UNIQUE,
  service_type   TEXT NOT NULL DEFAULT 'text',
  config_id      INTEGER,
  model_override TEXT,
  description    TEXT,
  created_at     TEXT NOT NULL DEFAULT '',
  updated_at     TEXT NOT NULL DEFAULT ''
);

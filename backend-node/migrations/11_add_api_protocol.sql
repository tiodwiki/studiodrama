-- Add the api_protocol field: explicitly specify the API spec, independent of provider (vendor name).
-- Takes priority over provider inference, so relays / custom vendors can state the API format explicitly.
-- Possible values: openai / volcengine / dashscope / gemini / nano_banana
ALTER TABLE ai_service_configs ADD COLUMN api_protocol TEXT DEFAULT '' NOT NULL;

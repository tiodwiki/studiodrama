-- Add a pre-generated four-view image prompt field to the characters table
-- polished_prompt: the complete image generation prompt polished by the text AI; editable by the user and used directly when generating images
ALTER TABLE characters ADD COLUMN polished_prompt TEXT;

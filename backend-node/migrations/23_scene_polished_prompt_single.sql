-- Add a single-image complete image prompt to the scenes table
-- polished_prompt_single: the single-image prompt polished by the text AI, editable by the user and used directly for single-image generation
ALTER TABLE scenes ADD COLUMN polished_prompt_single TEXT;

-- Add completed_at / error_msg to image_generations when missing (used by imageClient to update completion status and error info)
ALTER TABLE image_generations ADD COLUMN completed_at TEXT;
ALTER TABLE image_generations ADD COLUMN error_msg TEXT;

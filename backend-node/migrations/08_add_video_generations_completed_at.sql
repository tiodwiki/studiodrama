-- Add completed_at / error_msg to video_generations when missing (used by videoService to update completion status)
ALTER TABLE video_generations ADD COLUMN completed_at TEXT;
ALTER TABLE video_generations ADD COLUMN error_msg TEXT;

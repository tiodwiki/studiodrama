-- Add local_path to the characters table when missing (character local image path)
ALTER TABLE characters ADD COLUMN local_path TEXT;

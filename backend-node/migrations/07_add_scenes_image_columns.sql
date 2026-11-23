-- Add image_url / local_path to the scenes table when missing (for scene uploaded/generated images)
ALTER TABLE scenes ADD COLUMN image_url TEXT;
ALTER TABLE scenes ADD COLUMN local_path TEXT;

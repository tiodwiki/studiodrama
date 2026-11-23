-- Add appearance fields to character_libraries (referenced during storyboard generation)
ALTER TABLE character_libraries ADD COLUMN appearance TEXT;
ALTER TABLE character_libraries ADD COLUMN identity_anchors TEXT;
ALTER TABLE character_libraries ADD COLUMN style_tokens TEXT;
ALTER TABLE character_libraries ADD COLUMN color_palette TEXT;
ALTER TABLE character_libraries ADD COLUMN four_view_image_url TEXT;

-- Add anchor fields to characters (distilled during AI character generation)
ALTER TABLE characters ADD COLUMN identity_anchors TEXT;
ALTER TABLE characters ADD COLUMN style_tokens TEXT;
ALTER TABLE characters ADD COLUMN color_palette TEXT;
ALTER TABLE characters ADD COLUMN four_view_image_url TEXT;

-- Storyboard: classic reference-image mode / omni creation mode (segment description, separate field)
ALTER TABLE storyboards ADD COLUMN creation_mode TEXT DEFAULT 'classic';
ALTER TABLE storyboards ADD COLUMN universal_segment_text TEXT;

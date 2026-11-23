-- Multi-stage character appearance support (different looks per episode)
ALTER TABLE characters ADD COLUMN stages TEXT;

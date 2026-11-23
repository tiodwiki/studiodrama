-- Character / scene / prop: optional negative prompt (merged into the image-gen API call when a generation model is explicitly specified)
ALTER TABLE characters ADD COLUMN negative_prompt TEXT;
ALTER TABLE scenes ADD COLUMN negative_prompt TEXT;
ALTER TABLE props ADD COLUMN negative_prompt TEXT;

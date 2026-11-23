-- Prop episode ownership: props extracted from an episode script are recorded under that episode and shown in the episode asset list
ALTER TABLE props ADD COLUMN episode_id INTEGER;

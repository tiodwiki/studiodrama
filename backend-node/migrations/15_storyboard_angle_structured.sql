-- Add structured angle fields (triple) to the storyboards table
-- angle_h: horizontal direction (front / front_left / left / back_left / back / back_right / right / front_right)
-- angle_v: pitch angle (worm / low / eye_level / high)
-- angle_s: shot size   (close_up / medium / wide)
-- Keep the original angle field (legacy text) for compatibility with existing data, new data prefers the triple fields
ALTER TABLE storyboards ADD COLUMN angle_h TEXT;
ALTER TABLE storyboards ADD COLUMN angle_v TEXT;
ALTER TABLE storyboards ADD COLUMN angle_s TEXT;

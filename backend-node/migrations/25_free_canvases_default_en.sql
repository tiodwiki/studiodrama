-- Rename the default free-canvas title to English for existing databases.
-- Migration 24 only changes the CREATE TABLE default for new databases,
-- this migration updates rows that were created with the old default.
-- The old title is matched with char() codes so this file contains no
-- non-ASCII characters. Idempotent: re-running matches zero rows.
UPDATE free_canvases SET title = 'Untitled Canvas' WHERE title = char(26410, 21629, 21517, 30011, 24067);

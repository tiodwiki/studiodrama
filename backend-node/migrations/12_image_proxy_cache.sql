-- Image-host upload cache table: records the mapping between local files and relay image-host URLs, to avoid duplicate uploads.
-- cache_key: the local relative path (e.g. scenes/ig_xxx.png) or the sha256 hash prefix of the data URL content
CREATE TABLE IF NOT EXISTS image_proxy_cache (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cache_key  TEXT NOT NULL UNIQUE,
  proxy_url  TEXT NOT NULL,
  created_at TEXT NOT NULL
);

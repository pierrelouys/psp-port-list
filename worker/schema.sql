PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  url_key TEXT NOT NULL UNIQUE,
  author TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN (
    'tier1', 'tier2', 'tier3', 'tier4', 'tier5',
    'wip', 'recreations', 'wip_recreations', 'abandoned'
  )),
  psp1000 INTEGER NULL CHECK (psp1000 IS NULL OR psp1000 IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved')),
  verified INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1)),
  added TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d', 'now')),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 300)
);

CREATE INDEX IF NOT EXISTS entries_status_category_added
  ON entries (status, category, added, id);

CREATE INDEX IF NOT EXISTS entries_verified_category_added
  ON entries (verified, category, added, id);

-- Rate-limit keys are hashes of the source IP, action and time bucket.
-- Raw visitor IP addresses are not stored.
CREATE TABLE IF NOT EXISTS rate_limits (
  rate_key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits (expires_at);

-- Tracks one-time seed imports without coupling them to the application data.
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

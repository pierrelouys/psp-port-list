-- Preserve before/after snapshots for visitor and moderator edits.
-- No foreign key is used intentionally: the audit record survives entry deletion.
CREATE TABLE IF NOT EXISTS entry_edit_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL,
  editor_type TEXT NOT NULL CHECK (editor_type IN ('visitor', 'moderator')),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  before_json TEXT NOT NULL CHECK (json_valid(before_json)),
  after_json TEXT NOT NULL CHECK (json_valid(after_json))
);

CREATE INDEX IF NOT EXISTS entry_edit_history_entry_id_id
  ON entry_edit_history (entry_id, id DESC);

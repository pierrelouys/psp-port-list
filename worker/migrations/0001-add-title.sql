-- Apply only to the already-created database whose entries table predates title.
-- The setup script checks PRAGMA table_info(entries) before running this file.
ALTER TABLE entries ADD COLUMN title TEXT NOT NULL DEFAULT '';
UPDATE entries SET title = url WHERE title = '';
UPDATE entries
SET url_key = CASE
  WHEN url <> '' THEN 'url:' || url || '|' || category
  ELSE 'no-url:' || id
END;

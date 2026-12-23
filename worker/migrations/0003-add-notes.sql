-- Add optional notes to existing entries without changing existing content.
ALTER TABLE entries ADD COLUMN notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 300);

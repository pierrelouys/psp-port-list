-- Lifetime title-link click counts. Existing entries start at zero.
ALTER TABLE entries ADD COLUMN clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0);

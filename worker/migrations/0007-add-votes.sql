-- Anonymous up/down vote totals. Existing entries start at zero.
ALTER TABLE entries ADD COLUMN upvotes INTEGER NOT NULL DEFAULT 0 CHECK (upvotes >= 0);
ALTER TABLE entries ADD COLUMN downvotes INTEGER NOT NULL DEFAULT 0 CHECK (downvotes >= 0);

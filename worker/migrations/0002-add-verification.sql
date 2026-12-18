-- Add the private verification flag only. Title/URL are already deployed and are not touched here.
-- Existing rows default to verified; setup.mjs changes legacy pending rows to unverified.
ALTER TABLE entries ADD COLUMN verified INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1));

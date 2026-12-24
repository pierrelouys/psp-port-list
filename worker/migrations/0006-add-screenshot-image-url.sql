-- Optional direct HTTPS screenshot URL for the PSP port running in-game.
ALTER TABLE entries ADD COLUMN image_url TEXT NOT NULL DEFAULT '' CHECK (length(image_url) <= 2048);

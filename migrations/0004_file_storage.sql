-- Uploaded files are stored in D1 as binary chunks (below 1.5 MB each) so the
-- portal can run without a Cloudflare R2 bucket. Keys are the values kept in
-- uploads.r2_key (for example "uploads/<application_id>/<token>").
CREATE TABLE IF NOT EXISTS file_chunks (
  storage_key TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (storage_key, seq)
);

-- Sharmota D1 schema
-- Apply: npx wrangler d1 execute sharmota-db --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS email_cache (
  email TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('valid', 'soft_bounce', 'hard_bounce', 'unknown')),
  smtp_code INTEGER,
  reason TEXT,
  checked_at INTEGER NOT NULL -- Unix timestamp (seconds)
);

CREATE TABLE IF NOT EXISTS verification_jobs (
  id TEXT PRIMARY KEY,
  total_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES verification_jobs(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  domain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'valid', 'soft_bounce', 'hard_bounce', 'unknown')),
  smtp_code INTEGER,
  reason TEXT,
  source TEXT NOT NULL DEFAULT 'queue', -- 'syntax' | 'mx' | 'cache' | 'smtp' | 'api'
  updated_at INTEGER NOT NULL,
  UNIQUE(job_id, email)
);

CREATE INDEX IF NOT EXISTS idx_items_job_status ON verification_items(job_id, status);
CREATE INDEX IF NOT EXISTS idx_items_pending ON verification_items(status) WHERE status = 'pending';

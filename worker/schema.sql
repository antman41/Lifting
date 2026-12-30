CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  snapshot TEXT,
  updated_at INTEGER,
  created_at INTEGER NOT NULL,
  group_id TEXT
);
CREATE INDEX IF NOT EXISTS users_group ON users (group_id);
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);

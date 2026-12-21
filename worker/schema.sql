CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  snapshot TEXT,
  updated_at INTEGER,
  created_at INTEGER NOT NULL,
  friend_id TEXT
);
CREATE INDEX IF NOT EXISTS users_unlinked ON users (created_at) WHERE friend_id IS NULL;
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);

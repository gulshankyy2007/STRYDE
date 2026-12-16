-- STRYDE PostgreSQL Schema (Migration 003 - Sync Idempotency Log)
-- Ensures repeated sync retries with the same op_id are strictly idempotent.

CREATE TABLE IF NOT EXISTS sync_operations_log (
  op_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (op_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_ops_user_time ON sync_operations_log(user_id, processed_at DESC);

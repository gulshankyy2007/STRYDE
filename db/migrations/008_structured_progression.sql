-- STRYDE PostgreSQL Schema (Migration 008 - Structured Next Session Progression)
-- Adds a nullable JSONB column to preserve legacy free-text next_session_target records
-- while storing structured progression actions for new logs.
-- Backwards-compatible and safe to apply online (no table rewrite, no data mutation).

ALTER TABLE exercise_logs
  ADD COLUMN IF NOT EXISTS next_session_progression JSONB;

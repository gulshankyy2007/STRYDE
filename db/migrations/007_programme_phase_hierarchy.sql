-- STRYDE PostgreSQL Schema (Migration 007 - Training Phase & Programme Week Hierarchy)
-- Separates Training Phase (e.g. "Foundation Block") from Programme Week (e.g. "Week 1").
-- Safe additive migration: preserves all existing IDs, relationships, and completed sessions.

ALTER TABLE workout_weeks
  ADD COLUMN IF NOT EXISTS phase_name TEXT NOT NULL DEFAULT '';

-- Backfill phase_name from legacy "Week N — <Phase>" names where phase_name is empty
UPDATE workout_weeks
SET phase_name = TRIM(REGEXP_REPLACE(name, '^Week\s+\d+\s*[—-]\s*', '', 'i'))
WHERE phase_name = ''
  AND name ~* '^Week\s+\d+\s*[—-]\s*.+$';

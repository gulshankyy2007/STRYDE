-- STRYDE PostgreSQL Schema (Migration 002 - Product Evolution)
-- Adds Workout Weeks, Programme Templates, Exercise Library, and Dynamic Set fields
-- Preserves all existing historical records and constraints.

-- 1. Workout Weeks
CREATE TABLE IF NOT EXISTS workout_weeks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES workout_plans(id) ON DELETE CASCADE,
  week_number INTEGER NOT NULL CHECK (week_number >= 1),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  source_week_id TEXT,
  source_template_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Reusable Programme Templates
CREATE TABLE IF NOT EXISTS programme_templates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  days_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Exercise Library (soft-deletable via is_archived so historical logs are never lost)
CREATE TABLE IF NOT EXISTS exercise_library (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Custom',
  measurement_type TEXT NOT NULL DEFAULT 'weight_reps'
    CHECK (measurement_type IN ('weight_reps', 'reps_only', 'unilateral_reps', 'timed_hold')),
  default_sets INTEGER NOT NULL DEFAULT 3 CHECK (default_sets BETWEEN 1 AND 20),
  default_reps_display TEXT NOT NULL DEFAULT '10-12',
  default_rest_label TEXT NOT NULL DEFAULT '60 sec',
  description TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_original BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Extend scheduled_workouts for custom sessions & week links
ALTER TABLE scheduled_workouts
  DROP CONSTRAINT IF EXISTS scheduled_workouts_template_code_check;

ALTER TABLE scheduled_workouts
  ADD CONSTRAINT scheduled_workouts_template_code_check
  CHECK (template_code IN ('W1', 'W2', 'W3', 'CUSTOM', 'RECOVERY'));

ALTER TABLE scheduled_workouts
  ADD COLUMN IF NOT EXISTS week_id TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_exercises JSONB;

-- 5. Extend workout_sessions for custom template codes & categories
ALTER TABLE workout_sessions
  DROP CONSTRAINT IF EXISTS workout_sessions_template_code_check;

ALTER TABLE workout_sessions
  ADD CONSTRAINT workout_sessions_template_code_check
  CHECK (template_code IN ('W1', 'W2', 'W3', 'CUSTOM'));

ALTER TABLE workout_sessions
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT '';

-- 6. Extend exercise_logs for category, measurement type, and description
ALTER TABLE exercise_logs
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Custom',
  ADD COLUMN IF NOT EXISTS measurement_type TEXT DEFAULT 'weight_reps',
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';

-- 7. Extend set_records for dynamic sets, per-set weight, status, type, and notes
ALTER TABLE set_records
  DROP CONSTRAINT IF EXISTS set_records_set_number_check;

ALTER TABLE set_records
  ADD CONSTRAINT set_records_set_number_check CHECK (set_number BETWEEN 1 AND 30);

ALTER TABLE set_records
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(6,2) CHECK (weight_kg >= 0),
  ADD COLUMN IF NOT EXISTS set_type TEXT NOT NULL DEFAULT 'prescribed' CHECK (set_type IN ('prescribed', 'additional')),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'incomplete' CHECK (status IN ('completed', 'skipped', 'incomplete')),
  ADD COLUMN IF NOT EXISTS measurement_type TEXT DEFAULT 'weight_reps',
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER CHECK (duration_seconds >= 0),
  ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_weeks_user ON workout_weeks(user_id, week_number);
CREATE INDEX IF NOT EXISTS idx_library_user ON exercise_library(user_id, is_archived);

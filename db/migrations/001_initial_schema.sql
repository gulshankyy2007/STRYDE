-- STRYDE PostgreSQL Schema (Migration 001)
-- Compatible with Neon, Supabase, and standard PostgreSQL 15+

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'athlete' CHECK (role IN ('athlete', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Workout Plans
CREATE TABLE IF NOT EXISTS workout_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  split_format TEXT NOT NULL,
  target_intensity TEXT NOT NULL,
  overload_system TEXT NOT NULL,
  volume_management TEXT NOT NULL,
  primary_recovery TEXT NOT NULL,
  rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  weekly_schedule_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Workout Templates
CREATE TABLE IF NOT EXISTS workout_templates (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES workout_plans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (code IN ('W1', 'W2', 'W3')),
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  schedule_label TEXT NOT NULL,
  assigned_days INTEGER[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Exercises (No Equipment & Setup Cues column)
CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES workout_templates(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL CHECK (order_index >= 1),
  name TEXT NOT NULL,
  target_sets INTEGER NOT NULL CHECK (target_sets BETWEEN 1 AND 10),
  target_sets_display TEXT NOT NULL,
  target_reps_display TEXT NOT NULL,
  target_min_reps INTEGER NOT NULL CHECK (target_min_reps >= 0),
  target_max_reps INTEGER NOT NULL CHECK (target_max_reps >= target_min_reps),
  is_per_side BOOLEAN NOT NULL DEFAULT FALSE,
  is_bodyweight BOOLEAN NOT NULL DEFAULT FALSE,
  rest_label TEXT NOT NULL,
  is_pre_match_reducible BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (template_id, order_index)
);

-- 5. Scheduled Workouts
CREATE TABLE IF NOT EXISTS scheduled_workouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES workout_plans(id) ON DELETE CASCADE,
  template_id TEXT REFERENCES workout_templates(id) ON DELETE SET NULL,
  template_code TEXT NOT NULL CHECK (template_code IN ('W1', 'W2', 'W3', 'RECOVERY')),
  week_number INTEGER NOT NULL CHECK (week_number >= 1),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  day_name TEXT NOT NULL,
  scheduled_date DATE NOT NULL,
  title TEXT NOT NULL,
  focus_label TEXT NOT NULL DEFAULT '',
  is_recovery_day BOOLEAN NOT NULL DEFAULT FALSE,
  is_pre_match BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('completed', 'pending', 'skipped', 'recovery', 'in_progress')),
  session_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Workout Sessions (preserves prescribed plan snapshot at time of performance)
CREATE TABLE IF NOT EXISTS workout_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_workout_id TEXT NOT NULL REFERENCES scheduled_workouts(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES workout_templates(id) ON DELETE RESTRICT,
  template_code TEXT NOT NULL CHECK (template_code IN ('W1', 'W2', 'W3')),
  title TEXT NOT NULL,
  session_subtitle TEXT NOT NULL DEFAULT '',
  week_number INTEGER NOT NULL CHECK (week_number >= 1),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  session_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')),
  is_pre_match BOOLEAN NOT NULL DEFAULT FALSE,
  prescribed_snapshot JSONB NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Exercise Logs
CREATE TABLE IF NOT EXISTS exercise_logs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL,
  order_index INTEGER NOT NULL CHECK (order_index >= 1),
  exercise_name TEXT NOT NULL,
  target_sets INTEGER NOT NULL CHECK (target_sets BETWEEN 1 AND 10),
  target_sets_display TEXT NOT NULL,
  target_reps_display TEXT NOT NULL,
  rest_label TEXT NOT NULL,
  warmup_weight_kg NUMERIC(6,2) CHECK (warmup_weight_kg >= 0),
  working_weight_kg NUMERIC(6,2) CHECK (working_weight_kg >= 0),
  notes TEXT NOT NULL DEFAULT '',
  next_session_target TEXT NOT NULL DEFAULT '',
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, order_index)
);

-- 8. Set Records
CREATE TABLE IF NOT EXISTS set_records (
  id TEXT PRIMARY KEY,
  exercise_log_id TEXT NOT NULL REFERENCES exercise_logs(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_number INTEGER NOT NULL CHECK (set_number BETWEEN 1 AND 10),
  reps INTEGER CHECK (reps >= 0),
  raw_value TEXT NOT NULL DEFAULT '',
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_reason TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (exercise_log_id, set_number)
);

-- 9. Session Notes
CREATE TABLE IF NOT EXISTS session_notes (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE REFERENCES workout_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  general_note TEXT NOT NULL DEFAULT '',
  pre_match_adjusted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast queries
CREATE INDEX IF NOT EXISTS idx_scheduled_user_week ON scheduled_workouts(user_id, week_number, day_of_week);
CREATE INDEX IF NOT EXISTS idx_sessions_user_date ON workout_sessions(user_id, session_date DESC);
CREATE INDEX IF NOT EXISTS idx_logs_session ON exercise_logs(session_id, order_index);
CREATE INDEX IF NOT EXISTS idx_sets_log ON set_records(exercise_log_id, set_number);

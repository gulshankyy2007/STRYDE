import fs from 'node:fs';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import { buildPgSslConfig } from './pgSsl.mjs';
import {
  buildInitialLibrary,
  buildInitialProgrammeTemplates,
  buildInitialWeeks,
  buildSeedData,
} from './serverWorkbookSeed.ts';

// Load .env manually if present
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: buildPgSslConfig(process.env.DATABASE_URL, process.env),
});

async function main() {
  const seed = buildSeedData();
  const weeks = buildInitialWeeks();
  const library = buildInitialLibrary();
  const progTemplates = buildInitialProgrammeTemplates();
  const passwordHash = await bcrypt.hash('stryde-local-2026', 10);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO users (id, name, email, password_hash, role, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email`,
      [seed.user.id, seed.user.name, seed.user.email, passwordHash, seed.user.role, seed.user.createdAt]
    );

    await client.query(
      `INSERT INTO workout_plans (
        id, user_id, name, subtitle, split_format, target_intensity,
        overload_system, volume_management, primary_recovery, rules_json, weekly_schedule_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (id) DO NOTHING`,
      [
        seed.plan.id,
        seed.plan.userId,
        seed.plan.name,
        seed.plan.subtitle,
        seed.plan.splitFormat,
        seed.plan.targetIntensity,
        seed.plan.overloadSystem,
        seed.plan.volumeManagement,
        seed.plan.primaryRecovery,
        JSON.stringify(seed.plan.rules),
        JSON.stringify(seed.plan.weeklySchedule),
      ]
    );

    for (const tpl of seed.templates) {
      await client.query(
        `INSERT INTO workout_templates (
          id, plan_id, user_id, code, name, short_name, subtitle, schedule_label, assigned_days
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (id) DO NOTHING`,
        [
          tpl.id,
          tpl.planId,
          seed.user.id,
          tpl.code,
          tpl.name,
          tpl.shortName,
          tpl.subtitle,
          tpl.scheduleLabel,
          tpl.assignedDays,
        ]
      );

      for (const ex of tpl.exercises) {
        await client.query(
          `INSERT INTO exercises (
            id, template_id, order_index, name, target_sets, target_sets_display,
            target_reps_display, target_min_reps, target_max_reps, is_per_side,
            is_bodyweight, rest_label, is_pre_match_reducible
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
          ON CONFLICT (id) DO NOTHING`,
          [
            ex.id,
            ex.templateId,
            ex.orderIndex,
            ex.name,
            ex.targetSets,
            ex.targetSetsDisplay,
            ex.targetRepsDisplay,
            ex.targetMinReps,
            ex.targetMaxReps,
            ex.isPerSide,
            ex.isBodyweight,
            ex.restLabel,
            ex.isPreMatchReducible,
          ]
        );
      }
    }

    for (const sw of seed.scheduledWorkouts) {
      await client.query(
        `INSERT INTO scheduled_workouts (
          id, user_id, plan_id, template_id, template_code, week_number, day_of_week,
          day_name, scheduled_date, title, focus_label, is_recovery_day, is_pre_match,
          status, session_id, version, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (id) DO NOTHING`,
        [
          sw.id,
          sw.userId,
          sw.planId,
          sw.templateId,
          sw.templateCode,
          sw.weekNumber,
          sw.dayOfWeek,
          sw.dayName,
          sw.scheduledDate,
          sw.title,
          sw.focusLabel,
          sw.isRecoveryDay,
          sw.isPreMatch,
          sw.status,
          sw.sessionId,
          sw.version,
          sw.updatedAt,
        ]
      );
    }

    for (const s of seed.sessions) {
      await client.query(
        `INSERT INTO workout_sessions (
          id, user_id, scheduled_workout_id, template_id, template_code, title,
          session_subtitle, week_number, day_of_week, session_date, status,
          is_pre_match, prescribed_snapshot, started_at, completed_at, version, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (id) DO NOTHING`,
        [
          s.id,
          s.userId,
          s.scheduledWorkoutId,
          s.templateId,
          s.templateCode,
          s.title,
          s.sessionSubtitle,
          s.weekNumber,
          s.dayOfWeek,
          s.sessionDate,
          s.status,
          s.isPreMatch,
          JSON.stringify(s.prescribedSnapshot),
          s.startedAt,
          s.completedAt,
          s.version,
          s.updatedAt,
        ]
      );
    }

    for (const l of seed.exerciseLogs) {
      await client.query(
        `INSERT INTO exercise_logs (
          id, session_id, user_id, exercise_id, order_index, exercise_name,
          target_sets, target_sets_display, target_reps_display, rest_label,
          warmup_weight_kg, working_weight_kg, notes, next_session_target,
          completed, version, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (id) DO NOTHING`,
        [
          l.id,
          l.sessionId,
          l.userId,
          l.exerciseId,
          l.orderIndex,
          l.exerciseName,
          l.targetSets,
          l.targetSetsDisplay,
          l.targetRepsDisplay,
          l.restLabel,
          l.warmupWeightKg,
          l.workingWeightKg,
          l.notes,
          l.nextSessionTarget,
          l.completed,
          l.version,
          l.updatedAt,
        ]
      );
    }

    for (const sr of seed.setRecords) {
      await client.query(
        `INSERT INTO set_records (
          id, exercise_log_id, session_id, user_id, set_number, reps, raw_value,
          is_completed, needs_review, review_reason, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO NOTHING`,
        [
          sr.id,
          sr.exerciseLogId,
          sr.sessionId,
          sr.userId,
          sr.setNumber,
          sr.reps,
          sr.rawValue,
          sr.isCompleted,
          Boolean(sr.needsReview),
          sr.reviewReason ?? '',
          sr.updatedAt,
        ]
      );
    }

    for (const sn of seed.sessionNotes) {
      await client.query(
        `INSERT INTO session_notes (id, session_id, user_id, general_note, pre_match_adjusted, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (session_id) DO NOTHING`,
        [sn.id, sn.sessionId, sn.userId, sn.generalNote, sn.preMatchAdjusted, sn.updatedAt]
      );
    }

    for (const wk of weeks) {
      await client.query(
        `INSERT INTO workout_weeks (
          id, user_id, plan_id, week_number, name, description, start_date, end_date, status, version
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (id) DO NOTHING`,
        [wk.id, wk.userId, wk.planId, wk.weekNumber, wk.name, wk.description, wk.startDate, wk.endDate, wk.status, wk.version]
      );
    }

    for (const pt of progTemplates) {
      await client.query(
        `INSERT INTO programme_templates (id, user_id, name, description, is_default, days_json)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO NOTHING`,
        [pt.id, pt.userId, pt.name, pt.description, pt.isDefault, JSON.stringify(pt.days)]
      );
    }

    for (const ex of library) {
      await client.query(
        `INSERT INTO exercise_library (
          id, user_id, name, category, measurement_type, default_sets, default_reps_display,
          default_rest_label, description, notes, is_original, is_archived
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (id) DO NOTHING`,
        [
          ex.id, ex.userId, ex.name, ex.category, ex.measurementType, ex.defaultSets,
          ex.defaultRepsDisplay, ex.defaultRestLabel, ex.description, ex.notes, ex.isOriginal, ex.isArchived,
        ]
      );
    }

    await client.query('COMMIT');

    const counts = await Promise.all([
      client.query('SELECT COUNT(*)::int AS c FROM workout_templates'),
      client.query('SELECT COUNT(*)::int AS c FROM exercises'),
      client.query('SELECT COUNT(*)::int AS c FROM workout_sessions'),
      client.query('SELECT COUNT(*)::int AS c FROM exercise_logs'),
      client.query('SELECT COUNT(*)::int AS c FROM set_records WHERE needs_review = TRUE'),
    ]);
    console.log('Seeded local PostgreSQL:', {
      templates: counts[0].rows[0].c,
      exercises: counts[1].rows[0].c,
      sessions: counts[2].rows[0].c,
      exerciseLogs: counts[3].rows[0].c,
      flaggedReviewSets: counts[4].rows[0].c,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

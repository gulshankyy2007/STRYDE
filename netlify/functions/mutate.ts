import type { Handler } from '@netlify/functions';
import crypto from 'node:crypto';
import { z } from 'zod';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool, withTransaction } from './_lib/db';

const mutateSchema = z.object({
  opId: z.string().min(1),
  entityType: z.enum([
    'session',
    'exerciseLog',
    'setRecord',
    'sessionNote',
    'scheduledWorkout',
    'workoutWeek',
    'libraryExercise',
    'programmeTemplate',
  ]),
  entityId: z.string().min(1),
  operation: z.enum([
    'UPSERT_SESSION',
    'UPSERT_EXERCISE_LOG',
    'DELETE_EXERCISE_LOG',
    'UPSERT_SET_RECORD',
    'DELETE_SET_RECORD',
    'UPSERT_SESSION_NOTE',
    'UPDATE_SCHEDULED_STATUS',
    'UPSERT_SCHEDULED_WORKOUT',
    'DELETE_SCHEDULED_WORKOUT',
    'UPSERT_WEEK',
    'DELETE_WEEK',
    'UPSERT_LIBRARY_EXERCISE',
    'UPSERT_PROGRAMME_TEMPLATE',
    'DELETE_PROGRAMME_TEMPLATE',
  ]),
  payload: z.record(z.string(), z.unknown()),
  expectedVersion: z.number().int().min(0).optional(),
});

class ConflictError extends Error {
  latestRecord: unknown;
  constructor(message: string, latestRecord: unknown) {
    super(message);
    this.latestRecord = latestRecord;
  }
}

class ForbiddenMutationError extends Error {
  constructor(message: string) {
    super(message);
  }
}

class SchemaCompatibilityError extends Error {
  code: string;
  constructor(message: string, code = 'SCHEMA_MIGRATION_REQUIRED') {
    super(message);
    this.code = code;
  }
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const pool = getPool();
  const auth = await verifyActiveSession(
    pool,
    event.headers.authorization || event.headers.Authorization,
    event.headers.cookie || event.headers.Cookie
  );
  if (!auth) {
    return jsonResponse(401, { error: 'Unauthorized: Please sign in again.' });
  }
  if (!auth.hasAthleteAccess) {
    return jsonResponse(403, { error: 'Athlete workout access is not enabled for this account.' });
  }

  const parsed = mutateSchema.safeParse(JSON.parse(event.body || '{}'));
  if (!parsed.success) {
    return jsonResponse(400, { error: 'Invalid mutation payload', issues: parsed.error.issues });
  }

  const { opId, entityType, entityId, operation, payload, expectedVersion } = parsed.data;
  const now = new Date().toISOString();

  try {
    const result = await withTransaction(async (client) => {
      const seen = await client.query(
        'SELECT 1 FROM sync_operations_log WHERE op_id = $1 AND user_id = $2',
        [opId, auth.userId]
      );
      if (seen.rows.length > 0) {
        return { idempotentReplay: true, newVersion: expectedVersion ?? 1 };
      }

      let newVersion = (expectedVersion ?? 0) + 1;

      if (operation === 'UPSERT_SESSION') {
        const existing = await client.query(
          'SELECT * FROM workout_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [entityId, auth.userId]
        );
        if (existing.rows.length > 0 && expectedVersion !== undefined) {
          const cur = existing.rows[0];
          if (cur.version !== expectedVersion) {
            throw new ConflictError(
              `Session "${cur.title}" was updated elsewhere (server v${cur.version}, your v${expectedVersion}).`,
              {
                id: cur.id,
                title: cur.title,
                status: cur.status,
                version: cur.version,
                updatedAt: new Date(cur.updated_at).toISOString(),
              }
            );
          }
          newVersion = cur.version + 1;
        }

        const res = await client.query(
          `INSERT INTO workout_sessions (
             id, user_id, scheduled_workout_id, template_id, template_code, category,
             title, session_subtitle, week_number, day_of_week, session_date, status,
             is_pre_match, prescribed_snapshot, started_at, completed_at, updated_at, version
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             completed_at = EXCLUDED.completed_at,
             prescribed_snapshot = EXCLUDED.prescribed_snapshot,
             updated_at = EXCLUDED.updated_at,
             version = workout_sessions.version + 1
           WHERE workout_sessions.user_id = $2
           RETURNING version`,
          [
            entityId,
            auth.userId,
            payload.scheduledWorkoutId ?? null,
            payload.templateId ?? null,
            payload.templateCode ?? 'CUSTOM',
            payload.category ?? '',
            payload.title,
            payload.sessionSubtitle ?? '',
            payload.weekNumber,
            payload.dayOfWeek,
            payload.sessionDate,
            payload.status,
            Boolean(payload.isPreMatch),
            JSON.stringify(payload.prescribedSnapshot ?? []),
            payload.startedAt ?? now,
            payload.completedAt ?? null,
            now,
            newVersion,
          ]
        );
        newVersion = res.rows[0]?.version ?? newVersion;

        // If initial logs/sets were passed (startSession), insert them transactionally
        if (Array.isArray(payload.initialLogs)) {
          for (const l of payload.initialLogs as Record<string, unknown>[]) {
            await client.query(
              `INSERT INTO exercise_logs (
                 id, session_id, user_id, exercise_id, order_index, exercise_name,
                 category, measurement_type, description, target_sets, target_sets_display,
                 target_reps_display, rest_label, warmup_weight_kg, working_weight_kg,
                 completed, notes, next_session_target, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
               ON CONFLICT (id) DO NOTHING`,
              [
                l.id,
                entityId,
                auth.userId,
                l.exerciseId,
                l.orderIndex,
                l.exerciseName,
                l.category ?? 'Custom',
                l.measurementType ?? 'weight_reps',
                l.description ?? '',
                l.targetSets,
                l.targetSetsDisplay,
                l.targetRepsDisplay,
                l.restLabel,
                l.warmupWeightKg ?? null,
                l.workingWeightKg ?? null,
                Boolean(l.completed),
                l.notes ?? '',
                l.nextSessionTarget ?? '',
                now,
              ]
            );
          }
        }
        if (Array.isArray(payload.initialSets)) {
          for (const s of payload.initialSets as Record<string, unknown>[]) {
            const isComp = Boolean(s.isCompleted ?? s.completed);
            const rawStatus = typeof s.status === 'string' ? s.status : '';
            const safeStatus =
              rawStatus === 'completed' || rawStatus === 'skipped' || rawStatus === 'incomplete'
                ? rawStatus
                : isComp
                ? 'completed'
                : 'incomplete';
            await client.query(
              `INSERT INTO set_records (
                 id, exercise_log_id, session_id, user_id, set_number, reps,
                 raw_value, weight_kg, duration_seconds, set_type, status, measurement_type,
                 note, is_completed, needs_review, review_reason, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
               ON CONFLICT (id) DO NOTHING`,
              [
                s.id,
                s.exerciseLogId,
                entityId,
                auth.userId,
                s.setNumber,
                s.reps ?? s.repsNumeric ?? null,
                s.rawValue ?? s.rawReps ?? '',
                s.weightKg ?? null,
                s.durationSeconds ?? null,
                s.setType ?? (s.isAdditional ? 'additional' : 'prescribed'),
                safeStatus,
                s.measurementType ?? 'weight_reps',
                s.note ?? s.notes ?? '',
                isComp,
                Boolean(s.needsReview),
                s.reviewReason ?? '',
                now,
              ]
            );
          }
        }
        if (payload.scheduledWorkoutId) {
          const schedStatus =
            payload.status === 'completed'
              ? 'completed'
              : payload.status === 'skipped'
              ? 'skipped'
              : payload.status === 'pending'
              ? 'pending'
              : 'in_progress';
          await client.query(
            `UPDATE scheduled_workouts
             SET status = $1, session_id = $2, updated_at = $3
             WHERE id = $4 AND user_id = $5`,
            [schedStatus, entityId, now, payload.scheduledWorkoutId, auth.userId]
          );
        }
      } else if (operation === 'UPSERT_EXERCISE_LOG') {
        const existingLog = await client.query(
          'SELECT * FROM exercise_logs WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [entityId, auth.userId]
        );
        if (
          existingLog.rows.length > 0 &&
          expectedVersion !== undefined &&
          existingLog.rows[0].version !== expectedVersion
        ) {
          throw new ConflictError(
            `Exercise log "${existingLog.rows[0].exercise_name}" was updated elsewhere.`,
            existingLog.rows[0]
          );
        }
        const rawProg = payload.nextSessionProgression;
        const safeProgression =
          rawProg &&
          typeof rawProg === 'object' &&
          !Array.isArray(rawProg) &&
          [
            'keep_same_weight',
            'increase_weight',
            'decrease_weight',
            'set_specific_weight',
            'increase_reps',
          ].includes(String((rawProg as Record<string, unknown>).action))
            ? JSON.stringify(rawProg)
            : null;
        const nextSessionTarget =
          typeof payload.nextSessionTarget === 'string' ? payload.nextSessionTarget : '';
        const hasProgressionCol = (
          await client.query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema()
               AND table_name = 'exercise_logs'
               AND column_name = 'next_session_progression'
             LIMIT 1`
          )
        ).rows.length > 0;
        if (!hasProgressionCol && safeProgression !== null) {
          throw new SchemaCompatibilityError(
            'Structured progression cannot be saved because the database is missing migration 008 (exercise_logs.next_session_progression). Legacy text cannot losslessly preserve structured progression data.'
          );
        }
        const logRes = hasProgressionCol
          ? await client.query(
              `INSERT INTO exercise_logs (
                 id, session_id, user_id, exercise_id, order_index, exercise_name,
                 category, measurement_type, description, target_sets, target_sets_display,
                 target_reps_display, rest_label, warmup_weight_kg, working_weight_kg,
                 completed, notes, next_session_target, next_session_progression, version, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21)
               ON CONFLICT (id) DO UPDATE SET
                 order_index = EXCLUDED.order_index,
                 exercise_name = EXCLUDED.exercise_name,
                 category = EXCLUDED.category,
                 measurement_type = EXCLUDED.measurement_type,
                 description = EXCLUDED.description,
                 target_sets = EXCLUDED.target_sets,
                 target_sets_display = EXCLUDED.target_sets_display,
                 target_reps_display = EXCLUDED.target_reps_display,
                 rest_label = EXCLUDED.rest_label,
                 warmup_weight_kg = EXCLUDED.warmup_weight_kg,
                 working_weight_kg = EXCLUDED.working_weight_kg,
                 completed = EXCLUDED.completed,
                 notes = EXCLUDED.notes,
                 next_session_target = EXCLUDED.next_session_target,
                 next_session_progression = EXCLUDED.next_session_progression,
                 version = exercise_logs.version + 1,
                 updated_at = EXCLUDED.updated_at
               WHERE exercise_logs.user_id = $3
               RETURNING version`,
              [
                entityId,
                payload.sessionId,
                auth.userId,
                payload.exerciseId,
                payload.orderIndex,
                payload.exerciseName,
                payload.category ?? 'Custom',
                payload.measurementType ?? 'weight_reps',
                payload.description ?? '',
                payload.targetSets,
                payload.targetSetsDisplay,
                payload.targetRepsDisplay,
                payload.restLabel,
                payload.warmupWeightKg ?? null,
                payload.workingWeightKg ?? null,
                Boolean(payload.completed),
                payload.notes ?? '',
                nextSessionTarget,
                safeProgression,
                (expectedVersion ?? 0) + 1,
                now,
              ]
            )
          : await client.query(
              `INSERT INTO exercise_logs (
                 id, session_id, user_id, exercise_id, order_index, exercise_name,
                 category, measurement_type, description, target_sets, target_sets_display,
                 target_reps_display, rest_label, warmup_weight_kg, working_weight_kg,
                 completed, notes, next_session_target, version, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
               ON CONFLICT (id) DO UPDATE SET
                 order_index = EXCLUDED.order_index,
                 exercise_name = EXCLUDED.exercise_name,
                 category = EXCLUDED.category,
                 measurement_type = EXCLUDED.measurement_type,
                 description = EXCLUDED.description,
                 target_sets = EXCLUDED.target_sets,
                 target_sets_display = EXCLUDED.target_sets_display,
                 target_reps_display = EXCLUDED.target_reps_display,
                 rest_label = EXCLUDED.rest_label,
                 warmup_weight_kg = EXCLUDED.warmup_weight_kg,
                 working_weight_kg = EXCLUDED.working_weight_kg,
                 completed = EXCLUDED.completed,
                 notes = EXCLUDED.notes,
                 next_session_target = EXCLUDED.next_session_target,
                 version = exercise_logs.version + 1,
                 updated_at = EXCLUDED.updated_at
               WHERE exercise_logs.user_id = $3
               RETURNING version`,
              [
                entityId,
                payload.sessionId,
                auth.userId,
                payload.exerciseId,
                payload.orderIndex,
                payload.exerciseName,
                payload.category ?? 'Custom',
                payload.measurementType ?? 'weight_reps',
                payload.description ?? '',
                payload.targetSets,
                payload.targetSetsDisplay,
                payload.targetRepsDisplay,
                payload.restLabel,
                payload.warmupWeightKg ?? null,
                payload.workingWeightKg ?? null,
                Boolean(payload.completed),
                payload.notes ?? '',
                nextSessionTarget,
                (expectedVersion ?? 0) + 1,
                now,
              ]
            );
        if (logRes.rows.length > 0) {
          newVersion = Number(logRes.rows[0].version);
        }
        if (Array.isArray(payload.initialSets)) {
          for (const s of payload.initialSets as Record<string, unknown>[]) {
            const isComp = Boolean(s.isCompleted ?? s.completed);
            const rawStatus = typeof s.status === 'string' ? s.status : '';
            const safeStatus =
              rawStatus === 'completed' || rawStatus === 'skipped' || rawStatus === 'incomplete'
                ? rawStatus
                : isComp
                ? 'completed'
                : 'incomplete';
            await client.query(
              `INSERT INTO set_records (
                 id, exercise_log_id, session_id, user_id, set_number, reps,
                 raw_value, weight_kg, duration_seconds, set_type, status, measurement_type,
                 note, is_completed, needs_review, review_reason, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
               ON CONFLICT (id) DO NOTHING`,
              [
                s.id,
                entityId,
                payload.sessionId,
                auth.userId,
                s.setNumber,
                s.reps ?? s.repsNumeric ?? null,
                s.rawValue ?? s.rawReps ?? '',
                s.weightKg ?? null,
                s.durationSeconds ?? null,
                s.setType ?? (s.isAdditional ? 'additional' : 'prescribed'),
                safeStatus,
                s.measurementType ?? 'weight_reps',
                s.note ?? s.notes ?? '',
                isComp,
                Boolean(s.needsReview),
                s.reviewReason ?? '',
                now,
              ]
            );
          }
        }
      } else if (operation === 'DELETE_EXERCISE_LOG') {
        await client.query('DELETE FROM set_records WHERE exercise_log_id = $1 AND user_id = $2', [entityId, auth.userId]);
        await client.query('DELETE FROM exercise_logs WHERE id = $1 AND user_id = $2', [entityId, auth.userId]);
      } else if (operation === 'UPSERT_SET_RECORD') {
        const isComp = Boolean(payload.isCompleted ?? payload.completed);
        const rawStatus = typeof payload.status === 'string' ? payload.status : '';
        const safeStatus =
          rawStatus === 'completed' || rawStatus === 'skipped' || rawStatus === 'incomplete'
            ? rawStatus
            : isComp
            ? 'completed'
            : 'incomplete';
        await client.query(
          `INSERT INTO set_records (
             id, exercise_log_id, session_id, user_id, set_number, reps,
             raw_value, weight_kg, duration_seconds, set_type, status, measurement_type,
             note, is_completed, needs_review, review_reason, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           ON CONFLICT (id) DO UPDATE SET
             set_number = EXCLUDED.set_number,
             reps = EXCLUDED.reps,
             raw_value = EXCLUDED.raw_value,
             weight_kg = EXCLUDED.weight_kg,
             duration_seconds = EXCLUDED.duration_seconds,
             set_type = EXCLUDED.set_type,
             status = EXCLUDED.status,
             measurement_type = EXCLUDED.measurement_type,
             note = EXCLUDED.note,
             is_completed = EXCLUDED.is_completed,
             needs_review = EXCLUDED.needs_review,
             review_reason = EXCLUDED.review_reason,
             updated_at = EXCLUDED.updated_at
           WHERE set_records.user_id = $4`,
          [
            entityId,
            payload.exerciseLogId,
            payload.sessionId,
            auth.userId,
            payload.setNumber,
            payload.reps ?? payload.repsNumeric ?? null,
            payload.rawValue ?? payload.rawReps ?? '',
            payload.weightKg ?? null,
            payload.durationSeconds ?? null,
            payload.setType ?? (payload.isAdditional ? 'additional' : 'prescribed'),
            safeStatus,
            payload.measurementType ?? 'weight_reps',
            payload.note ?? payload.notes ?? '',
            isComp,
            Boolean(payload.needsReview),
            payload.reviewReason ?? '',
            now,
          ]
        );
      } else if (operation === 'DELETE_SET_RECORD') {
        await client.query('DELETE FROM set_records WHERE id = $1 AND user_id = $2', [entityId, auth.userId]);
      } else if (operation === 'UPSERT_SESSION_NOTE') {
        await client.query(
          `INSERT INTO session_notes (id, session_id, user_id, general_note, pre_match_adjusted, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (session_id) DO UPDATE SET
             general_note = EXCLUDED.general_note,
             pre_match_adjusted = EXCLUDED.pre_match_adjusted,
             updated_at = EXCLUDED.updated_at
           WHERE session_notes.user_id = $3`,
          [
            entityId,
            payload.sessionId,
            auth.userId,
            payload.generalNote ?? '',
            Boolean(payload.preMatchAdjusted),
            now,
          ]
        );
      } else if (operation === 'UPDATE_SCHEDULED_STATUS') {
        await client.query(
          `UPDATE scheduled_workouts SET status = $1, session_id = COALESCE($2, session_id), updated_at = $3
           WHERE id = $4 AND user_id = $5`,
          [payload.status, payload.sessionId ?? null, now, entityId, auth.userId]
        );
      } else if (operation === 'UPSERT_SCHEDULED_WORKOUT') {
        await client.query(
          `INSERT INTO scheduled_workouts (
             id, user_id, plan_id, week_id, template_id, template_code, category,
             week_number, day_of_week, day_name, scheduled_date, title, focus_label,
             is_recovery_day, is_pre_match, status, session_id, custom_exercises, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19)
           ON CONFLICT (id) DO UPDATE SET
             day_of_week = EXCLUDED.day_of_week,
             day_name = EXCLUDED.day_name,
             scheduled_date = EXCLUDED.scheduled_date,
             title = EXCLUDED.title,
             focus_label = EXCLUDED.focus_label,
             category = EXCLUDED.category,
             is_recovery_day = EXCLUDED.is_recovery_day,
             is_pre_match = EXCLUDED.is_pre_match,
             status = EXCLUDED.status,
             session_id = EXCLUDED.session_id,
             custom_exercises = EXCLUDED.custom_exercises,
             updated_at = EXCLUDED.updated_at
           WHERE scheduled_workouts.user_id = $2`,
          [
            entityId,
            auth.userId,
            payload.planId ?? 'plan-6day-athletic',
            payload.weekId ?? null,
            payload.templateId ?? null,
            payload.templateCode ?? 'CUSTOM',
            payload.category ?? '',
            payload.weekNumber,
            payload.dayOfWeek,
            payload.dayName,
            payload.scheduledDate,
            payload.title,
            payload.focusLabel ?? '',
            Boolean(payload.isRecoveryDay),
            Boolean(payload.isPreMatch),
            payload.status ?? 'pending',
            payload.sessionId ?? null,
            payload.customExercises ? JSON.stringify(payload.customExercises) : null,
            now,
          ]
        );
      } else if (operation === 'DELETE_SCHEDULED_WORKOUT') {
        await client.query(
          'DELETE FROM scheduled_workouts WHERE id = $1 AND user_id = $2 AND session_id IS NULL',
          [entityId, auth.userId]
        );
      } else if (operation === 'UPSERT_WEEK') {
        const existing = await client.query(
          'SELECT * FROM workout_weeks WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [entityId, auth.userId]
        );
        if (existing.rows.length > 0 && expectedVersion !== undefined && existing.rows[0].version !== expectedVersion) {
          throw new ConflictError(
            `Week "${existing.rows[0].name}" was updated elsewhere.`,
            existing.rows[0]
          );
        }
        const hasPhaseCol = (
          await client.query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'workout_weeks' AND column_name = 'phase_name'
             LIMIT 1`
          )
        ).rows.length > 0;
        const res = hasPhaseCol
          ? await client.query(
              `INSERT INTO workout_weeks (
                 id, user_id, plan_id, week_number, name, phase_name, description,
                 start_date, end_date, status, source_week_id, source_template_id,
                 created_at, updated_at, version
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 phase_name = EXCLUDED.phase_name,
                 description = EXCLUDED.description,
                 start_date = EXCLUDED.start_date,
                 end_date = EXCLUDED.end_date,
                 status = EXCLUDED.status,
                 updated_at = EXCLUDED.updated_at,
                 version = workout_weeks.version + 1
               WHERE workout_weeks.user_id = $2
               RETURNING version`,
              [
                entityId,
                auth.userId,
                payload.planId ?? 'plan-6day-athletic',
                payload.weekNumber,
                payload.name,
                payload.phaseName ?? '',
                payload.description ?? '',
                payload.startDate,
                payload.endDate,
                payload.status ?? 'active',
                payload.sourceWeekId ?? null,
                payload.sourceTemplateId ?? null,
                payload.createdAt ?? now,
                now,
                (expectedVersion ?? 0) + 1,
              ]
            )
          : await client.query(
              `INSERT INTO workout_weeks (
                 id, user_id, plan_id, week_number, name, description,
                 start_date, end_date, status, source_week_id, source_template_id,
                 created_at, updated_at, version
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 description = EXCLUDED.description,
                 start_date = EXCLUDED.start_date,
                 end_date = EXCLUDED.end_date,
                 status = EXCLUDED.status,
                 updated_at = EXCLUDED.updated_at,
                 version = workout_weeks.version + 1
               WHERE workout_weeks.user_id = $2
               RETURNING version`,
              [
                entityId,
                auth.userId,
                payload.planId ?? 'plan-6day-athletic',
                payload.weekNumber,
                payload.name,
                payload.description ?? '',
                payload.startDate,
                payload.endDate,
                payload.status ?? 'active',
                payload.sourceWeekId ?? null,
                payload.sourceTemplateId ?? null,
                payload.createdAt ?? now,
                now,
                (expectedVersion ?? 0) + 1,
              ]
            );
        newVersion = res.rows[0]?.version ?? newVersion;

        if (Array.isArray(payload.scheduledWorkouts)) {
          for (const s of payload.scheduledWorkouts as Record<string, unknown>[]) {
            await client.query(
              `INSERT INTO scheduled_workouts (
                 id, user_id, plan_id, week_id, template_id, template_code, category,
                 week_number, day_of_week, day_name, scheduled_date, title, focus_label,
                 is_recovery_day, is_pre_match, status, session_id, custom_exercises, updated_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19)
               ON CONFLICT (id) DO NOTHING`,
              [
                s.id,
                auth.userId,
                s.planId ?? 'plan-6day-athletic',
                entityId,
                s.templateId ?? null,
                s.templateCode ?? 'CUSTOM',
                s.category ?? '',
                s.weekNumber,
                s.dayOfWeek,
                s.dayName,
                s.scheduledDate,
                s.title,
                s.focusLabel ?? '',
                Boolean(s.isRecoveryDay),
                Boolean(s.isPreMatch),
                s.status ?? 'pending',
                s.sessionId ?? null,
                s.customExercises ? JSON.stringify(s.customExercises) : null,
                now,
              ]
            );
          }
        }
      } else if (operation === 'DELETE_WEEK') {
        const weekRes = await client.query(
          'SELECT week_number FROM workout_weeks WHERE id = $1 AND user_id = $2',
          [entityId, auth.userId]
        );
        const weekNum = weekRes.rows[0]?.week_number ?? null;
        const linked = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM workout_sessions ws
           JOIN scheduled_workouts sw ON sw.session_id = ws.id
           WHERE (sw.week_id = $1 OR ($3::int IS NOT NULL AND sw.week_number = $3))
             AND ws.user_id = $2`,
          [entityId, auth.userId, weekNum]
        );
        if ((linked.rows[0]?.cnt ?? 0) > 0) {
          throw new Error('Cannot delete a week with recorded workout sessions; archive it instead.');
        }
        await client.query(
          'DELETE FROM scheduled_workouts WHERE (week_id = $1 OR ($3::int IS NOT NULL AND week_number = $3)) AND user_id = $2',
          [entityId, auth.userId, weekNum]
        );
        await client.query('DELETE FROM workout_weeks WHERE id = $1 AND user_id = $2', [entityId, auth.userId]);
      } else if (operation === 'UPSERT_LIBRARY_EXERCISE') {
        await client.query(
          `INSERT INTO exercise_library (
             id, user_id, name, category, measurement_type, default_sets,
             default_reps_display, default_rest_label, description, notes,
             is_original, is_archived, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             category = EXCLUDED.category,
             measurement_type = EXCLUDED.measurement_type,
             default_sets = EXCLUDED.default_sets,
             default_reps_display = EXCLUDED.default_reps_display,
             default_rest_label = EXCLUDED.default_rest_label,
             description = EXCLUDED.description,
             notes = EXCLUDED.notes,
             is_archived = EXCLUDED.is_archived,
             updated_at = EXCLUDED.updated_at
           WHERE exercise_library.user_id = $2`,
          [
            entityId,
            auth.userId,
            payload.name,
            payload.category,
            payload.measurementType,
            payload.defaultSets,
            payload.defaultRepsDisplay,
            payload.defaultRestLabel,
            payload.description ?? '',
            payload.notes ?? '',
            Boolean(payload.isOriginal),
            Boolean(payload.isArchived),
            payload.createdAt ?? now,
            now,
          ]
        );
      } else if (operation === 'UPSERT_PROGRAMME_TEMPLATE') {
        const existingTpl = await client.query(
          'SELECT user_id, is_default FROM programme_templates WHERE id = $1 FOR UPDATE',
          [entityId]
        );
        if (existingTpl.rows.length > 0) {
          if (existingTpl.rows[0].user_id !== auth.userId) {
            throw new ForbiddenMutationError('Cannot modify another athlete\'s template.');
          }
          if (existingTpl.rows[0].is_default === true) {
            throw new ForbiddenMutationError(
              'The default programme template is protected and cannot be modified. Duplicate it to customize.'
            );
          }
        }
        await client.query(
          `INSERT INTO programme_templates (id, user_id, name, description, is_default, days_json, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             days_json = EXCLUDED.days_json,
             updated_at = EXCLUDED.updated_at
           WHERE programme_templates.user_id = $2 AND programme_templates.is_default = FALSE`,
          [
            entityId,
            auth.userId,
            payload.name,
            payload.description ?? '',
            Boolean(payload.isDefault),
            JSON.stringify(payload.days ?? []),
            payload.createdAt ?? now,
            now,
          ]
        );
      } else if (operation === 'DELETE_PROGRAMME_TEMPLATE') {
        await client.query(
          'DELETE FROM programme_templates WHERE id = $1 AND user_id = $2 AND is_default = FALSE',
          [entityId, auth.userId]
        );
      }

      await client.query(
        `INSERT INTO sync_operations_log (op_id, user_id, entity_type, entity_id, operation)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (op_id, user_id) DO NOTHING`,
        [opId, auth.userId, entityType, entityId, operation]
      );

      await client.query(
        `INSERT INTO sync_device_status (user_id, last_sync_at, pending_count, failed_count, status, updated_at)
         VALUES ($1, NOW(), 0, 0, 'synced', NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           last_sync_at = NOW(),
           pending_count = 0,
           status = 'synced',
           updated_at = NOW()`,
        [auth.userId]
      );

      return { idempotentReplay: false, newVersion };
    });

    return jsonResponse(200, { ok: true, ...result });
  } catch (err) {
    if (err instanceof ForbiddenMutationError) {
      await recordAuditEvent(pool, {
        actorId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        actionType: 'FORBIDDEN_MUTATION',
        targetEntity: entityType,
        targetId: entityId,
        outcome: 'denied',
        metadata: { operation, reason: err.message.slice(0, 160) },
      });
      return jsonResponse(403, { error: err.message });
    }

    if (err instanceof SchemaCompatibilityError) {
      return jsonResponse(409, {
        error: err.message,
        code: err.code,
      });
    }

    if (err instanceof ConflictError) {
      await recordAuditEvent(pool, {
        actorId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        actionType: 'CONCURRENCY_CONFLICT',
        targetEntity: entityType,
        targetId: entityId,
        outcome: 'failure',
        metadata: { operation, expectedVersion },
      });
      return jsonResponse(409, {
        error: err.message,
        conflict: true,
        latestRecord: err.latestRecord,
      });
    }

    const msg = err instanceof Error ? err.message : 'Database mutation failed';
    try {
      await pool.query(
        `INSERT INTO sync_operation_failures (id, op_id, user_id, entity_type, entity_id, operation, error_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [`sf-${crypto.randomUUID()}`, opId, auth.userId, entityType, entityId, operation, msg.slice(0, 300)]
      );
      await recordAuditEvent(pool, {
        actorId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        actionType: 'API_MUTATION_FAILED',
        targetEntity: entityType,
        targetId: entityId,
        outcome: 'failure',
        metadata: { operation, error: msg.slice(0, 160) },
      });
    } catch {
      // ignore secondary telemetry error
    }
    return jsonResponse(500, { error: msg });
  }
};

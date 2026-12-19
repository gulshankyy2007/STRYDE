import type { Handler } from '@netlify/functions';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { getPool } from './_lib/db';

const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

function formatPgDateOnly(val: Date | string): string {
  if (typeof val === 'string') return val.slice(0, 10);
  const y = val.getFullYear();
  const m = String(val.getMonth() + 1).padStart(2, '0');
  const d = String(val.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getIsoWeekdayFromDateOnly(dateISO: string): { dayOfWeek: number; dayName: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO);
  if (!match) return { dayOfWeek: 1, dayName: 'Monday' };
  const utcDay = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  ).getUTCDay();
  const dayOfWeek = utcDay === 0 ? 7 : utcDay;
  return { dayOfWeek, dayName: WEEKDAY_NAMES[dayOfWeek - 1] };
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const pool = getPool();
  const auth = await verifyActiveSession(
    pool,
    event.headers.authorization || event.headers.Authorization,
    event.headers.cookie || event.headers.Cookie
  );
  if (!auth) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }
  if (!auth.hasAthleteAccess) {
    return jsonResponse(403, { error: 'Athlete workout access is not enabled for this account' });
  }

  try {
    const [
      plansRes,
      templatesRes2,
      exercisesRes,
      sessionsRes,
      logsRes,
      setsRes,
      schedRes,
      notesRes,
      weeksRes,
      templatesRes,
      libraryRes,
    ] = await Promise.all([
      pool.query('SELECT * FROM workout_plans WHERE user_id = $1', [auth.userId]),
      pool.query('SELECT * FROM workout_templates WHERE user_id = $1', [auth.userId]),
      pool.query(
        `SELECT e.* FROM exercises e
         JOIN workout_templates t ON t.id = e.template_id
         WHERE t.user_id = $1 ORDER BY e.order_index ASC`,
        [auth.userId]
      ),
      pool.query('SELECT * FROM workout_sessions WHERE user_id = $1 ORDER BY session_date DESC', [auth.userId]),
      pool.query('SELECT * FROM exercise_logs WHERE user_id = $1 ORDER BY order_index ASC', [auth.userId]),
      pool.query('SELECT * FROM set_records WHERE user_id = $1 ORDER BY set_number ASC', [auth.userId]),
      pool.query('SELECT * FROM scheduled_workouts WHERE user_id = $1 ORDER BY scheduled_date ASC, title ASC, id ASC', [auth.userId]),
      pool.query('SELECT * FROM session_notes WHERE user_id = $1', [auth.userId]),
      pool.query('SELECT * FROM workout_weeks WHERE user_id = $1 ORDER BY week_number ASC', [auth.userId]),
      pool.query('SELECT * FROM programme_templates WHERE user_id = $1', [auth.userId]),
      pool.query('SELECT * FROM exercise_library WHERE user_id = $1', [auth.userId]),
    ]);

    const exByTpl = new Map<string, unknown[]>();
    for (const e of exercisesRes.rows) {
      const list = exByTpl.get(e.template_id) ?? [];
      list.push({
        id: e.id,
        templateId: e.template_id,
        orderIndex: e.order_index,
        name: e.name,
        targetSets: e.target_sets,
        targetSetsDisplay: e.target_sets_display,
        targetRepsDisplay: e.target_reps_display,
        targetMinReps: e.target_min_reps,
        targetMaxReps: e.target_max_reps,
        isPerSide: e.is_per_side,
        isBodyweight: e.is_bodyweight,
        restLabel: e.rest_label,
        isPreMatchReducible: e.is_pre_match_reducible,
      });
      exByTpl.set(e.template_id, list);
    }

    return jsonResponse(200, {
      userId: auth.userId,
      workoutPlans: plansRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        subtitle: r.subtitle ?? '',
        splitFormat: r.split_format,
        targetIntensity: r.target_intensity,
        overloadSystem: r.overload_system,
        volumeManagement: r.volume_management,
        primaryRecovery: r.primary_recovery,
        rules: r.rules_json ?? [],
        weeklySchedule: r.weekly_schedule_json ?? [],
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      workoutTemplates: templatesRes2.rows.map((r) => ({
        id: r.id,
        planId: r.plan_id,
        code: r.code,
        name: r.name,
        shortName: r.short_name,
        subtitle: r.subtitle ?? '',
        scheduleLabel: r.schedule_label,
        assignedDays: r.assigned_days ?? [],
        exercises: exByTpl.get(r.id) ?? [],
      })),
      sessions: sessionsRes.rows.map((r) => {
        const sessionDate = formatPgDateOnly(r.session_date);
        const derived = getIsoWeekdayFromDateOnly(sessionDate);
        const rawSubtitle = r.session_subtitle ?? '';
        const subtitleMatch = rawSubtitle.match(
          /^Week\s+\d+\s+[—-]\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(.*)$/i
        );
        const sessionSubtitle = subtitleMatch
          ? `Week ${r.week_number} — ${derived.dayName}${subtitleMatch[1] ?? ''}`
          : !rawSubtitle
          ? `Week ${r.week_number} — ${derived.dayName}${r.is_pre_match ? ' (Pre-Match Protocol)' : ''}`
          : rawSubtitle;
        return {
          id: r.id,
          userId: r.user_id,
          scheduledWorkoutId: r.scheduled_workout_id,
          templateId: r.template_id,
          templateCode: r.template_code,
          category: r.category ?? '',
          title: r.title,
          sessionSubtitle,
          weekNumber: r.week_number,
          dayOfWeek: derived.dayOfWeek,
          sessionDate,
          status: r.status,
          isPreMatch: r.is_pre_match,
          prescribedSnapshot: r.prescribed_snapshot ?? [],
          startedAt: new Date(r.started_at).toISOString(),
          completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
          updatedAt: new Date(r.updated_at).toISOString(),
          version: r.version,
          syncStatus: 'synced',
        };
      }),
      exerciseLogs: logsRes.rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        userId: r.user_id,
        exerciseId: r.exercise_id,
        orderIndex: r.order_index,
        exerciseName: r.exercise_name,
        category: r.category ?? 'Custom',
        measurementType: r.measurement_type ?? 'weight_reps',
        description: r.description ?? '',
        targetSets: r.target_sets,
        targetSetsDisplay: r.target_sets_display,
        targetRepsDisplay: r.target_reps_display,
        restLabel: r.rest_label,
        warmupWeightKg: r.warmup_weight_kg !== null ? Number(r.warmup_weight_kg) : null,
        workingWeightKg: r.working_weight_kg !== null ? Number(r.working_weight_kg) : null,
        notes: r.notes ?? '',
        nextSessionTarget: r.next_session_target ?? '',
        nextSessionProgression: r.next_session_progression ?? null,
        completed: r.completed,
        updatedAt: new Date(r.updated_at).toISOString(),
        version: r.version,
      })),
      setRecords: setsRes.rows.map((r) => ({
        id: r.id,
        exerciseLogId: r.exercise_log_id,
        sessionId: r.session_id,
        userId: r.user_id,
        setNumber: r.set_number,
        reps: r.reps,
        rawValue: r.raw_value ?? '',
        weightKg: r.weight_kg !== null && r.weight_kg !== undefined ? Number(r.weight_kg) : null,
        setType: r.set_type ?? 'prescribed',
        status: r.status ?? (r.is_completed ? 'completed' : 'incomplete'),
        measurementType: r.measurement_type ?? 'weight_reps',
        durationSeconds: r.duration_seconds ?? null,
        note: r.note ?? '',
        isCompleted: r.is_completed,
        needsReview: Boolean(r.needs_review),
        reviewReason: r.review_reason ?? '',
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      scheduledWorkouts: schedRes.rows.map((r) => {
        const scheduledDate = formatPgDateOnly(r.scheduled_date);
        const derived = getIsoWeekdayFromDateOnly(scheduledDate);
        return {
          id: r.id,
          userId: r.user_id,
          planId: r.plan_id,
          weekId: r.week_id ?? undefined,
          templateId: r.template_id,
          templateCode: r.template_code,
          category: r.category ?? '',
          weekNumber: r.week_number,
          dayOfWeek: derived.dayOfWeek,
          dayName: derived.dayName,
          scheduledDate,
          title: r.title,
          focusLabel: r.focus_label ?? '',
          isRecoveryDay: r.is_recovery_day,
          isPreMatch: r.is_pre_match,
          status: r.status,
          sessionId: r.session_id,
          customExercises: r.custom_exercises ?? undefined,
          updatedAt: new Date(r.updated_at).toISOString(),
          version: r.version,
        };
      }),
      sessionNotes: notesRes.rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        userId: r.user_id,
        generalNote: r.general_note ?? '',
        preMatchAdjusted: r.pre_match_adjusted,
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      workoutWeeks: weeksRes.rows.map((r) => {
        const rawName = String(r.name ?? `Week ${r.week_number}`);
        const phaseMatch = rawName.match(/^Week\s+\d+\s*[—-]\s*(.+)$/i);
        const phaseName =
          typeof r.phase_name === 'string' && r.phase_name.trim()
            ? r.phase_name.trim()
            : phaseMatch
            ? phaseMatch[1].trim()
            : '';
        return {
          id: r.id,
          userId: r.user_id,
          planId: r.plan_id,
          weekNumber: r.week_number,
          name: rawName,
          phaseName,
          description: r.description ?? '',
          startDate: formatPgDateOnly(r.start_date),
          endDate: formatPgDateOnly(r.end_date),
          status: r.status,
          sourceWeekId: r.source_week_id,
          sourceTemplateId: r.source_template_id,
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
          version: r.version,
        };
      }),
      programmeTemplates: templatesRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        description: r.description ?? '',
        isDefault: r.is_default,
        days: r.days_json ?? [],
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      exerciseLibrary: libraryRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        category: r.category,
        measurementType: r.measurement_type,
        defaultSets: r.default_sets,
        defaultRepsDisplay: r.default_reps_display,
        defaultRestLabel: r.default_rest_label,
        description: r.description ?? '',
        notes: r.notes ?? '',
        isOriginal: r.is_original,
        isArchived: r.is_archived,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Failed to load sessions',
    });
  }
};

import { getExerciseMeta } from '../data/workbookSeed';
import type {
  ExerciseLog,
  ScheduledWorkout,
  SetRecord,
  WorkoutSession,
  WorkoutWeek,
} from '../types/workout';
import {
  formatMicrocycleLabel,
  getCalendarWeekBounds,
  resolveMicrocyclePhaseMap,
} from '../utils/calendarDate';

export interface ExerciseProgressPoint {
  sessionId: string;
  date: string;
  weekLabel: string;
  workingWeightKg: number | null;
  totalReps: number;
  completedSets: number;
  skippedSets: number;
  volumeKg: number;
  est1RM: number | null;
  notes: string;
  nextSessionTarget: string;
}

export interface ExercisePersonalRecords {
  maxWeightKg: number | null;
  maxRepsAtMaxWeight: number | null;
  maxSessionVolumeKg: number | null;
  totalCompletedSets: number;
  totalRecordedReps: number;
}

export function getEffectiveSetWeight(set: SetRecord, log: ExerciseLog): number | null {
  return set.weightKg ?? log.workingWeightKg ?? null;
}

export function isWeightedRepExercise(log: ExerciseLog): boolean {
  const mt = log.measurementType ?? 'weight_reps';
  return mt === 'weight_reps' && (log.workingWeightKg !== null || mt === 'weight_reps');
}

export function computeSetVolumeKg(set: SetRecord, log: ExerciseLog): number {
  if (!set.isCompleted || set.status === 'skipped') return 0;
  if (set.reps === null || set.reps <= 0) return 0;
  if (log.measurementType === 'timed_hold' || log.measurementType === 'reps_only') return 0;
  const wt = getEffectiveSetWeight(set, log);
  if (wt === null || wt <= 0) return 0;
  return wt * set.reps;
}

export function estimate1RM(weightKg: number | null, reps: number | null): number | null {
  if (!weightKg || weightKg <= 0 || !reps || reps <= 0) return null;
  if (reps === 1) return weightKg;
  // Epley formula rounded to 1 decimal
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export function computeDashboardMetrics(
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[],
  scheduled: ScheduledWorkout[]
) {
  const completedSessions = sessions.filter((s) => s.status === 'completed');
  const completedSetRecords = sets.filter((s) => s.isCompleted && s.status !== 'skipped');
  const totalWorkingSets = completedSetRecords.length;
  const totalRecordedReps = completedSetRecords.reduce((sum, s) => sum + (s.reps ?? 0), 0);

  const logById = new Map(logs.map((l) => [l.id, l]));
  let totalVolumeKg = 0;
  for (const s of completedSetRecords) {
    const log = logById.get(s.exerciseLogId);
    if (log) totalVolumeKg += computeSetVolumeKg(s, log);
  }

  // Monthly consistency: training days in latest month (excluding recovery days)
  const trainingScheduled = scheduled.filter((s) => !s.isRecoveryDay);
  const completedScheduled = trainingScheduled.filter((s) => s.status === 'completed');
  const overallConsistencyPct =
    trainingScheduled.length > 0
      ? Math.round((completedScheduled.length / trainingScheduled.length) * 100)
      : 0;

  // Streak of completed non-recovery scheduled workouts (ignoring recovery days)
  const orderedTraining = [...trainingScheduled].sort((a, b) =>
    b.scheduledDate.localeCompare(a.scheduledDate)
  );
  let streak = 0;
  for (const item of orderedTraining) {
    if (item.status === 'pending' || item.status === 'in_progress') continue;
    if (item.status === 'completed') streak += 1;
    else break;
  }

  return {
    completedSessionsCount: completedSessions.length,
    totalWorkingSets,
    totalRecordedReps,
    totalVolumeKg: Math.round(totalVolumeKg),
    overallConsistencyPct,
    currentStreak: streak,
  };
}

export function computeExerciseAnalytics(
  exerciseName: string,
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[],
  dateFrom?: string,
  dateTo?: string
): { points: ExerciseProgressPoint[]; records: ExercisePersonalRecords } {
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const setsByLog = new Map<string, SetRecord[]>();
  for (const sr of sets) {
    const arr = setsByLog.get(sr.exerciseLogId) ?? [];
    arr.push(sr);
    setsByLog.set(sr.exerciseLogId, arr);
  }

  const points: ExerciseProgressPoint[] = [];

  for (const log of logs) {
    if (log.exerciseName.toLowerCase() !== exerciseName.toLowerCase()) continue;
    const sess = sessionById.get(log.sessionId);
    if (!sess) continue;
    if (dateFrom && sess.sessionDate < dateFrom) continue;
    if (dateTo && sess.sessionDate > dateTo) continue;

    const logSets = setsByLog.get(log.id) ?? [];
    const completed = logSets.filter((s) => s.isCompleted && s.status !== 'skipped');
    const skipped = logSets.filter((s) => s.status === 'skipped');
    const totalReps = completed.reduce((acc, s) => acc + (s.reps ?? 0), 0);
    const volumeKg = completed.reduce((acc, s) => acc + computeSetVolumeKg(s, log), 0);

    let best1RM: number | null = null;
    let sessionMaxWeight: number | null = completed.length > 0 ? log.workingWeightKg : null;
    for (const s of completed) {
      const eff = getEffectiveSetWeight(s, log);
      if (eff !== null && (sessionMaxWeight === null || eff > sessionMaxWeight)) {
        sessionMaxWeight = eff;
      }
      const est = estimate1RM(eff, s.reps);
      if (est !== null && (best1RM === null || est > best1RM)) best1RM = est;
    }

    points.push({
      sessionId: sess.id,
      date: sess.sessionDate,
      weekLabel: formatMicrocycleLabel(sess.weekNumber),
      workingWeightKg: sessionMaxWeight,
      totalReps,
      completedSets: completed.length,
      skippedSets: skipped.length,
      volumeKg: Math.round(volumeKg),
      est1RM: best1RM,
      notes: log.notes,
      nextSessionTarget: log.nextSessionTarget,
    });
  }

  points.sort((a, b) => a.date.localeCompare(b.date));

  let maxWeightKg: number | null = null;
  let maxRepsAtMaxWeight: number | null = null;
  let maxSessionVolumeKg: number | null = null;
  let totalCompletedSets = 0;
  let totalRecordedReps = 0;

  for (const p of points) {
    totalCompletedSets += p.completedSets;
    totalRecordedReps += p.totalReps;
    if (p.volumeKg > 0 && (maxSessionVolumeKg === null || p.volumeKg > maxSessionVolumeKg)) {
      maxSessionVolumeKg = p.volumeKg;
    }
    if (p.completedSets > 0 && p.workingWeightKg !== null) {
      if (maxWeightKg === null || p.workingWeightKg > maxWeightKg) {
        maxWeightKg = p.workingWeightKg;
        maxRepsAtMaxWeight = p.totalReps;
      } else if (p.workingWeightKg === maxWeightKg && (maxRepsAtMaxWeight === null || p.totalReps > maxRepsAtMaxWeight)) {
        maxRepsAtMaxWeight = p.totalReps;
      }
    }
  }

  return {
    points,
    records: {
      maxWeightKg,
      maxRepsAtMaxWeight,
      maxSessionVolumeKg,
      totalCompletedSets,
      totalRecordedReps,
    },
  };
}

export interface MuscleGroupStat {
  category: string;
  completedSets: number;
  percentage: number;
  volumeKg: number;
}

export function computeMuscleGroupDistribution(
  logs: ExerciseLog[],
  sets: SetRecord[]
): MuscleGroupStat[] {
  const setsByLog = new Map<string, SetRecord[]>();
  for (const s of sets) {
    const arr = setsByLog.get(s.exerciseLogId) ?? [];
    arr.push(s);
    setsByLog.set(s.exerciseLogId, arr);
  }

  const byCat = new Map<string, { completedSets: number; volumeKg: number }>();
  for (const log of logs) {
    const knownMeta = getExerciseMeta(log.exerciseId);
    const cat: string =
      log.category && log.category !== 'Custom'
        ? log.category
        : knownMeta.category !== 'Custom'
        ? knownMeta.category
        : log.category === 'Custom'
        ? 'Custom'
        : 'Uncategorised';

    const cur = byCat.get(cat) ?? { completedSets: 0, volumeKg: 0 };
    const logSets = (setsByLog.get(log.id) ?? []).filter((s) => s.isCompleted && s.status !== 'skipped');
    cur.completedSets += logSets.length;
    for (const s of logSets) {
      cur.volumeKg += computeSetVolumeKg(s, log);
    }
    byCat.set(cat, cur);
  }

  const entries = Array.from(byCat.entries())
    .map(([category, v]) => ({
      category,
      completedSets: v.completedSets,
      volumeKg: Math.round(v.volumeKg),
    }))
    .filter((d) => d.completedSets > 0)
    .sort((a, b) => b.completedSets - a.completedSets);

  const totalSets = entries.reduce((sum, e) => sum + e.completedSets, 0);
  if (totalSets === 0) return [];

  // Largest-remainder (Hamilton) integer percentage rounding so percentages sum to 100%
  const rawPcts = entries.map((e) => (e.completedSets / totalSets) * 100);
  const floored = rawPcts.map((p) => Math.floor(p));
  let remainder = 100 - floored.reduce((a, b) => a + b, 0);
  const order = rawPcts
    .map((p, idx) => ({ idx, frac: p - floored[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < order.length && remainder > 0; i++) {
    floored[order[i].idx] += 1;
    remainder -= 1;
  }

  return entries.map((e, idx) => ({
    ...e,
    percentage: floored[idx],
  }));
}

export function computeMicrocycleAnalyticsSeries(
  scheduled: ScheduledWorkout[],
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[],
  workoutWeeks: WorkoutWeek[] = []
) {
  const phaseByWeek = resolveMicrocyclePhaseMap(workoutWeeks);
  const weekNums = Array.from(new Set(scheduled.map((s) => s.weekNumber))).sort((a, b) => a - b);
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const logById = new Map(logs.map((l) => [l.id, l]));

  return weekNums.map((wk) => {
    const wkSched = scheduled.filter((s) => s.weekNumber === wk && !s.isRecoveryDay);
    const completedWorkouts = wkSched.filter((s) => s.status === 'completed').length;
    const skippedWorkouts = wkSched.filter((s) => s.status === 'skipped').length;
    const pendingWorkouts = wkSched.filter((s) => s.status === 'pending' || s.status === 'in_progress').length;

    const wkSessionIds = new Set(sessions.filter((s) => s.weekNumber === wk).map((s) => s.id));
    let volumeKg = 0;
    let completedSets = 0;
    let skippedSets = 0;

    for (const sr of sets) {
      if (!wkSessionIds.has(sr.sessionId)) continue;
      if (sr.status === 'skipped') {
        skippedSets += 1;
      } else if (sr.isCompleted) {
        completedSets += 1;
        const log = logById.get(sr.exerciseLogId);
        if (log && sessionById.get(sr.sessionId)) {
          volumeKg += computeSetVolumeKg(sr, log);
        }
      }
    }

    return {
      week: `M${wk}`,
      microcycleLabel: formatMicrocycleLabel(wk),
      phaseName: phaseByWeek.get(wk) ?? 'Unassigned Phase',
      weekNumber: wk,
      completedWorkouts,
      skippedWorkouts,
      pendingWorkouts,
      totalWorkouts: wkSched.length,
      completionPct: wkSched.length > 0 ? Math.round((completedWorkouts / wkSched.length) * 100) : 0,
      volumeKg: Math.round(volumeKg),
      completedSets,
      skippedSets,
    };
  });
}

export const computeWeeklyAnalyticsSeries = computeMicrocycleAnalyticsSeries;

export function computePhaseAnalyticsSeries(
  scheduled: ScheduledWorkout[],
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[],
  workoutWeeks: WorkoutWeek[]
) {
  const microcycles = computeMicrocycleAnalyticsSeries(
    scheduled,
    sessions,
    logs,
    sets,
    workoutWeeks
  );
  const phaseMap = new Map<
    string,
    {
      phaseName: string;
      microcycleCount: number;
      completedWorkouts: number;
      totalWorkouts: number;
      volumeKg: number;
      completedSets: number;
    }
  >();

  for (const m of microcycles) {
    const cur = phaseMap.get(m.phaseName) ?? {
      phaseName: m.phaseName,
      microcycleCount: 0,
      completedWorkouts: 0,
      totalWorkouts: 0,
      volumeKg: 0,
      completedSets: 0,
    };
    cur.microcycleCount += 1;
    cur.completedWorkouts += m.completedWorkouts;
    cur.totalWorkouts += m.totalWorkouts;
    cur.volumeKg += m.volumeKg;
    cur.completedSets += m.completedSets;
    phaseMap.set(m.phaseName, cur);
  }

  return Array.from(phaseMap.values()).map((p) => ({
    ...p,
    completionPct: p.totalWorkouts > 0 ? Math.round((p.completedWorkouts / p.totalWorkouts) * 100) : 0,
  }));
}

export function computeCalendarWeekActivity(
  scheduled: ScheduledWorkout[],
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[]
) {
  const logById = new Map(logs.map((l) => [l.id, l]));
  const map = new Map<
    string,
    {
      startDate: string;
      endDate: string;
      scheduledWorkouts: number;
      completedWorkouts: number;
      volumeKg: number;
      completedSets: number;
    }
  >();

  const ensureWeek = (dateISO: string) => {
    const bounds = getCalendarWeekBounds(dateISO);
    const key = `${bounds.startDate}..${bounds.endDate}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        scheduledWorkouts: 0,
        completedWorkouts: 0,
        volumeKg: 0,
        completedSets: 0,
      };
      map.set(key, entry);
    }
    return entry;
  };

  for (const sw of scheduled) {
    if (sw.isRecoveryDay) continue;
    const entry = ensureWeek(sw.scheduledDate);
    entry.scheduledWorkouts += 1;
  }

  const sessionWeekKey = new Map<string, string>();
  for (const sess of sessions) {
    const entry = ensureWeek(sess.sessionDate);
    sessionWeekKey.set(sess.id, `${entry.startDate}..${entry.endDate}`);
    if (sess.status === 'completed') {
      entry.completedWorkouts += 1;
    }
  }

  for (const sr of sets) {
    if (!sr.isCompleted || sr.status === 'skipped') continue;
    const key = sessionWeekKey.get(sr.sessionId);
    if (!key) continue;
    const entry = map.get(key);
    const log = logById.get(sr.exerciseLogId);
    if (!entry) continue;
    entry.completedSets += 1;
    if (log) entry.volumeKg += computeSetVolumeKg(sr, log);
  }

  return Array.from(map.values())
    .map((e) => ({
      ...e,
      label: `${e.startDate} → ${e.endDate}`,
      volumeKg: Math.round(e.volumeKg),
    }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function escapeCsvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportWorkoutsToCSV(
  sessions: WorkoutSession[],
  logs: ExerciseLog[],
  sets: SetRecord[],
  workoutWeeks: WorkoutWeek[] = []
): string {
  const phaseByWeek = resolveMicrocyclePhaseMap(workoutWeeks);
  const headers = [
    'Session Date',
    'Training Phase',
    'Training Microcycle',
    'Session Title',
    'Session Status',
    'Exercise',
    'Category',
    'Prescribed Target',
    'Warm-Up (kg)',
    'Working Weight (kg)',
    'Set #',
    'Set Type',
    'Set Status',
    'Set Weight (kg)',
    'Reps / Raw Value',
    'Set Note',
    'Exercise Notes',
    'Next Session Target',
  ];

  const logsBySession = new Map<string, ExerciseLog[]>();
  for (const l of logs) {
    const arr = logsBySession.get(l.sessionId) ?? [];
    arr.push(l);
    logsBySession.set(l.sessionId, arr);
  }

  const setsByLog = new Map<string, SetRecord[]>();
  for (const s of sets) {
    const arr = setsByLog.get(s.exerciseLogId) ?? [];
    arr.push(s);
    setsByLog.set(s.exerciseLogId, arr);
  }

  const rows: string[] = [headers.map(escapeCsvField).join(',')];

  const sortedSessions = [...sessions].sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
  for (const sess of sortedSessions) {
    const phaseName = phaseByWeek.get(sess.weekNumber) ?? 'Unassigned Phase';
    const microcycleLabel = formatMicrocycleLabel(sess.weekNumber);
    const sessLogs = (logsBySession.get(sess.id) ?? []).sort((a, b) => a.orderIndex - b.orderIndex);
    for (const log of sessLogs) {
      const logSets = (setsByLog.get(log.id) ?? []).sort((a, b) => a.setNumber - b.setNumber);
      if (logSets.length === 0) {
        rows.push(
          [
            sess.sessionDate,
            phaseName,
            microcycleLabel,
            sess.title,
            sess.status,
            log.exerciseName,
            log.category ?? '',
            `${log.targetSetsDisplay} x ${log.targetRepsDisplay}`,
            log.warmupWeightKg,
            log.workingWeightKg,
            '',
            '',
            '',
            '',
            '',
            '',
            log.notes,
            log.nextSessionTarget,
          ]
            .map(escapeCsvField)
            .join(',')
        );
      } else {
        for (const sr of logSets) {
          rows.push(
            [
              sess.sessionDate,
              phaseName,
              microcycleLabel,
              sess.title,
              sess.status,
              log.exerciseName,
              log.category ?? '',
              `${log.targetSetsDisplay} x ${log.targetRepsDisplay}`,
              log.warmupWeightKg,
              log.workingWeightKg,
              sr.setNumber,
              sr.setType ?? 'prescribed',
              sr.status ?? (sr.isCompleted ? 'completed' : 'incomplete'),
              sr.weightKg ?? log.workingWeightKg ?? '',
              sr.rawValue,
              sr.note ?? '',
              log.notes,
              log.nextSessionTarget,
            ]
              .map(escapeCsvField)
              .join(',')
          );
        }
      }
    }
  }

  return rows.join('\n');
}

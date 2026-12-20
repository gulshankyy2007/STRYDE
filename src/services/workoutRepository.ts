import {
  detectSetReviewFlag,
  getExerciseMeta,
  parseNumericReps,
  STANDARD_WEEKLY_SCHEDULE,
} from '../data/workbookSeed';
import { cloudStore } from './cloudStore';
import {
  addDaysISO,
  formatSessionCalendarSubtitle,
  getTodayLocalDateISO,
  getWeekdayNameFromISO,
  getWeekdayNumberFromISO,
  parseISODate,
} from '../utils/calendarDate';
import {
  assertValidSessionTransition,
  type SessionLifecycleState,
} from './stateTransitions';
import type {
  ExerciseCategory,
  ExerciseLog,
  MeasurementType,
  NextSessionProgression,
  PrescribedExerciseSnapshot,
  ScheduledWorkout,
  SessionNote,
  SetRecord,
  WorkoutSession,
  WorkoutStatus,
} from '../types/workout';

type SetStatusType = 'completed' | 'skipped' | 'incomplete';

export function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function resolveActiveIdentity(): { userId: string; planId: string } {
  const snap = cloudStore.getSnapshot();
  const userId = snap.user?.id || snap.workoutPlans[0]?.userId || '';
  const planId = snap.workoutPlans[0]?.id || 'plan-6day-athletic';
  return { userId, planId };
}

export async function startSessionFromSchedule(
  scheduledWorkoutId: string,
  options?: { sessionDate?: string }
): Promise<WorkoutSession> {
  const snap = cloudStore.getSnapshot();
  const scheduled = snap.scheduledWorkouts.find((s) => s.id === scheduledWorkoutId);
  if (!scheduled) throw new Error(`Scheduled workout ${scheduledWorkoutId} not found`);

  if (scheduled.sessionId) {
    const existing = snap.workoutSessions.find((s) => s.id === scheduled.sessionId);
    if (existing) {
      if (scheduled.status === 'pending' || scheduled.status === 'skipped') {
        assertValidSessionTransition(scheduled.status as SessionLifecycleState, 'in_progress');
        const now = new Date().toISOString();
        const updated: WorkoutSession = {
          ...existing,
          status: 'in_progress',
          startedAt: existing.startedAt || now,
          updatedAt: now,
          version: existing.version + 1,
        };
        await cloudStore.mutate(
          {
            entityType: 'session',
            entityId: existing.id,
            operation: 'UPSERT_SESSION',
            expectedVersion: existing.version,
            payload: updated as unknown as Record<string, unknown>,
          },
          (cur) => ({
            workoutSessions: cur.workoutSessions.map((s) => (s.id === existing.id ? updated : s)),
            scheduledWorkouts: cur.scheduledWorkouts.map((sw) =>
              sw.id === scheduled.id ? { ...sw, status: 'in_progress', updatedAt: now } : sw
            ),
          })
        );
        return updated;
      }
      return existing;
    }
  }

  let prescribedSnapshot: PrescribedExerciseSnapshot[] = [];
  let templateId = scheduled.templateId ?? '';
  let templateCode: 'W1' | 'W2' | 'W3' | 'CUSTOM' =
    scheduled.templateCode === 'RECOVERY' ? 'CUSTOM' : scheduled.templateCode;

  if (scheduled.customExercises && scheduled.customExercises.length > 0) {
    prescribedSnapshot = scheduled.customExercises;
  } else if (scheduled.templateId) {
    const template = snap.workoutTemplates.find((t) => t.id === scheduled.templateId);
    if (template) {
      templateId = template.id;
      templateCode = template.code;
      prescribedSnapshot = template.exercises.map((ex) => {
        const meta = getExerciseMeta(ex.id);
        return {
          exerciseId: ex.id,
          orderIndex: ex.orderIndex,
          name: ex.name,
          category: meta.category,
          measurementType: meta.measurementType,
          targetSets: ex.targetSets,
          targetSetsDisplay: ex.targetSetsDisplay,
          targetRepsDisplay: ex.targetRepsDisplay,
          restLabel: ex.restLabel,
        };
      });
    }
  }

  const priorCompleted = snap.workoutSessions
    .filter((s) => s.templateCode === templateCode && s.status === 'completed')
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  const latestPrior = priorCompleted[0];
  const priorLogsByName = new Map<string, ExerciseLog>();
  if (latestPrior) {
    for (const l of snap.exerciseLogs.filter((x) => x.sessionId === latestPrior.id)) {
      priorLogsByName.set(l.exerciseName.toLowerCase(), l);
    }
  }

  const now = new Date().toISOString();
  const initialSessionDate = options?.sessionDate
    ? (() => {
        parseISODate(options.sessionDate);
        return options.sessionDate;
      })()
    : getTodayLocalDateISO();
  const sessionId = makeId('sess');
  const { userId: activeUserId } = resolveActiveIdentity();

  const session: WorkoutSession = {
    id: sessionId,
    userId: scheduled.userId || activeUserId,
    scheduledWorkoutId: scheduled.id,
    templateId,
    templateCode,
    category: scheduled.category ?? '',
    title: scheduled.title,
    sessionSubtitle: `Week ${scheduled.weekNumber} — ${getWeekdayNameFromISO(initialSessionDate)}${scheduled.isPreMatch ? ' (Pre-Match Protocol)' : ''}`,
    weekNumber: scheduled.weekNumber,
    dayOfWeek: getWeekdayNumberFromISO(initialSessionDate),
    sessionDate: initialSessionDate,
    status: 'in_progress',
    isPreMatch: scheduled.isPreMatch,
    prescribedSnapshot,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
    version: 1,
    syncStatus: 'synced',
  };

  const logs: ExerciseLog[] = [];
  const sets: SetRecord[] = [];

  for (const ex of prescribedSnapshot) {
    const logId = makeId('log');
    const prior = priorLogsByName.get(ex.name.toLowerCase());
    const setCount = ex.targetSets;

    logs.push({
      id: logId,
      sessionId,
      userId: session.userId,
      exerciseId: ex.exerciseId,
      orderIndex: ex.orderIndex,
      exerciseName: ex.name,
      category: ex.category ?? 'Custom',
      measurementType: ex.measurementType ?? 'weight_reps',
      targetSets: setCount,
      targetSetsDisplay: ex.targetSetsDisplay,
      targetRepsDisplay: ex.targetRepsDisplay,
      restLabel: ex.restLabel,
      warmupWeightKg: prior?.warmupWeightKg ?? null,
      workingWeightKg: ex.suggestedWorkingWeightKg ?? prior?.workingWeightKg ?? null,
      completed: false,
      notes: '',
      nextSessionTarget: '',
      updatedAt: now,
      version: 1,
    });

    for (let sNum = 1; sNum <= setCount; sNum++) {
      sets.push({
        id: makeId('set'),
        exerciseLogId: logId,
        sessionId,
        userId: session.userId,
        setNumber: sNum,
        reps: null,
        rawValue: '',
        weightKg: ex.suggestedWorkingWeightKg ?? prior?.workingWeightKg ?? null,
        durationSeconds: null,
        setType: 'prescribed',
        status: 'incomplete',
        measurementType: ex.measurementType ?? 'weight_reps',
        note: '',
        needsReview: false,
        reviewReason: '',
        isCompleted: false,
        updatedAt: now,
      });
    }
  }

  await cloudStore.mutate(
    {
      entityType: 'session',
      entityId: session.id,
      operation: 'UPSERT_SESSION',
      payload: {
        ...(session as unknown as Record<string, unknown>),
        initialLogs: logs,
        initialSets: sets,
      },
    },
    (cur) => ({
      workoutSessions: [session, ...cur.workoutSessions],
      exerciseLogs: [...cur.exerciseLogs, ...logs],
      setRecords: [...cur.setRecords, ...sets],
      scheduledWorkouts: cur.scheduledWorkouts.map((sw) =>
        sw.id === scheduled.id
          ? { ...sw, status: 'in_progress', sessionId: session.id, updatedAt: now }
          : sw
      ),
    })
  );

  return session;
}

export async function updateExerciseLog(
  logId: string,
  patch: Partial<
    Pick<
      ExerciseLog,
      | 'warmupWeightKg'
      | 'workingWeightKg'
      | 'completed'
      | 'notes'
      | 'nextSessionTarget'
      | 'nextSessionProgression'
      | 'exerciseName'
      | 'targetSets'
      | 'targetRepsDisplay'
      | 'restLabel'
    >
  >
): Promise<ExerciseLog> {
  const existing = cloudStore.getSnapshot().exerciseLogs.find((l) => l.id === logId);
  if (!existing) throw new Error(`ExerciseLog ${logId} not found`);

  const nextSummary =
    patch.nextSessionProgression !== undefined && patch.nextSessionTarget === undefined
      ? formatProgressionSummary(patch.nextSessionProgression)
      : patch.nextSessionTarget;

  const updated: ExerciseLog = {
    ...existing,
    ...patch,
    ...(nextSummary !== undefined ? { nextSessionTarget: nextSummary } : {}),
    targetSetsDisplay:
      patch.targetSets !== undefined ? String(patch.targetSets) : existing.targetSetsDisplay,
    updatedAt: new Date().toISOString(),
    version: (existing.version ?? 1) + 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'exerciseLog',
      entityId: updated.id,
      operation: 'UPSERT_EXERCISE_LOG',
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      exerciseLogs: cur.exerciseLogs.map((l) => (l.id === updated.id ? updated : l)),
    })
  );

  return updated;
}

export async function updateSetRecord(setId: string, rawInput: string): Promise<SetRecord> {
  return updateSetDetails(setId, { rawValue: rawInput });
}

export async function updateSetDetails(
  setId: string,
  patch: {
    rawValue?: string;
    rawReps?: string;
    weightKg?: number | null;
    durationSeconds?: number | null;
    status?: SetStatusType;
    note?: string;
  }
): Promise<SetRecord> {
  const existing = cloudStore.getSnapshot().setRecords.find((s) => s.id === setId);
  if (!existing) throw new Error(`SetRecord ${setId} not found`);

  const incomingRaw = patch.rawValue ?? patch.rawReps;
  const nextRaw = incomingRaw !== undefined ? incomingRaw.trim() : existing.rawValue;
  const reps = incomingRaw !== undefined ? parseNumericReps(nextRaw) : existing.reps;
  const { needsReview, reviewReason } =
    incomingRaw !== undefined
      ? detectSetReviewFlag(nextRaw)
      : { needsReview: existing.needsReview, reviewReason: existing.reviewReason };

  let nextStatus: SetStatusType = patch.status ?? existing.status ?? 'incomplete';
  if (patch.status === undefined && incomingRaw !== undefined) {
    nextStatus = nextRaw.length > 0 ? 'completed' : 'incomplete';
  }
  if (patch.status === undefined && patch.durationSeconds !== undefined && (patch.durationSeconds ?? 0) > 0) {
    nextStatus = 'completed';
  }

  const updated: SetRecord = {
    ...existing,
    rawValue: nextRaw,
    reps,
    weightKg: patch.weightKg !== undefined ? patch.weightKg : existing.weightKg ?? null,
    durationSeconds:
      patch.durationSeconds !== undefined ? patch.durationSeconds : existing.durationSeconds ?? null,
    status: nextStatus,
    note: patch.note !== undefined ? patch.note : existing.note ?? '',
    needsReview,
    reviewReason,
    isCompleted: nextStatus === 'completed',
    updatedAt: new Date().toISOString(),
  };

  await cloudStore.mutate(
    {
      entityType: 'setRecord',
      entityId: updated.id,
      operation: 'UPSERT_SET_RECORD',
      payload: {
        ...(updated as unknown as Record<string, unknown>),
        rawReps: updated.rawValue,
        repsNumeric: updated.reps,
        completed: updated.isCompleted,
        isAdditional: updated.setType === 'additional',
        notes: updated.note ?? '',
      },
    },
    (cur) => ({
      setRecords: cur.setRecords.map((s) => (s.id === updated.id ? updated : s)),
    })
  );

  return updated;
}

export async function addDynamicSet(exerciseLogId: string): Promise<SetRecord> {
  const snap = cloudStore.getSnapshot();
  const log = snap.exerciseLogs.find((l) => l.id === exerciseLogId);
  if (!log) throw new Error('Exercise log not found');

  const existingSets = snap.setRecords.filter((s) => s.exerciseLogId === exerciseLogId);
  const nextSetNum = existingSets.reduce((m, s) => Math.max(m, s.setNumber), 0) + 1;
  const now = new Date().toISOString();

  const newSet: SetRecord = {
    id: makeId('set'),
    exerciseLogId,
    sessionId: log.sessionId,
    userId: log.userId,
    setNumber: nextSetNum,
    reps: null,
    rawValue: '',
    weightKg: log.workingWeightKg ?? null,
    durationSeconds: null,
    setType: nextSetNum > log.targetSets ? 'additional' : 'prescribed',
    status: 'incomplete',
    measurementType: log.measurementType ?? 'weight_reps',
    note: '',
    needsReview: false,
    reviewReason: '',
    isCompleted: false,
    updatedAt: now,
  };

  await cloudStore.mutate(
    {
      entityType: 'setRecord',
      entityId: newSet.id,
      operation: 'UPSERT_SET_RECORD',
      payload: {
        ...(newSet as unknown as Record<string, unknown>),
        rawReps: '',
        repsNumeric: null,
        completed: false,
        isAdditional: newSet.setType === 'additional',
        notes: '',
      },
    },
    (cur) => ({
      setRecords: [...cur.setRecords, newSet],
    })
  );

  return newSet;
}

export async function removeDynamicSet(setId: string): Promise<void> {
  const existing = cloudStore.getSnapshot().setRecords.find((s) => s.id === setId);
  if (!existing) return;

  await cloudStore.mutate(
    {
      entityType: 'setRecord',
      entityId: setId,
      operation: 'DELETE_SET_RECORD',
      payload: { id: setId },
    },
    (cur) => ({
      setRecords: cur.setRecords.filter((s) => s.id !== setId),
    })
  );
}

export async function addExerciseToSession(
  sessionId: string,
  input: {
    exerciseId?: string;
    name: string;
    category: ExerciseCategory;
    measurementType: MeasurementType;
    targetSets: number;
    targetRepsDisplay: string;
    restLabel: string;
    description?: string;
  }
): Promise<{ log: ExerciseLog; sets: SetRecord[] }> {
  const snap = cloudStore.getSnapshot();
  const session = snap.workoutSessions.find((s) => s.id === sessionId);
  if (!session) throw new Error('Session not found');

  const existingLogs = snap.exerciseLogs.filter((l) => l.sessionId === sessionId);
  const nextOrder = existingLogs.reduce((m, l) => Math.max(m, l.orderIndex), 0) + 1;
  const now = new Date().toISOString();
  const logId = makeId('log');

  const log: ExerciseLog = {
    id: logId,
    sessionId,
    userId: session.userId,
    exerciseId: input.exerciseId ?? makeId('ex-custom'),
    orderIndex: nextOrder,
    exerciseName: input.name.trim(),
    category: input.category,
    measurementType: input.measurementType,
    description: input.description ?? '',
    targetSets: input.targetSets,
    targetSetsDisplay: String(input.targetSets),
    targetRepsDisplay: input.targetRepsDisplay,
    restLabel: input.restLabel,
    warmupWeightKg: null,
    workingWeightKg: null,
    completed: false,
    notes: '',
    nextSessionTarget: '',
    updatedAt: now,
    version: 1,
  };

  const sets: SetRecord[] = [];
  for (let i = 1; i <= input.targetSets; i++) {
    sets.push({
      id: makeId('set'),
      exerciseLogId: logId,
      sessionId,
      userId: session.userId,
      setNumber: i,
      reps: null,
      rawValue: '',
      weightKg: null,
      durationSeconds: null,
      setType: 'prescribed',
      status: 'incomplete',
      measurementType: input.measurementType,
      note: '',
      needsReview: false,
      reviewReason: '',
      isCompleted: false,
      updatedAt: now,
    });
  }

  await cloudStore.mutate(
    {
      entityType: 'exerciseLog',
      entityId: log.id,
      operation: 'UPSERT_EXERCISE_LOG',
      payload: {
        ...(log as unknown as Record<string, unknown>),
        initialSets: sets.map((s) => ({
          ...s,
          rawReps: '',
          repsNumeric: null,
          completed: false,
          isAdditional: false,
          notes: '',
        })),
      },
    },
    (cur) => ({
      exerciseLogs: [...cur.exerciseLogs, log],
      setRecords: [...cur.setRecords, ...sets],
    })
  );

  return { log, sets };
}

export async function removeExerciseFromSession(logId: string): Promise<void> {
  await cloudStore.mutate(
    {
      entityType: 'exerciseLog',
      entityId: logId,
      operation: 'DELETE_EXERCISE_LOG',
      payload: { id: logId },
    },
    (cur) => ({
      exerciseLogs: cur.exerciseLogs.filter((l) => l.id !== logId),
      setRecords: cur.setRecords.filter((s) => s.exerciseLogId !== logId),
    })
  );
}

export async function reorderSessionExercises(sessionId: string, orderedLogIds: string[]): Promise<void> {
  const snap = cloudStore.getSnapshot();
  const now = new Date().toISOString();
  for (let i = 0; i < orderedLogIds.length; i++) {
    const log = snap.exerciseLogs.find((l) => l.id === orderedLogIds[i] && l.sessionId === sessionId);
    if (log && log.orderIndex !== i + 1) {
      const updated = { ...log, orderIndex: i + 1, updatedAt: now };
      await cloudStore.mutate(
        {
          entityType: 'exerciseLog',
          entityId: updated.id,
          operation: 'UPSERT_EXERCISE_LOG',
          payload: updated as unknown as Record<string, unknown>,
        },
        (cur) => ({
          exerciseLogs: cur.exerciseLogs.map((l) => (l.id === updated.id ? updated : l)),
        })
      );
    }
  }
}

export async function duplicateSessionExercise(logId: string): Promise<{ log: ExerciseLog; sets: SetRecord[] }> {
  const log = cloudStore.getSnapshot().exerciseLogs.find((l) => l.id === logId);
  if (!log) throw new Error('Exercise log not found');
  return addExerciseToSession(log.sessionId, {
    exerciseId: log.exerciseId,
    name: `${log.exerciseName} (Extra)`,
    category: log.category ?? 'Custom',
    measurementType: log.measurementType ?? 'weight_reps',
    targetSets: log.targetSets,
    targetRepsDisplay: log.targetRepsDisplay,
    restLabel: log.restLabel,
  });
}

export interface PreviousExerciseComparison {
  sessionId: string;
  sessionDate: string;
  sessionTitle: string;
  sessionStatus: WorkoutStatus;
  workingWeightKg: number | null;
  warmupWeightKg: number | null;
  completedSets: number;
  completedSetsCount: number;
  prescribedSets: number;
  prescribedSetsCount: number;
  skippedSets: number;
  skippedSetsCount: number;
  incompleteSets: number;
  setReps: string[];
  setRepsSummary: string[];
  setStatuses: Array<'completed' | 'skipped' | 'incomplete'>;
  setDetails: Array<{
    setNumber: number;
    label: string;
    rawValue: string;
    weightKg?: number | null;
    status: 'completed' | 'skipped' | 'incomplete';
  }>;
  notes: string;
  nextSessionTarget: string;
  nextSessionProgression?: NextSessionProgression | null;
}

function matchesExerciseIdentity(
  candidate: ExerciseLog,
  exerciseName: string,
  exerciseId?: string
): boolean {
  const targetId = exerciseId?.trim() ?? '';
  const candidateId = candidate.exerciseId?.trim() ?? '';
  if (targetId && candidateId) {
    return candidateId === targetId;
  }
  return candidate.exerciseName.trim().toLowerCase() === exerciseName.trim().toLowerCase();
}

export async function getPreviousExerciseComparison(
  exerciseName: string,
  sessionIdOrDate: string,
  maybeSessionId?: string,
  exerciseId?: string
): Promise<PreviousExerciseComparison | null> {
  const currentSessionId = maybeSessionId ?? sessionIdOrDate;
  const snap = cloudStore.getSnapshot();
  const currentSession = snap.workoutSessions.find((s) => s.id === currentSessionId);
  const currentSessionDate = maybeSessionId ? sessionIdOrDate : (currentSession?.sessionDate ?? null);

  const matchingLogs = snap.exerciseLogs.filter(
    (l) =>
      l.sessionId !== currentSessionId &&
      matchesExerciseIdentity(l, exerciseName, exerciseId)
  );
  if (matchingLogs.length === 0) return null;

  const sessionMap = new Map(snap.workoutSessions.map((s) => [s.id, s]));
  const setsByLog = new Map<string, SetRecord[]>();
  for (const s of snap.setRecords) {
    const arr = setsByLog.get(s.exerciseLogId) ?? [];
    arr.push(s);
    setsByLog.set(s.exerciseLogId, arr);
  }

  const eligible = matchingLogs
    .map((log) => {
      const sess = sessionMap.get(log.sessionId);
      if (!sess) return null;
      if (currentSessionDate && sess.sessionDate > currentSessionDate) return null;

      const sets = (setsByLog.get(log.id) ?? []).sort((a, b) => a.setNumber - b.setNumber);
      const completedSetsList = sets.filter(
        (s) =>
          s.status === 'completed' ||
          (s.isCompleted && s.status !== 'skipped') ||
          (sess.status === 'completed' && s.status !== 'skipped' && s.status !== 'incomplete')
      );
      const skippedSetsList = sets.filter((s) => s.status === 'skipped');
      const incompleteSetsList = sets.filter(
        (s) => s.status !== 'skipped' && !completedSetsList.includes(s)
      );
      const hasRecordedData =
        completedSetsList.length > 0 ||
        sets.some((s) => (s.rawValue && s.rawValue.trim() !== '') || (s.durationSeconds ?? 0) > 0) ||
        log.notes.trim().length > 0 ||
        log.nextSessionTarget.trim().length > 0;

      if (sess.status !== 'completed' && !hasRecordedData) return null;

      return { log, sess, sets, completedSetsList, skippedSetsList, incompleteSetsList };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      const dateCmp = b.sess.sessionDate.localeCompare(a.sess.sessionDate);
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (b.sess.completedAt ?? b.sess.updatedAt).localeCompare(
        a.sess.completedAt ?? a.sess.updatedAt
      );
      if (timeCmp !== 0) return timeCmp;
      return b.sess.id.localeCompare(a.sess.id);
    });

  if (eligible.length === 0) return null;

  const latest = eligible[0];
  const setReps = latest.sets.map((s) =>
    s.status === 'skipped'
      ? 'Skip'
      : s.rawValue || (s.durationSeconds ? `${s.durationSeconds}s` : '—')
  );
  const setStatuses = latest.sets.map((s): 'completed' | 'skipped' | 'incomplete' =>
    s.status === 'skipped'
      ? 'skipped'
      : latest.completedSetsList.includes(s)
        ? 'completed'
        : 'incomplete'
  );

  return {
    sessionId: latest.sess.id,
    sessionDate: latest.sess.sessionDate,
    sessionTitle: latest.sess.title,
    sessionStatus: latest.sess.status,
    workingWeightKg: latest.log.workingWeightKg,
    warmupWeightKg: latest.log.warmupWeightKg,
    completedSets: latest.completedSetsList.length,
    completedSetsCount: latest.completedSetsList.length,
    prescribedSets: latest.log.targetSets,
    prescribedSetsCount: latest.log.targetSets,
    skippedSets: latest.skippedSetsList.length,
    skippedSetsCount: latest.skippedSetsList.length,
    incompleteSets: latest.incompleteSetsList.length,
    setReps,
    setRepsSummary: setReps,
    setStatuses,
    setDetails: latest.sets.map((s, idx) => ({
      setNumber: s.setNumber,
      label: setReps[idx],
      rawValue: s.rawValue ?? '',
      weightKg: s.weightKg ?? null,
      status: setStatuses[idx],
    })),
    notes: latest.log.notes,
    nextSessionTarget: latest.log.nextSessionTarget,
    nextSessionProgression: latest.log.nextSessionProgression ?? null,
  };
}

/**
 * Returns the most recent COMPLETED session's comparison record for an exercise,
 * strictly skipping in-progress and skipped sessions so an incomplete workout
 * never hides a valid progression target from the previous completed session.
 */
export async function getPreviousCompletedExerciseTarget(
  exerciseName: string,
  sessionDate: string,
  currentSessionId: string,
  exerciseId?: string
): Promise<PreviousExerciseComparison | null> {
  const snap = cloudStore.getSnapshot();
  const sessionMap = new Map(snap.workoutSessions.map((s) => [s.id, s]));

  const completedMatches = snap.exerciseLogs
    .filter(
      (l) =>
        l.sessionId !== currentSessionId &&
        matchesExerciseIdentity(l, exerciseName, exerciseId)
    )
    .map((log) => {
      const sess = sessionMap.get(log.sessionId);
      if (!sess || sess.status !== 'completed') return null;
      if (sessionDate && sess.sessionDate > sessionDate) return null;
      return { log, sess };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      const dateCmp = b.sess.sessionDate.localeCompare(a.sess.sessionDate);
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (b.sess.completedAt ?? b.sess.updatedAt).localeCompare(
        a.sess.completedAt ?? a.sess.updatedAt
      );
      if (timeCmp !== 0) return timeCmp;
      return b.sess.id.localeCompare(a.sess.id);
    });

  if (completedMatches.length === 0) return null;
  const latest = completedMatches[0];
  return {
    sessionId: latest.sess.id,
    sessionDate: latest.sess.sessionDate,
    sessionTitle: latest.sess.title,
    sessionStatus: latest.sess.status,
    workingWeightKg: latest.log.workingWeightKg,
    warmupWeightKg: latest.log.warmupWeightKg,
    completedSets: 0,
    completedSetsCount: 0,
    prescribedSets: latest.log.targetSets,
    prescribedSetsCount: latest.log.targetSets,
    skippedSets: 0,
    skippedSetsCount: 0,
    incompleteSets: 0,
    setReps: [],
    setRepsSummary: [],
    setStatuses: [],
    setDetails: [],
    notes: latest.log.notes,
    nextSessionTarget: latest.log.nextSessionTarget,
    nextSessionProgression: latest.log.nextSessionProgression ?? null,
  };
}

function formatWeightKg(kg: number): string {
  return `${Number(Math.round(kg * 100) / 100)} kg`;
}

/**
 * Generates a readable text summary for a structured progression target
 * so legacy displays, exports, and audit previews remain clear.
 */
export function formatProgressionSummary(
  progression: NextSessionProgression | null | undefined
): string {
  if (!progression) return '';
  const note = progression.note?.trim() ?? '';
  let base = '';
  switch (progression.action) {
    case 'keep_same_weight':
      base = 'Same weight';
      break;
    case 'increase_weight':
      base =
        typeof progression.value === 'number' && Number.isFinite(progression.value) && progression.value > 0
          ? `Increase by ${formatWeightKg(progression.value)}`
          : 'Increase weight';
      break;
    case 'decrease_weight':
      base =
        typeof progression.value === 'number' && Number.isFinite(progression.value) && progression.value > 0
          ? `Decrease by ${formatWeightKg(progression.value)}`
          : 'Decrease weight';
      break;
    case 'set_specific_weight':
      base =
        typeof progression.value === 'number' && Number.isFinite(progression.value) && progression.value >= 0
          ? `Set to ${formatWeightKg(progression.value)}`
          : 'Set specific weight';
      break;
    case 'increase_reps': {
      const reps =
        typeof progression.repsDelta === 'number' && Number.isInteger(progression.repsDelta) && progression.repsDelta >= 1
          ? progression.repsDelta
          : 1;
      base = `Add ${reps} rep${reps === 1 ? '' : 's'} per set`;
      break;
    }
  }
  return note ? `${base} — ${note}` : base;
}

/**
 * Calculates the resolved next-session target display string strictly from
 * structured progression data and the session's actual working weight.
 */
export function calculateNextWeightTarget(
  workingWeightKg: number | null | undefined,
  progression: NextSessionProgression | null | undefined
): string | null {
  if (!progression) return null;
  const note = progression.note?.trim() ?? '';
  const withNote = (text: string) => (note ? `${text} (${note})` : text);
  const hasWeight = typeof workingWeightKg === 'number' && Number.isFinite(workingWeightKg);

  switch (progression.action) {
    case 'keep_same_weight':
      return withNote(hasWeight ? formatWeightKg(workingWeightKg!) : 'Keep same weight');

    case 'increase_weight': {
      const delta = progression.value;
      if (typeof delta !== 'number' || !Number.isFinite(delta) || delta <= 0) {
        return null;
      }
      if (!hasWeight) return withNote(`Increase by ${formatWeightKg(delta)}`);
      return withNote(formatWeightKg(workingWeightKg! + delta));
    }

    case 'decrease_weight': {
      const delta = progression.value;
      if (typeof delta !== 'number' || !Number.isFinite(delta) || delta <= 0) {
        return null;
      }
      if (!hasWeight) return withNote(`Decrease by ${formatWeightKg(delta)}`);
      return withNote(formatWeightKg(Math.max(0, workingWeightKg! - delta)));
    }

    case 'set_specific_weight': {
      const target = progression.value;
      if (typeof target !== 'number' || !Number.isFinite(target) || target < 0) {
        return null;
      }
      return withNote(formatWeightKg(target));
    }

    case 'increase_reps': {
      const reps =
        typeof progression.repsDelta === 'number' && Number.isInteger(progression.repsDelta) && progression.repsDelta >= 1
          ? progression.repsDelta
          : 1;
      const repText = `+${reps} rep${reps === 1 ? '' : 's'}/set`;
      if (hasWeight) {
        return withNote(`${formatWeightKg(workingWeightKg!)} (${repText})`);
      }
      return withNote(repText);
    }
  }
}

/**
 * Resolves the "Next Session Target" recorded on the previous completed session
 * for an exercise into a concise display value for "Today's Weight Target".
 * Prefers structured nextSessionProgression when present and falls back cleanly
 * to legacy free-text nextSessionTarget records.
 */
export function resolveTodayWeightTarget(
  prev:
    | (Pick<PreviousExerciseComparison, 'nextSessionTarget' | 'workingWeightKg'> & {
        nextSessionProgression?: NextSessionProgression | null;
        sessionStatus?: WorkoutStatus;
      })
    | null
    | undefined
): string | null {
  if (!prev) return null;
  if (prev.sessionStatus && prev.sessionStatus !== 'completed') return null;

  // Structured progression path (authoritative for new logs)
  if (prev.nextSessionProgression) {
    return calculateNextWeightTarget(prev.workingWeightKg, prev.nextSessionProgression);
  }

  // Legacy free-text compatibility path
  const raw = prev.nextSessionTarget?.trim() ?? '';
  if (!raw) return null;

  const formatKg = (kg: number) => formatWeightKg(kg);

  // 1. "Same weight" / "Keep same weight" / "Hold same weight"
  const sameWeightMatch = /^(?:keep\s+(?:the\s+)?|hold\s+(?:the\s+)?)?same\s+weight\b(.*)$/i.exec(raw);
  if (sameWeightMatch) {
    const trailing = sameWeightMatch[1]?.trim().replace(/^[,—–-]\s*/, '') ?? '';
    if (prev.workingWeightKg !== null && prev.workingWeightKg !== undefined) {
      return trailing
        ? `${formatKg(prev.workingWeightKg)} (${trailing})`
        : formatKg(prev.workingWeightKg);
    }
    return raw;
  }

  // 2. Relative increase/decrease by X kg (e.g. "Increase by 2.5 kg", "+2 kg")
  const deltaMatch = /^(increase|decrease|reduce|drop|raise|add|\+|−|-)\s*(?:by\s+)?(\d+(?:\.\d+)?)\s*kg\b(.*)$/i.exec(
    raw
  );
  if (
    deltaMatch &&
    /\bby\b|^[+−-]/i.test(raw) &&
    prev.workingWeightKg !== null &&
    prev.workingWeightKg !== undefined
  ) {
    const op = deltaMatch[1].toLowerCase();
    const delta = Number(deltaMatch[2]);
    if (!Number.isNaN(delta)) {
      const isDecrease = op === 'decrease' || op === 'reduce' || op === 'drop' || op === '-' || op === '−';
      const targetKg = Math.max(
        0,
        Math.round((prev.workingWeightKg + (isDecrease ? -delta : delta)) * 100) / 100
      );
      return `${formatKg(targetKg)} (${raw})`;
    }
  }

  // 3. Explicit target weight (e.g. "Increase to 6 kg", "Decrease to 4 kg", "6 kg")
  const explicitMatch =
    /^(?:(?:increase|decrease|drop|reduce|lower|raise|bump|move(?:\s+up|\s+down)?|go(?:\s+up|\s+down)?|target|try|use|set)\s*(?:to|at|:)?\s*)?(\d+(?:\.\d+)?)\s*kg\b(.*)$/i.exec(
      raw
    );
  if (explicitMatch) {
    const kg = Number(explicitMatch[1]);
    if (!Number.isNaN(kg)) {
      const trailing = explicitMatch[2]?.trim().replace(/^[,—–-]\s*/, '') ?? '';
      return trailing ? `${formatKg(kg)} (${raw})` : formatKg(kg);
    }
  }

  // 4. Other explicit progression instructions — preserve verbatim
  return raw;
}

export async function completeSession(sessionId: string): Promise<WorkoutSession> {
  const existing = cloudStore.getSnapshot().workoutSessions.find((s) => s.id === sessionId);
  if (!existing) throw new Error(`Session ${sessionId} not found`);

  assertValidSessionTransition(existing.status as SessionLifecycleState, 'completed');
  const now = new Date().toISOString();
  const updated: WorkoutSession = {
    ...existing,
    status: 'completed',
    completedAt: now,
    updatedAt: now,
    version: existing.version + 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'session',
      entityId: updated.id,
      operation: 'UPSERT_SESSION',
      expectedVersion: existing.version,
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      workoutSessions: cur.workoutSessions.map((s) => (s.id === updated.id ? updated : s)),
      scheduledWorkouts: existing.scheduledWorkoutId
        ? cur.scheduledWorkouts.map((sw) =>
          sw.id === existing.scheduledWorkoutId
            ? { ...sw, status: 'completed', updatedAt: now }
            : sw
        )
        : cur.scheduledWorkouts,
    })
  );

  return updated;
}

export async function reopenSession(
  sessionId: string,
  targetStatus: 'in_progress' | 'pending' = 'in_progress'
): Promise<WorkoutSession> {
  const existing = cloudStore.getSnapshot().workoutSessions.find((s) => s.id === sessionId);
  if (!existing) throw new Error(`Session ${sessionId} not found`);

  assertValidSessionTransition(existing.status as SessionLifecycleState, targetStatus);
  const now = new Date().toISOString();
  const updated: WorkoutSession = {
    ...existing,
    status: 'in_progress',
    completedAt: null,
    updatedAt: now,
    version: existing.version + 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'session',
      entityId: updated.id,
      operation: 'UPSERT_SESSION',
      expectedVersion: existing.version,
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      workoutSessions: cur.workoutSessions.map((s) => (s.id === updated.id ? updated : s)),
      scheduledWorkouts: existing.scheduledWorkoutId
        ? cur.scheduledWorkouts.map((sw) =>
          sw.id === existing.scheduledWorkoutId
            ? { ...sw, status: targetStatus, updatedAt: now }
            : sw
        )
        : cur.scheduledWorkouts,
    })
  );

  return updated;
}

export async function updateScheduledWorkoutStatus(
  scheduledWorkoutId: string,
  status: WorkoutStatus
): Promise<ScheduledWorkout> {
  const existing = cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === scheduledWorkoutId);
  if (!existing) throw new Error(`ScheduledWorkout ${scheduledWorkoutId} not found`);

  assertValidSessionTransition(existing.status as SessionLifecycleState, status as SessionLifecycleState);
  const now = new Date().toISOString();
  const updated: ScheduledWorkout = { ...existing, status, updatedAt: now };

  await cloudStore.mutate(
    {
      entityType: 'scheduledWorkout',
      entityId: updated.id,
      operation: 'UPDATE_SCHEDULED_STATUS',
      payload: { status, sessionId: updated.sessionId },
    },
    (cur) => ({
      scheduledWorkouts: cur.scheduledWorkouts.map((sw) => (sw.id === updated.id ? updated : sw)),
    })
  );

  return updated;
}

export async function updateSessionNote(sessionId: string, generalNote: string): Promise<SessionNote> {
  const snap = cloudStore.getSnapshot();
  const existing = snap.sessionNotes.find((n) => n.sessionId === sessionId);
  const { userId } = resolveActiveIdentity();
  const now = new Date().toISOString();
  const note: SessionNote = existing
    ? { ...existing, generalNote, updatedAt: now }
    : {
      id: makeId('note'),
      sessionId,
      userId,
      generalNote,
      preMatchAdjusted: false,
      updatedAt: now,
    };

  await cloudStore.mutate(
    {
      entityType: 'sessionNote',
      entityId: note.id,
      operation: 'UPSERT_SESSION_NOTE',
      payload: note as unknown as Record<string, unknown>,
    },
    (cur) => ({
      sessionNotes: existing
        ? cur.sessionNotes.map((n) => (n.id === note.id ? note : n))
        : [...cur.sessionNotes, note],
    })
  );

  return note;
}

export async function generateWeekSchedule(
  weekNumber: number,
  startDateISO: string
): Promise<ScheduledWorkout[]> {
  const snap = cloudStore.getSnapshot();
  const existing = snap.scheduledWorkouts.filter((s) => s.weekNumber === weekNumber);
  if (existing.length > 0) return existing;

  const endDateISO = addDaysISO(startDateISO, 6);
  const now = new Date().toISOString();
  const weekId = `week-${weekNumber}`;
  const { userId, planId } = resolveActiveIdentity();
  const activePlan = snap.workoutPlans.find((p) => p.id === planId);
  const schedule = activePlan?.weeklySchedule?.length ? activePlan.weeklySchedule : STANDARD_WEEKLY_SCHEDULE;

  const tplMap: Record<string, string | null> = {
    W1: 'tpl-w1',
    W2: 'tpl-w2',
    W3: 'tpl-w3',
    RECOVERY: null,
  };

  const week = {
    id: weekId,
    userId,
    planId,
    weekNumber,
    name: `Week ${weekNumber}`,
    description: 'Generated from 6-Day Athletic Split.',
    startDate: startDateISO,
    endDate: endDateISO,
    status: 'active' as const,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  const created: ScheduledWorkout[] = schedule.map((item, idx) => {
    const dateStr = addDaysISO(startDateISO, idx);
    return {
      id: `sched-wk${weekNumber}-d${item.dayOfWeek}`,
      userId,
      planId,
      weekId,
      templateId: tplMap[item.templateCode] ?? null,
      templateCode: item.templateCode,
      weekNumber,
      dayOfWeek: getWeekdayNumberFromISO(dateStr),
      dayName: getWeekdayNameFromISO(dateStr),
      scheduledDate: dateStr,
      title: item.sessionTitle,
      focusLabel: item.primaryFocus,
      isRecoveryDay: item.isRecovery,
      isPreMatch: item.isPreMatch,
      status: item.isRecovery ? 'recovery' : 'pending',
      sessionId: null,
      updatedAt: now,
      version: 1,
    };
  });

  await cloudStore.mutate(
    {
      entityType: 'workoutWeek',
      entityId: week.id,
      operation: 'UPSERT_WEEK',
      payload: {
        ...(week as unknown as Record<string, unknown>),
        scheduledWorkouts: created,
      },
    },
    (cur) => ({
      workoutWeeks: [...cur.workoutWeeks, week],
      scheduledWorkouts: [...cur.scheduledWorkouts, ...created],
    })
  );

  return created;
}

export async function updateSessionDate(
  sessionId: string,
  newDateISO: string
): Promise<WorkoutSession> {
  parseISODate(newDateISO);
  const snap = cloudStore.getSnapshot();
  const existing = snap.workoutSessions.find((s) => s.id === sessionId);
  if (!existing) {
    throw new Error(`WorkoutSession ${sessionId} not found`);
  }
  if (existing.sessionDate === newDateISO) {
    return existing;
  }

  const now = new Date().toISOString();
  const updated: WorkoutSession = {
    ...existing,
    sessionDate: newDateISO,
    dayOfWeek: getWeekdayNumberFromISO(newDateISO),
    sessionSubtitle: formatSessionCalendarSubtitle(
      existing.weekNumber,
      newDateISO,
      existing.isPreMatch,
      existing.sessionSubtitle
    ),
    updatedAt: now,
    version: (existing.version ?? 1) + 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'session',
      entityId: updated.id,
      operation: 'UPSERT_SESSION',
      expectedVersion: existing.version,
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      workoutSessions: cur.workoutSessions.map((s) => (s.id === updated.id ? updated : s)),
    })
  );

  return updated;
}

export function evaluateDoubleProgression(log: ExerciseLog, sets: SetRecord[]): {
  readyToIncrease: boolean;
  suggestion: string;
} {
  if (log.measurementType === 'reps_only' || log.measurementType === 'timed_hold') {
    return { readyToIncrease: false, suggestion: '' };
  }
  const workingSets = sets.filter((s) => s.setType !== 'additional' && s.status !== 'skipped').slice(0, log.targetSets);
  if (workingSets.length < log.targetSets) {
    return { readyToIncrease: false, suggestion: '' };
  }
  const rangeMatch = log.targetRepsDisplay.match(/(\d+)\s*[–-]\s*(\d+)/);
  const maxRep = rangeMatch ? parseInt(rangeMatch[2], 10) : null;
  if (!maxRep) {
    return { readyToIncrease: false, suggestion: '' };
  }
  const allHitMax = workingSets.every((s) => s.reps !== null && s.reps >= maxRep);
  if (allHitMax) {
    return {
      readyToIncrease: true,
      suggestion: `All ${log.targetSets} working sets reached ${maxRep}+ reps — eligible for +1–2 kg next session.`,
    };
  }
  return { readyToIncrease: false, suggestion: '' };
}

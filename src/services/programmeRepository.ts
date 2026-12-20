import { getExerciseMeta } from '../data/workbookSeed';
import type {
  ExerciseCategory,
  LibraryExercise,
  MeasurementType,
  PrescribedExerciseSnapshot,
  ProgrammeTemplate,
  ProgrammeTemplateDay,
  ScheduledWorkout,
  WorkoutWeek,
} from '../types/workout';
import { cloudStore } from './cloudStore';
import { makeId, resolveActiveIdentity } from './workoutRepository';
import {
  addDaysISO,
  getWeekdayNameFromISO,
  getWeekdayNumberFromISO,
  sortScheduledChronologically,
} from '../utils/calendarDate';

export type WeekCopyMode =
  | 'structure_only'
  | 'structure_and_targets'
  | 'structure_and_weights'
  | 'selected_sessions';

export interface WeekCopyOptions {
  sourceWeekNumber: number;
  mode: WeekCopyMode;
  destinationName: string;
  destinationDescription: string;
  startDate: string;
  selectedScheduledIds?: string[];
}

export interface WeekCopyPreview {
  sourceWeekNumber: number;
  destinationWeekNumber: number;
  destinationName: string;
  sessionsIncluded: Array<{
    id: string;
    dayName: string;
    scheduledDate: string;
    title: string;
    isRecoveryDay: boolean;
    exerciseCount: number;
  }>;
  totalExercises: number;
  targetsCopied: boolean;
  includesTargets: boolean;
  previousWeightsUsed: boolean;
  includesWeightSuggestions: boolean;
  historicalPerformanceExcluded: boolean;
}

function getNextWeekNumber(): number {
  const snap = cloudStore.getSnapshot();
  const maxW = snap.workoutWeeks.reduce((m, w) => Math.max(m, w.weekNumber), 0);
  const maxS = snap.scheduledWorkouts.reduce((m, s) => Math.max(m, s.weekNumber), 0);
  return Math.max(maxW, maxS, 0) + 1;
}

export async function createBlankWeek(input: {
  name: string;
  phaseName?: string;
  description: string;
  startDate: string;
}): Promise<WorkoutWeek> {
  const { userId, planId } = resolveActiveIdentity();
  const weekNumber = getNextWeekNumber();
  const now = new Date().toISOString();
  const week: WorkoutWeek = {
    id: makeId('week'),
    userId,
    planId,
    weekNumber,
    name: input.name.trim() || `Week ${weekNumber}`,
    phaseName: input.phaseName?.trim() || 'Custom Block',
    description: input.description.trim(),
    startDate: input.startDate,
    endDate: addDaysISO(input.startDate, 6),
    status: 'active',
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'workoutWeek',
      entityId: week.id,
      operation: 'UPSERT_WEEK',
      payload: week as unknown as Record<string, unknown>,
    },
    (cur) => ({ workoutWeeks: [...cur.workoutWeeks, week] })
  );

  return week;
}

export async function createWeekFromTemplate(
  templateId: string,
  input: { name: string; phaseName?: string; description: string; startDate: string }
): Promise<{ week: WorkoutWeek; scheduled: ScheduledWorkout[] }> {
  const snap = cloudStore.getSnapshot();
  const tpl = snap.programmeTemplates.find((t) => t.id === templateId);
  if (!tpl) throw new Error(`Programme template ${templateId} not found`);

  const { userId, planId } = resolveActiveIdentity();
  const weekNumber = getNextWeekNumber();
  const now = new Date().toISOString();
  const week: WorkoutWeek = {
    id: makeId('week'),
    userId,
    planId,
    weekNumber,
    name: input.name.trim() || `Week ${weekNumber}`,
    phaseName: input.phaseName?.trim() || tpl.name,
    description: input.description.trim() || tpl.description,
    startDate: input.startDate,
    endDate: addDaysISO(input.startDate, 6),
    status: 'active',
    sourceTemplateId: tpl.id,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  const tplIdMap: Record<string, string | null> = {
    W1: 'tpl-w1',
    W2: 'tpl-w2',
    W3: 'tpl-w3',
    CUSTOM: null,
    RECOVERY: null,
  };

  const sortedDays = [...tpl.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const scheduled: ScheduledWorkout[] = sortedDays.map((d, idx) => {
    const offset = sortedDays.length === 7 ? idx : Math.max(0, d.dayOfWeek - 1);
    const scheduledDate = addDaysISO(input.startDate, offset);
    return {
      id: makeId('sched'),
      userId,
      planId,
      weekId: week.id,
      templateId: tplIdMap[d.templateCode] ?? null,
      templateCode: d.templateCode,
      category: d.category,
      weekNumber,
      dayOfWeek: getWeekdayNumberFromISO(scheduledDate),
      dayName: getWeekdayNameFromISO(scheduledDate),
      scheduledDate,
      title: d.title,
      focusLabel: d.focusLabel,
      isRecoveryDay: d.isRecoveryDay,
      isPreMatch: d.isPreMatch,
      status: d.isRecoveryDay ? 'recovery' : 'pending',
      sessionId: null,
      customExercises: d.exercises,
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
        scheduledWorkouts: scheduled,
      },
    },
    (cur) => ({
      workoutWeeks: [...cur.workoutWeeks, week],
      scheduledWorkouts: [...cur.scheduledWorkouts, ...scheduled],
    })
  );

  return { week, scheduled };
}

export async function updateWeek(
  weekId: string,
  patch: Partial<
    Pick<WorkoutWeek, 'name' | 'phaseName' | 'description' | 'startDate' | 'endDate' | 'status'>
  >
): Promise<WorkoutWeek> {
  const existing = cloudStore.getSnapshot().workoutWeeks.find((w) => w.id === weekId);
  if (!existing) throw new Error(`Week ${weekId} not found`);

  const updated: WorkoutWeek = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
    version: existing.version + 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'workoutWeek',
      entityId: updated.id,
      operation: 'UPSERT_WEEK',
      expectedVersion: existing.version,
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      workoutWeeks: cur.workoutWeeks.map((w) => (w.id === updated.id ? updated : w)),
    })
  );

  return updated;
}

export async function deleteWeekSafely(
  weekId: string
): Promise<{ deleted: boolean; reason?: string }> {
  const snap = cloudStore.getSnapshot();
  const week = snap.workoutWeeks.find((w) => w.id === weekId);
  if (!week) return { deleted: false, reason: 'Week not found' };

  const scheds = snap.scheduledWorkouts.filter((s) => s.weekNumber === week.weekNumber);
  const linkedSessions = scheds.filter((s) => s.sessionId !== null);
  if (linkedSessions.length > 0) {
    return {
      deleted: false,
      reason: `Week ${week.weekNumber} has ${linkedSessions.length} recorded/completed workout session(s). Archive it instead to preserve training history.`,
    };
  }

  await cloudStore.mutate(
    {
      entityType: 'workoutWeek',
      entityId: week.id,
      operation: 'DELETE_WEEK',
      payload: { id: week.id },
    },
    (cur) => ({
      workoutWeeks: cur.workoutWeeks.filter((w) => w.id !== week.id),
      scheduledWorkouts: cur.scheduledWorkouts.filter((s) => s.weekNumber !== week.weekNumber),
    })
  );

  return { deleted: true };
}

export function resolveExercisesForSchedule(sched: ScheduledWorkout): PrescribedExerciseSnapshot[] {
  if (sched.customExercises && sched.customExercises.length > 0) {
    return sched.customExercises;
  }
  if (sched.templateId) {
    const tpl = cloudStore.getSnapshot().workoutTemplates.find((t) => t.id === sched.templateId);
    if (tpl) {
      return tpl.exercises.map((ex) => {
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
          targetMinReps: ex.targetMinReps,
          targetMaxReps: ex.targetMaxReps,
          isPerSide: ex.isPerSide,
          isBodyweight: ex.isBodyweight,
          restLabel: ex.restLabel,
          isPreMatchReducible: ex.isPreMatchReducible,
        };
      });
    }
  }
  return [];
}

export async function buildWeekCopyPreview(
  optionsOrSourceWeek: WeekCopyOptions | number,
  maybeOptions?: Omit<WeekCopyOptions, 'sourceWeekNumber'>
): Promise<WeekCopyPreview> {
  const options: WeekCopyOptions =
    typeof optionsOrSourceWeek === 'number'
      ? { sourceWeekNumber: optionsOrSourceWeek, ...(maybeOptions as Omit<WeekCopyOptions, 'sourceWeekNumber'>) }
      : optionsOrSourceWeek;
  const snap = cloudStore.getSnapshot();
  const destWeekNum = getNextWeekNumber();
  const sourceScheds = sortScheduledChronologically(
    snap.scheduledWorkouts.filter((s) => s.weekNumber === options.sourceWeekNumber)
  );

  const selected =
    options.mode === 'selected_sessions' && options.selectedScheduledIds
      ? sourceScheds.filter((s) => options.selectedScheduledIds!.includes(s.id))
      : sourceScheds;

  const sessionsIncluded: WeekCopyPreview['sessionsIncluded'] = [];
  let totalExercises = 0;

  for (const s of selected) {
    const exs = s.isRecoveryDay ? [] : resolveExercisesForSchedule(s);
    totalExercises += exs.length;
    sessionsIncluded.push({
      id: s.id,
      dayName: s.dayName,
      scheduledDate: s.scheduledDate,
      title: s.title,
      isRecoveryDay: s.isRecoveryDay,
      exerciseCount: exs.length,
    });
  }

  return {
    sourceWeekNumber: options.sourceWeekNumber,
    destinationWeekNumber: destWeekNum,
    destinationName: options.destinationName?.trim() || `Week ${destWeekNum}`,
    sessionsIncluded,
    totalExercises,
    targetsCopied: options.mode !== 'structure_only',
    includesTargets: options.mode !== 'structure_only',
    previousWeightsUsed: options.mode === 'structure_and_weights',
    includesWeightSuggestions: options.mode === 'structure_and_weights',
    historicalPerformanceExcluded: true,
  };
}

export async function duplicateWeek(
  optionsOrSourceWeek: WeekCopyOptions | number,
  maybeOptions?: Omit<WeekCopyOptions, 'sourceWeekNumber'>
): Promise<{ week: WorkoutWeek; scheduled: ScheduledWorkout[] }> {
  const options: WeekCopyOptions =
    typeof optionsOrSourceWeek === 'number'
      ? { sourceWeekNumber: optionsOrSourceWeek, ...(maybeOptions as Omit<WeekCopyOptions, 'sourceWeekNumber'>) }
      : optionsOrSourceWeek;
  const snap = cloudStore.getSnapshot();
  const destWeekNum = getNextWeekNumber();
  const now = new Date().toISOString();
  const sourceWeek = snap.workoutWeeks.find((w) => w.weekNumber === options.sourceWeekNumber);
  const sourceScheds = sortScheduledChronologically(
    snap.scheduledWorkouts.filter((s) => s.weekNumber === options.sourceWeekNumber)
  );

  const selected =
    options.mode === 'selected_sessions' && options.selectedScheduledIds
      ? sourceScheds.filter((s) => options.selectedScheduledIds!.includes(s.id))
      : sourceScheds;

  const { userId, planId } = resolveActiveIdentity();
  const newWeek: WorkoutWeek = {
    id: makeId('week'),
    userId,
    planId,
    weekNumber: destWeekNum,
    name: options.destinationName.trim() || `Week ${destWeekNum}`,
    phaseName: sourceWeek?.phaseName || 'Training Block',
    description:
      options.destinationDescription.trim() ||
      `Copied from Week ${options.sourceWeekNumber} (${options.mode.replace(/_/g, ' ')})`,
    startDate: options.startDate,
    endDate: addDaysISO(options.startDate, 6),
    status: 'active',
    sourceWeekId: sourceWeek?.id ?? null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  const newScheduled: ScheduledWorkout[] = [];

  for (let idx = 0; idx < selected.length; idx++) {
    const src = selected[idx];
    let exercises = src.isRecoveryDay ? [] : resolveExercisesForSchedule(src);
    const weightByOrder = new Map<number, number | null>();
    if (options.mode === 'structure_and_weights' && src.sessionId) {
      for (const l of snap.exerciseLogs.filter((x) => x.sessionId === src.sessionId)) {
        weightByOrder.set(l.orderIndex, l.workingWeightKg);
      }
    }

    exercises = exercises.map((ex) => ({
      ...ex,
      targetSets: options.mode === 'structure_only' ? 3 : ex.targetSets,
      targetSetsDisplay: options.mode === 'structure_only' ? '3' : ex.targetSetsDisplay,
      targetRepsDisplay: options.mode === 'structure_only' ? '10-12' : ex.targetRepsDisplay,
      suggestedWorkingWeightKg:
        options.mode === 'structure_and_weights' ? (weightByOrder.get(ex.orderIndex) ?? null) : null,
    }));

    const scheduledDate = addDaysISO(options.startDate, idx);
    newScheduled.push({
      id: makeId('sched'),
      userId,
      planId,
      weekId: newWeek.id,
      templateId: src.templateId,
      templateCode: src.templateCode,
      category: src.category ?? '',
      weekNumber: destWeekNum,
      dayOfWeek: getWeekdayNumberFromISO(scheduledDate),
      dayName: getWeekdayNameFromISO(scheduledDate),
      scheduledDate,
      title: src.title,
      focusLabel: src.focusLabel,
      isRecoveryDay: src.isRecoveryDay,
      isPreMatch: src.isPreMatch,
      status: src.isRecoveryDay ? 'recovery' : 'pending',
      sessionId: null,
      customExercises: exercises,
      updatedAt: now,
      version: 1,
    });
  }

  await cloudStore.mutate(
    {
      entityType: 'workoutWeek',
      entityId: newWeek.id,
      operation: 'UPSERT_WEEK',
      payload: {
        ...(newWeek as unknown as Record<string, unknown>),
        scheduledWorkouts: newScheduled,
      },
    },
    (cur) => ({
      workoutWeeks: [...cur.workoutWeeks, newWeek],
      scheduledWorkouts: [...cur.scheduledWorkouts, ...newScheduled],
    })
  );

  return { week: newWeek, scheduled: newScheduled };
}

export async function createScheduledSession(
  weekNumber: number,
  input: {
    dayOfWeek: number;
    scheduledDate: string;
    title: string;
    focusLabel: string;
    category: string;
    isRecoveryDay: boolean;
    isPreMatch: boolean;
    templateCode?: 'W1' | 'W2' | 'W3' | 'CUSTOM' | 'RECOVERY';
    customExercises?: PrescribedExerciseSnapshot[];
  }
): Promise<ScheduledWorkout> {
  const snap = cloudStore.getSnapshot();
  const week = snap.workoutWeeks.find((w) => w.weekNumber === weekNumber);
  const now = new Date().toISOString();
  const tplCode = input.isRecoveryDay ? 'RECOVERY' : (input.templateCode ?? 'CUSTOM');
  const tplIdMap: Record<string, string | null> = { W1: 'tpl-w1', W2: 'tpl-w2', W3: 'tpl-w3' };
  const { userId, planId } = resolveActiveIdentity();

  const derivedDayOfWeek = getWeekdayNumberFromISO(input.scheduledDate);
  const derivedDayName = getWeekdayNameFromISO(input.scheduledDate);

  const sched: ScheduledWorkout = {
    id: makeId('sched'),
    userId,
    planId,
    weekId: week?.id,
    templateId: tplIdMap[tplCode] ?? null,
    templateCode: tplCode,
    category: input.category,
    weekNumber,
    dayOfWeek: derivedDayOfWeek,
    dayName: derivedDayName,
    scheduledDate: input.scheduledDate,
    title: input.title.trim(),
    focusLabel: input.focusLabel.trim(),
    isRecoveryDay: input.isRecoveryDay,
    isPreMatch: input.isPreMatch,
    status: input.isRecoveryDay ? 'recovery' : 'pending',
    sessionId: null,
    customExercises: input.customExercises,
    updatedAt: now,
    version: 1,
  };

  await cloudStore.mutate(
    {
      entityType: 'scheduledWorkout',
      entityId: sched.id,
      operation: 'UPSERT_SCHEDULED_WORKOUT',
      payload: sched as unknown as Record<string, unknown>,
    },
    (cur) => ({
      scheduledWorkouts: [...cur.scheduledWorkouts, sched],
    })
  );

  return sched;
}

export async function updateScheduledSession(
  scheduledId: string,
  patch: Partial<
    Pick<
      ScheduledWorkout,
      'title' | 'focusLabel' | 'category' | 'scheduledDate' | 'dayOfWeek' | 'isRecoveryDay' | 'isPreMatch' | 'status' | 'customExercises'
    >
  >
): Promise<ScheduledWorkout> {
  const existing = cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === scheduledId);
  if (!existing) throw new Error('Scheduled session not found');

  const nextDate = patch.scheduledDate ?? existing.scheduledDate;
  const updated: ScheduledWorkout = {
    ...existing,
    ...patch,
    dayOfWeek: getWeekdayNumberFromISO(nextDate),
    dayName: getWeekdayNameFromISO(nextDate),
    updatedAt: new Date().toISOString(),
  };

  await cloudStore.mutate(
    {
      entityType: 'scheduledWorkout',
      entityId: updated.id,
      operation: 'UPSERT_SCHEDULED_WORKOUT',
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      scheduledWorkouts: cur.scheduledWorkouts.map((s) => (s.id === updated.id ? updated : s)),
    })
  );

  return updated;
}

export async function duplicateScheduledSession(
  scheduledId: string,
  targetDate?: string
): Promise<ScheduledWorkout> {
  const existing = cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === scheduledId);
  if (!existing) throw new Error('Scheduled session not found');

  const exercises = existing.isRecoveryDay ? [] : resolveExercisesForSchedule(existing);
  return createScheduledSession(existing.weekNumber, {
    dayOfWeek: existing.dayOfWeek,
    scheduledDate: targetDate ?? existing.scheduledDate,
    title: `${existing.title} (Copy)`,
    focusLabel: existing.focusLabel,
    category: existing.category ?? '',
    isRecoveryDay: existing.isRecoveryDay,
    isPreMatch: existing.isPreMatch,
    templateCode: existing.templateCode,
    customExercises: exercises,
  });
}

export async function deleteScheduledSessionSafely(
  scheduledId: string
): Promise<{ deleted: boolean; reason?: string }> {
  const existing = cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === scheduledId);
  if (!existing) return { deleted: false, reason: 'Session not found' };
  if (existing.sessionId) {
    return {
      deleted: false,
      reason: 'Cannot delete a scheduled session with recorded workout history. Mark it Skipped instead.',
    };
  }

  await cloudStore.mutate(
    {
      entityType: 'scheduledWorkout',
      entityId: scheduledId,
      operation: 'DELETE_SCHEDULED_WORKOUT',
      payload: { id: scheduledId },
    },
    (cur) => ({
      scheduledWorkouts: cur.scheduledWorkouts.filter((s) => s.id !== scheduledId),
    })
  );

  return { deleted: true };
}

export async function saveWeekAsTemplate(
  weekNumber: number,
  input: { name: string; description: string }
): Promise<ProgrammeTemplate> {
  const snap = cloudStore.getSnapshot();
  const scheds = sortScheduledChronologically(
    snap.scheduledWorkouts.filter((s) => s.weekNumber === weekNumber)
  );

  const now = new Date().toISOString();
  const days: ProgrammeTemplateDay[] = [];
  for (const s of scheds) {
    const exs = s.isRecoveryDay ? [] : resolveExercisesForSchedule(s);
    days.push({
      dayOfWeek: s.dayOfWeek,
      dayName: s.dayName,
      templateCode: s.templateCode,
      title: s.title,
      focusLabel: s.focusLabel,
      category: s.category ?? '',
      isRecoveryDay: s.isRecoveryDay,
      isPreMatch: s.isPreMatch,
      exercises: exs,
    });
  }

  const { userId } = resolveActiveIdentity();
  const tpl: ProgrammeTemplate = {
    id: makeId('prog-tpl'),
    userId,
    name: input.name.trim(),
    description: input.description.trim(),
    isDefault: false,
    days,
    createdAt: now,
    updatedAt: now,
  };

  await cloudStore.mutate(
    {
      entityType: 'programmeTemplate',
      entityId: tpl.id,
      operation: 'UPSERT_PROGRAMME_TEMPLATE',
      payload: tpl as unknown as Record<string, unknown>,
    },
    (cur) => ({
      programmeTemplates: [...cur.programmeTemplates, tpl],
    })
  );

  return tpl;
}

export async function createProgrammeTemplate(input: {
  name: string;
  description: string;
  days: ProgrammeTemplateDay[];
}): Promise<ProgrammeTemplate> {
  const { userId } = resolveActiveIdentity();
  const now = new Date().toISOString();
  const tpl: ProgrammeTemplate = {
    id: makeId('prog-tpl'),
    userId,
    name: input.name.trim(),
    description: input.description.trim(),
    isDefault: false,
    days: input.days.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex, i) => ({ ...ex, orderIndex: i + 1 })),
    })),
    createdAt: now,
    updatedAt: now,
  };

  await cloudStore.mutate(
    {
      entityType: 'programmeTemplate',
      entityId: tpl.id,
      operation: 'UPSERT_PROGRAMME_TEMPLATE',
      payload: tpl as unknown as Record<string, unknown>,
    },
    (cur) => ({
      programmeTemplates: [...cur.programmeTemplates, tpl],
    })
  );

  return tpl;
}

export async function updateProgrammeTemplate(
  templateId: string,
  patch: Partial<Pick<ProgrammeTemplate, 'name' | 'description' | 'days'>>
): Promise<ProgrammeTemplate> {
  const existing = cloudStore.getSnapshot().programmeTemplates.find((t) => t.id === templateId);
  if (!existing) throw new Error('Template not found');
  if (existing.isDefault) {
    throw new Error('The original default template is protected. Duplicate it to customize.');
  }

  const nextDays = patch.days
    ? patch.days.map((d) => ({
        ...d,
        exercises: d.exercises.map((ex, i) => ({ ...ex, orderIndex: i + 1 })),
      }))
    : existing.days;

  const updated: ProgrammeTemplate = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    days: nextDays,
    updatedAt: new Date().toISOString(),
  };

  await cloudStore.mutate(
    {
      entityType: 'programmeTemplate',
      entityId: updated.id,
      operation: 'UPSERT_PROGRAMME_TEMPLATE',
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      programmeTemplates: cur.programmeTemplates.map((t) => (t.id === updated.id ? updated : t)),
    })
  );

  return updated;
}

export async function duplicateProgrammeTemplate(
  templateId: string,
  newName?: string
): Promise<ProgrammeTemplate> {
  const existing = cloudStore.getSnapshot().programmeTemplates.find((t) => t.id === templateId);
  if (!existing) throw new Error('Template not found');

  const copiedDays: ProgrammeTemplateDay[] = existing.days.map((d) => ({
    ...d,
    exercises: d.exercises.map((ex, i) => ({ ...ex, orderIndex: i + 1 })),
  }));

  return createProgrammeTemplate({
    name: newName?.trim() || `${existing.name} (Copy)`,
    description: existing.description,
    days: copiedDays,
  });
}

export async function renameProgrammeTemplate(
  templateId: string,
  name: string,
  description: string
): Promise<ProgrammeTemplate> {
  const existing = cloudStore.getSnapshot().programmeTemplates.find((t) => t.id === templateId);
  if (!existing) throw new Error('Template not found');
  const updated: ProgrammeTemplate = {
    ...existing,
    name: name.trim(),
    description: description.trim(),
    updatedAt: new Date().toISOString(),
  };

  await cloudStore.mutate(
    {
      entityType: 'programmeTemplate',
      entityId: updated.id,
      operation: 'UPSERT_PROGRAMME_TEMPLATE',
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      programmeTemplates: cur.programmeTemplates.map((t) => (t.id === updated.id ? updated : t)),
    })
  );

  return updated;
}

export async function deleteProgrammeTemplate(
  templateId: string
): Promise<{ deleted: boolean; reason?: string }> {
  const existing = cloudStore.getSnapshot().programmeTemplates.find((t) => t.id === templateId);
  if (!existing) return { deleted: false, reason: 'Template not found' };
  if (existing.isDefault) {
    return { deleted: false, reason: 'The original 6-day programme template is protected.' };
  }

  await cloudStore.mutate(
    {
      entityType: 'programmeTemplate',
      entityId: templateId,
      operation: 'DELETE_PROGRAMME_TEMPLATE',
      payload: { id: templateId },
    },
    (cur) => ({
      programmeTemplates: cur.programmeTemplates.filter((t) => t.id !== templateId),
    })
  );

  return { deleted: true };
}

export async function createLibraryExercise(input: {
  name: string;
  category: ExerciseCategory;
  measurementType: MeasurementType;
  defaultSets: number;
  defaultRepsDisplay: string;
  defaultRestLabel: string;
  description?: string;
  notes?: string;
}): Promise<LibraryExercise> {
  const { userId } = resolveActiveIdentity();
  const now = new Date().toISOString();
  const item: LibraryExercise = {
    id: makeId('ex-lib'),
    userId,
    name: input.name.trim(),
    category: input.category,
    measurementType: input.measurementType,
    defaultSets: input.defaultSets,
    defaultRepsDisplay: input.defaultRepsDisplay,
    defaultRestLabel: input.defaultRestLabel,
    description: input.description?.trim() ?? '',
    notes: input.notes?.trim() ?? '',
    isOriginal: false,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };

  await cloudStore.mutate(
    {
      entityType: 'libraryExercise',
      entityId: item.id,
      operation: 'UPSERT_LIBRARY_EXERCISE',
      payload: item as unknown as Record<string, unknown>,
    },
    (cur) => ({
      exerciseLibrary: [...cur.exerciseLibrary, item],
    })
  );

  return item;
}

export async function updateLibraryExercise(
  id: string,
  patch: Partial<
    Pick<
      LibraryExercise,
      | 'name'
      | 'category'
      | 'measurementType'
      | 'defaultSets'
      | 'defaultRepsDisplay'
      | 'defaultRestLabel'
      | 'description'
      | 'notes'
      | 'isArchived'
    >
  >
): Promise<LibraryExercise> {
  const existing = cloudStore.getSnapshot().exerciseLibrary.find((x) => x.id === id);
  if (!existing) throw new Error('Library exercise not found');
  const updated: LibraryExercise = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  await cloudStore.mutate(
    {
      entityType: 'libraryExercise',
      entityId: updated.id,
      operation: 'UPSERT_LIBRARY_EXERCISE',
      payload: updated as unknown as Record<string, unknown>,
    },
    (cur) => ({
      exerciseLibrary: cur.exerciseLibrary.map((x) => (x.id === updated.id ? updated : x)),
    })
  );

  return updated;
}

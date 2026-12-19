import { z } from 'zod';

export type SyncState =
  | 'online'
  | 'offline'
  | 'saving'
  | 'saved_local'
  | 'sync_pending'
  | 'sync_completed'
  | 'sync_failed';

export type WorkoutStatus =
  | 'completed'
  | 'pending'
  | 'skipped'
  | 'recovery'
  | 'in_progress';

export type MeasurementType =
  | 'weight_reps'
  | 'reps_only'
  | 'unilateral_reps'
  | 'timed_hold';

export type ExerciseCategory =
  | 'Chest'
  | 'Back'
  | 'Shoulders'
  | 'Biceps'
  | 'Triceps'
  | 'Legs'
  | 'Core'
  | 'Custom';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'athlete' | 'admin';
  createdAt: string;
}

export interface ProgressionRule {
  id: string;
  ruleNumber: string;
  principle: string;
  protocol: string;
  targetThreshold: string;
  coachingContext: string;
}

export interface WeeklyScheduleItem {
  dayOfWeek: number; // 1=Mon .. 7=Sun
  dayName: string;
  templateCode: 'W1' | 'W2' | 'W3' | 'RECOVERY';
  sessionTitle: string;
  primaryFocus: string;
  targetVolume: string;
  recoveryInterval: string;
  isRecovery: boolean;
  isPreMatch: boolean;
}

export interface WorkoutPlan {
  id: string;
  userId: string;
  name: string;
  subtitle: string;
  splitFormat: string;
  targetIntensity: string;
  overloadSystem: string;
  volumeManagement: string;
  primaryRecovery: string;
  rules: ProgressionRule[];
  weeklySchedule: WeeklyScheduleItem[];
  createdAt: string;
  updatedAt: string;
}

export interface Exercise {
  id: string;
  templateId: string;
  orderIndex: number;
  name: string;
  targetSets: number;
  targetSetsDisplay: string; // e.g. "4", "2-4"
  targetRepsDisplay: string; // e.g. "8-10", "12 / side", "15"
  targetMinReps: number;
  targetMaxReps: number;
  isPerSide: boolean;
  isBodyweight: boolean;
  restLabel: string; // e.g. "90 sec", "90-120 sec"
  isPreMatchReducible: boolean;
  category?: ExerciseCategory;
  measurementType?: MeasurementType;
}

export interface WorkoutTemplate {
  id: string;
  planId: string;
  code: 'W1' | 'W2' | 'W3';
  name: string;
  shortName: string;
  subtitle: string;
  scheduleLabel: string;
  assignedDays: number[]; // [1,4], [2,5], [3,6]
  exercises: Exercise[];
}

export interface WorkoutWeek {
  id: string;
  userId: string;
  planId: string;
  weekNumber: number;
  name: string;
  phaseName?: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  status: 'active' | 'completed' | 'archived';
  sourceWeekId?: string | null;
  sourceTemplateId?: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface PrescribedExerciseSnapshot {
  exerciseId: string;
  orderIndex: number;
  name: string;
  targetSets: number;
  targetSetsDisplay: string;
  targetRepsDisplay: string;
  restLabel: string;
  category?: ExerciseCategory;
  measurementType?: MeasurementType;
  description?: string;
  suggestedWorkingWeightKg?: number | null;
}

export interface ProgrammeTemplateDay {
  dayOfWeek: number;
  dayName: string;
  templateCode: 'W1' | 'W2' | 'W3' | 'CUSTOM' | 'RECOVERY';
  title: string;
  focusLabel: string;
  category: string;
  isRecoveryDay: boolean;
  isPreMatch: boolean;
  exercises: PrescribedExerciseSnapshot[];
}

export interface ProgrammeTemplate {
  id: string;
  userId: string;
  name: string;
  description: string;
  isDefault: boolean;
  days: ProgrammeTemplateDay[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryExercise {
  id: string;
  userId: string;
  name: string;
  category: ExerciseCategory;
  measurementType: MeasurementType;
  defaultSets: number;
  defaultRepsDisplay: string;
  defaultRestLabel: string;
  description: string;
  notes: string;
  isOriginal: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledWorkout {
  id: string;
  userId: string;
  planId: string;
  weekId?: string;
  templateId: string | null;
  templateCode: 'W1' | 'W2' | 'W3' | 'CUSTOM' | 'RECOVERY';
  category?: string;
  weekNumber: number;
  dayOfWeek: number; // 1..7
  dayName: string;
  scheduledDate: string; // YYYY-MM-DD
  title: string;
  focusLabel: string;
  isRecoveryDay: boolean;
  isPreMatch: boolean;
  status: WorkoutStatus;
  sessionId: string | null;
  customExercises?: PrescribedExerciseSnapshot[];
  updatedAt: string;
  version: number;
}

export interface WorkoutSession {
  id: string;
  userId: string;
  scheduledWorkoutId: string;
  templateId: string;
  templateCode: 'W1' | 'W2' | 'W3' | 'CUSTOM';
  category?: string;
  title: string;
  sessionSubtitle: string;
  weekNumber: number;
  dayOfWeek: number;
  sessionDate: string; // YYYY-MM-DD
  status: 'in_progress' | 'completed';
  isPreMatch: boolean;
  prescribedSnapshot: PrescribedExerciseSnapshot[];
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
  version: number;
  syncStatus: 'synced' | 'pending' | 'conflict';
}

export type ProgressionAction =
  | 'keep_same_weight'
  | 'increase_weight'
  | 'decrease_weight'
  | 'set_specific_weight'
  | 'increase_reps';

export interface NextSessionProgression {
  action: ProgressionAction;
  /** Adjustment amount (kg) for increase_weight/decrease_weight, or target weight (kg) for set_specific_weight. */
  value?: number | null;
  /** Additional repetitions per set for increase_reps. */
  repsDelta?: number | null;
  /** Optional coaching/athlete note for the next session. */
  note?: string;
}

export interface ExerciseLog {
  id: string;
  sessionId: string;
  userId: string;
  exerciseId: string;
  orderIndex: number;
  exerciseName: string;
  category?: ExerciseCategory;
  measurementType?: MeasurementType;
  description?: string;
  targetSets: number;
  targetSetsDisplay: string;
  targetRepsDisplay: string;
  restLabel: string;
  warmupWeightKg: number | null;
  workingWeightKg: number | null;
  notes: string;
  nextSessionTarget: string;
  nextSessionProgression?: NextSessionProgression | null;
  completed: boolean;
  updatedAt: string;
  version: number;
}

export interface SetRecord {
  id: string;
  exerciseLogId: string;
  sessionId: string;
  userId: string;
  setNumber: number; // 1..N (dynamic)
  reps: number | null;
  rawValue: string; // Supports numeric ("10"), date-formatted/unilateral ("12/10"), or hold ("30secs Tuck Hold")
  weightKg?: number | null; // Optional per-set weight override; falls back to ExerciseLog.workingWeightKg
  setType?: 'prescribed' | 'additional';
  status?: 'completed' | 'skipped' | 'incomplete';
  measurementType?: MeasurementType;
  durationSeconds?: number | null;
  note?: string;
  isCompleted: boolean;
  needsReview?: boolean;
  reviewReason?: string;
  updatedAt: string;
}

export interface SessionNote {
  id: string;
  sessionId: string;
  userId: string;
  generalNote: string;
  preMatchAdjusted: boolean;
  updatedAt: string;
}

export type SyncOperationType =
  | 'UPSERT_SESSION'
  | 'UPSERT_EXERCISE_LOG'
  | 'UPSERT_SET_RECORD'
  | 'DELETE_SET_RECORD'
  | 'UPSERT_SESSION_NOTE'
  | 'UPDATE_SCHEDULED_STATUS'
  | 'UPSERT_WEEK'
  | 'DELETE_WEEK'
  | 'UPSERT_LIBRARY_EXERCISE'
  | 'UPSERT_PROGRAMME_TEMPLATE';

export interface SyncQueueItem {
  id?: number;
  opId: string;
  entityType:
    | 'session'
    | 'exerciseLog'
    | 'setRecord'
    | 'sessionNote'
    | 'scheduledWorkout'
    | 'workoutWeek'
    | 'libraryExercise'
    | 'programmeTemplate';
  entityId: string;
  operation: SyncOperationType;
  payload: unknown;
  clientUpdatedAt: string;
  baseVersion: number;
  status?: 'pending' | 'in_flight' | 'failed';
  attempts: number;
  nextRetryAt?: string | null;
  lastAttemptAt?: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  entityType: string;
  entityId: string;
  sessionId?: string;
  message: string;
  localUpdatedAt: string;
  serverUpdatedAt: string;
  localPayload: unknown;
  serverPayload: unknown;
  resolved: boolean;
  createdAt: string;
}

export const setRecordInputSchema = z.object({
  setNumber: z.number().int().min(1).max(30),
  rawValue: z.string().max(40),
  reps: z.number().int().min(0).max(500).nullable(),
  weightKg: z.number().min(0).max(1000).nullable().optional(),
  setType: z.enum(['prescribed', 'additional']).optional(),
  status: z.enum(['completed', 'skipped', 'incomplete']).optional(),
  note: z.string().max(250).optional(),
  isCompleted: z.boolean(),
});

export const nextSessionProgressionSchema = z.object({
  action: z.enum([
    'keep_same_weight',
    'increase_weight',
    'decrease_weight',
    'set_specific_weight',
    'increase_reps',
  ]),
  value: z.number().min(0).max(1000).nullable().optional(),
  repsDelta: z.number().int().min(1).max(20).nullable().optional(),
  note: z.string().max(250).optional(),
});

export const exerciseLogUpdateSchema = z.object({
  warmupWeightKg: z.number().min(0).max(1000).nullable(),
  workingWeightKg: z.number().min(0).max(1000).nullable(),
  notes: z.string().max(500),
  nextSessionTarget: z.string().max(200),
  nextSessionProgression: nextSessionProgressionSchema.nullable().optional(),
  completed: z.boolean(),
});

export const authCredentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
});

import type { ExerciseCategory, MeasurementType } from '../types/workout';

// Pure parsing & generic exercise-category helpers only.
// All private athlete records and historical workbook data live exclusively server-side (scripts/serverWorkbookSeed.ts & PostgreSQL).

const EXERCISE_META_BY_ID: Record<string, { category: ExerciseCategory; measurementType: MeasurementType }> = {
  'ex-w1-1': { category: 'Chest', measurementType: 'weight_reps' },
  'ex-w1-2': { category: 'Back', measurementType: 'weight_reps' },
  'ex-w1-3': { category: 'Chest', measurementType: 'weight_reps' },
  'ex-w1-4': { category: 'Back', measurementType: 'weight_reps' },
  'ex-w1-5': { category: 'Chest', measurementType: 'weight_reps' },
  'ex-w1-6': { category: 'Back', measurementType: 'weight_reps' },
  'ex-w1-7': { category: 'Core', measurementType: 'unilateral_reps' },
  'ex-w2-1': { category: 'Shoulders', measurementType: 'weight_reps' },
  'ex-w2-2': { category: 'Shoulders', measurementType: 'weight_reps' },
  'ex-w2-3': { category: 'Shoulders', measurementType: 'weight_reps' },
  'ex-w2-4': { category: 'Biceps', measurementType: 'weight_reps' },
  'ex-w2-5': { category: 'Triceps', measurementType: 'weight_reps' },
  'ex-w2-6': { category: 'Biceps', measurementType: 'unilateral_reps' },
  'ex-w2-7': { category: 'Triceps', measurementType: 'weight_reps' },
  'ex-w3-1': { category: 'Legs', measurementType: 'weight_reps' },
  'ex-w3-2': { category: 'Legs', measurementType: 'weight_reps' },
  'ex-w3-3': { category: 'Legs', measurementType: 'weight_reps' },
  'ex-w3-4': { category: 'Legs', measurementType: 'weight_reps' },
  'ex-w3-5': { category: 'Legs', measurementType: 'weight_reps' },
  'ex-w3-6': { category: 'Core', measurementType: 'reps_only' },
  'ex-w3-7': { category: 'Core', measurementType: 'reps_only' },
};

export function getExerciseMeta(exerciseId: string): { category: ExerciseCategory; measurementType: MeasurementType } {
  return EXERCISE_META_BY_ID[exerciseId] ?? { category: 'Custom', measurementType: 'weight_reps' };
}

export function parseNumericReps(val: string | number | null): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const trimmed = val.trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  return null;
}

export function detectSetReviewFlag(rawStr: string): { needsReview: boolean; reviewReason: string } {
  const trimmed = rawStr.trim();
  if (!trimmed) return { needsReview: false, reviewReason: '' };
  if (/^\d+\s*\/\s*\d+$/.test(trimmed)) {
    return {
      needsReview: true,
      reviewReason: `Excel date-formatted cell (M/D) in repetition column — raw value "${trimmed}" preserved for review`,
    };
  }
  return { needsReview: false, reviewReason: '' };
}

export const STANDARD_WEEKLY_SCHEDULE = [
  { dayOfWeek: 1, dayName: 'Monday', templateCode: 'W1' as const, sessionTitle: 'Workout 1: Chest & Back', primaryFocus: 'Upper-torso power; anterior & posterior upper-body thickness', isRecovery: false, isPreMatch: false },
  { dayOfWeek: 2, dayName: 'Tuesday', templateCode: 'W2' as const, sessionTitle: 'Workout 2: Shoulders, Arms & Triceps', primaryFocus: 'Shoulder stabilization, rotator-cuff durability & arm hypertrophy', isRecovery: false, isPreMatch: false },
  { dayOfWeek: 3, dayName: 'Wednesday', templateCode: 'W3' as const, sessionTitle: 'Workout 3: Legs & Core Foundation', primaryFocus: 'Quad strength, hamstring tear prevention & trunk bracing', isRecovery: false, isPreMatch: false },
  { dayOfWeek: 4, dayName: 'Thursday', templateCode: 'W1' as const, sessionTitle: 'Workout 1: Chest & Back', primaryFocus: 'Upper-body density, rowing endurance & bat-control grip', isRecovery: false, isPreMatch: false },
  { dayOfWeek: 5, dayName: 'Friday', templateCode: 'W2' as const, sessionTitle: 'Workout 2: Shoulders, Arms & Triceps', primaryFocus: 'Overhead stability, biceps/triceps endurance & deltoid development', isRecovery: false, isPreMatch: false },
  { dayOfWeek: 6, dayName: 'Saturday', templateCode: 'W3' as const, sessionTitle: 'Workout 3: Legs & Core Foundation', primaryFocus: 'Hips, single-leg control, lateral agility & sprint speed', isRecovery: false, isPreMatch: true },
  { dayOfWeek: 7, dayName: 'Sunday', templateCode: 'RECOVERY' as const, sessionTitle: 'Cricket Match / Full Recovery', primaryFocus: 'Active cricket play, match performance & tissue repair', isRecovery: true, isPreMatch: false },
];

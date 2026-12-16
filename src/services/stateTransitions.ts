import type { WorkoutStatus } from '../types/workout';

export type SessionLifecycleState = Exclude<WorkoutStatus, 'recovery'>;

export const ALLOWED_SESSION_TRANSITIONS: Record<SessionLifecycleState, SessionLifecycleState[]> = {
  pending: ['in_progress', 'skipped'],
  in_progress: ['completed', 'skipped', 'pending'],
  completed: ['in_progress', 'pending'],
  skipped: ['pending', 'in_progress'],
};

export function isValidSessionTransition(
  from: WorkoutStatus,
  to: SessionLifecycleState
): boolean {
  if (from === 'recovery') return false;
  if (from === to) return false;
  return ALLOWED_SESSION_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidSessionTransition(
  from: WorkoutStatus,
  to: SessionLifecycleState
): void {
  if (!isValidSessionTransition(from, to)) {
    throw new Error(`Invalid workout session transition: "${from}" → "${to}"`);
  }
}

export type WeekLifecycleState = 'active' | 'completed' | 'archived';

export const ALLOWED_WEEK_TRANSITIONS: Record<WeekLifecycleState, WeekLifecycleState[]> = {
  active: ['completed', 'archived'],
  completed: ['active', 'archived'],
  archived: ['active', 'completed'],
};

export function isValidWeekTransition(
  from: WeekLifecycleState,
  to: WeekLifecycleState
): boolean {
  if (from === to) return false;
  return ALLOWED_WEEK_TRANSITIONS[from]?.includes(to) ?? false;
}

export type SetLifecycleState = 'incomplete' | 'completed' | 'skipped';

export const ALLOWED_SET_TRANSITIONS: Record<SetLifecycleState, SetLifecycleState[]> = {
  incomplete: ['completed', 'skipped'],
  completed: ['incomplete', 'skipped'],
  skipped: ['incomplete', 'completed'],
};

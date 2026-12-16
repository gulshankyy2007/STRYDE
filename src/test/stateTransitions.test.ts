import { beforeEach, describe, expect, it } from 'vitest';
import { cloudStore } from '../services/cloudStore';
import { seedCloudStoreForTest } from './testSeedHelper';
import { computeDashboardMetrics } from '../services/analyticsService';
import { updateWeek } from '../services/programmeRepository';
import { isValidSessionTransition } from '../services/stateTransitions';
import {
  completeSession,
  reopenSession,
  startSessionFromSchedule,
  updateExerciseLog,
  updateScheduledWorkoutStatus,
  updateSetDetails,
} from '../services/workoutRepository';

describe('State Reversibility, Lifecycle Validation & Error Recovery', () => {
    beforeEach(async () => {
    seedCloudStoreForTest();
  });

  it('validates allowed and disallowed session transitions', () => {
    expect(isValidSessionTransition('pending', 'in_progress')).toBe(true);
    expect(isValidSessionTransition('pending', 'skipped')).toBe(true);
    expect(isValidSessionTransition('in_progress', 'completed')).toBe(true);
    expect(isValidSessionTransition('completed', 'in_progress')).toBe(true);
    expect(isValidSessionTransition('completed', 'pending')).toBe(true);
    expect(isValidSessionTransition('skipped', 'pending')).toBe(true);
    expect(isValidSessionTransition('skipped', 'in_progress')).toBe(true);

    // Disallowed direct/recovery transitions
    expect(isValidSessionTransition('recovery', 'completed')).toBe(false);
    expect(isValidSessionTransition('pending', 'completed')).toBe(false);
    expect(isValidSessionTransition('completed', 'skipped')).toBe(false);
  });

  it('supports Pending -> In Progress -> Completed -> In Progress & Pending while preserving all recorded data and recalculating analytics', async () => {
    const session = await startSessionFromSchedule('sched-wk3-mon');
    const logs = cloudStore.getSnapshot().exerciseLogs.filter((l) => l.sessionId === session.id).sort((a, b) => a.orderIndex - b.orderIndex);
    const benchLog = logs[0];
    await updateExerciseLog(benchLog.id, { workingWeightKg: 12.5, warmupWeightKg: 5, notes: 'Clean form' });
    const sets = cloudStore.getSnapshot().setRecords.filter((s) => s.exerciseLogId === benchLog.id).sort((a, b) => a.setNumber - b.setNumber);
    await updateSetDetails(sets[0].id, { rawValue: '10' });

    // Complete session
    const completed = await completeSession(session.id);
    expect(completed.status).toBe('completed');

    let metrics = computeDashboardMetrics(
      cloudStore.getSnapshot().workoutSessions,
      cloudStore.getSnapshot().exerciseLogs,
      cloudStore.getSnapshot().setRecords,
      cloudStore.getSnapshot().scheduledWorkouts
    );
    expect(metrics.completedSessionsCount).toBe(13);

    // Reopen to In Progress
    const reopenedInProgress = await reopenSession(session.id, 'in_progress');
    expect(reopenedInProgress.id).toBe(session.id);
    expect(reopenedInProgress.status).toBe('in_progress');
    expect(reopenedInProgress.completedAt).toBeNull();

    // Analytics immediately reflects 12 completed sessions again
    metrics = computeDashboardMetrics(
      cloudStore.getSnapshot().workoutSessions,
      cloudStore.getSnapshot().exerciseLogs,
      cloudStore.getSnapshot().setRecords,
      cloudStore.getSnapshot().scheduledWorkouts
    );
    expect(metrics.completedSessionsCount).toBe(12);

    // All recorded data remains intact
    const preservedLog = cloudStore.getSnapshot().exerciseLogs.find((l) => l.id === benchLog.id);
    const preservedSet = cloudStore.getSnapshot().setRecords.find((s) => s.id === sets[0].id);
    expect(preservedLog?.workingWeightKg).toBe(12.5);
    expect(preservedLog?.warmupWeightKg).toBe(5);
    expect(preservedLog?.notes).toBe('Clean form');
    expect(preservedSet?.rawValue).toBe('10');

    // Complete again, then reopen to Pending
    await completeSession(session.id);
    await reopenSession(session.id, 'pending');
    const sched = cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === 'sched-wk3-mon');
    expect(sched?.status).toBe('pending');
  });

  it('supports Skipped -> Pending, Set status reversal, and Week archive restoration', async () => {
    await updateScheduledWorkoutStatus('sched-wk3-tue', 'skipped');
    expect((cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === 'sched-wk3-tue'))?.status).toBe('skipped');

    await updateScheduledWorkoutStatus('sched-wk3-tue', 'pending');
    expect((cloudStore.getSnapshot().scheduledWorkouts.find((s) => s.id === 'sched-wk3-tue'))?.status).toBe('pending');

    // Set status reversal
    const session = await startSessionFromSchedule('sched-wk3-tue');
    const sets = cloudStore.getSnapshot().setRecords.filter((s) => s.sessionId === session.id);
    await updateSetDetails(sets[0].id, { status: 'skipped' });
    expect((cloudStore.getSnapshot().setRecords.find((s) => s.id === sets[0].id))?.status).toBe('skipped');
    await updateSetDetails(sets[0].id, { status: 'incomplete' });
    expect((cloudStore.getSnapshot().setRecords.find((s) => s.id === sets[0].id))?.status).toBe('incomplete');

    // Week archive & restore does not mutate session records
    await updateWeek('week-1', { status: 'archived' });
    expect((cloudStore.getSnapshot().workoutWeeks.find((w) => w.id === 'week-1'))?.status).toBe('archived');
    expect((cloudStore.getSnapshot().workoutSessions.find((s) => s.id === 'sess-w1-wk1-mon'))?.status).toBe('completed');
    await updateWeek('week-1', { status: 'active' });
    expect((cloudStore.getSnapshot().workoutWeeks.find((w) => w.id === 'week-1'))?.status).toBe('active');
  });

  it('prevents invalid transitions and handles concurrent completeSession safely', async () => {
    await expect(updateScheduledWorkoutStatus('sched-wk1-sun', 'completed')).rejects.toThrow(
      /Invalid workout session transition/
    );

    const session = await startSessionFromSchedule('sched-wk3-wed');
    const [r1, r2] = await Promise.all([
      completeSession(session.id),
      completeSession(session.id),
    ]);
    expect(r1.status).toBe('completed');
    expect(r2.status).toBe('completed');
  });
});

describe('Previous performance lookup (Last Time) accuracy', () => {
  it('excludes current session, blank pre-filled sessions, and skipped sessions', async () => {
    seedCloudStoreForTest();

    // Start Week 3 Monday (2026-12-21) which pre-fills 7.5kg/20kg with 0 completed sets
    const wk3Mon = await startSessionFromSchedule('sched-wk3-mon');
    const { getPreviousExerciseComparison } = await import('../services/workoutRepository');

    // Lookup for Lat Pulldown (Wide Grip) on 2026-12-21 must return Week 2 Thursday (2026-12-14), NOT 2026-12-21
    const prev = await getPreviousExerciseComparison(
      'Lat Pulldown (Wide Grip)',
      wk3Mon.sessionDate,
      wk3Mon.id);
    expect(prev).not.toBeNull();
    expect(prev?.sessionDate).toBe('2026-12-14');
    expect(prev?.completedSetsCount).toBe(4);
    expect(prev?.workingWeightKg).toBe(20);

    // Lookup for a brand-new custom exercise with no earlier history returns null ("No previous record.")
    const none = await getPreviousExerciseComparison(
      'Brand New Custom Movement',
      wk3Mon.sessionDate,
      wk3Mon.id);
    expect(none).toBeNull();
  });
});

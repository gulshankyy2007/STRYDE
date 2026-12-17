import { beforeEach, describe, expect, it } from 'vitest';
import { cloudStore } from '../services/cloudStore';
import { seedCloudStoreForTest } from './testSeedHelper';
import {
  computeDashboardMetrics,
  computeExerciseAnalytics,
  exportWorkoutsToCSV,
} from '../services/analyticsService';
import {
  buildWeekCopyPreview,
  createBlankWeek,
  createLibraryExercise,
  createWeekFromTemplate,
  deleteWeekSafely,
  duplicateWeek,
  saveWeekAsTemplate,
  updateWeek,
} from '../services/programmeRepository';
import {
  addDynamicSet,
  addExerciseToSession,
  getPreviousExerciseComparison,
  removeDynamicSet,
  startSessionFromSchedule,
  updateSetDetails,
} from '../services/workoutRepository';

describe('STRYDE Evolution: CRUD, Duplication, Dynamic Sets, Analytics & CSV', () => {
    beforeEach(async () => {
    seedCloudStoreForTest();
  });

  it('supports Week CRUD, safe deletion protection, and archiving', async () => {
    // Week 1 has completed sessions -> safe delete must be blocked
    const w1Delete = await deleteWeekSafely('week-1');
    expect(w1Delete.deleted).toBe(false);
    expect(w1Delete.reason).toContain('completed');

    // Blank week can be created, updated, archived, and safely deleted
    const blank = await createBlankWeek(
      { name: 'Week 4 Blank', description: 'Test', startDate: '2026-12-28' });
    expect(blank.weekNumber).toBe(4);
    const archived = await updateWeek(blank.id, { status: 'archived' });
    expect(archived.status).toBe('archived');
    const blankDelete = await deleteWeekSafely(blank.id);
    expect(blankDelete.deleted).toBe(true);
  });

  it('duplicates an existing week with preview, independent IDs, and excludes historical reps', async () => {
    const preview = await buildWeekCopyPreview(
      2,
      {
        mode: 'structure_and_weights',
        destinationName: 'Week 4 Copy',
        destinationDescription: 'Copied from Wk 2',
        startDate: '2026-12-28',
      });

    expect(preview.sourceWeekNumber).toBe(2);
    expect(preview.destinationWeekNumber).toBe(4);
    expect(preview.historicalPerformanceExcluded).toBe(true);
    expect(preview.includesWeightSuggestions).toBe(true);
    expect(preview.sessionsIncluded.length).toBe(7);

    const { week, scheduled } = await duplicateWeek(
      2,
      {
        mode: 'structure_and_weights',
        destinationName: 'Week 4 Copy',
        destinationDescription: 'Copied from Wk 2',
        startDate: '2026-12-28',
      });

    expect(week.weekNumber).toBe(4);
    expect(scheduled).toHaveLength(7);
    // Copied sessions must start pending/recovery with no linked historical sessionId
    for (const s of scheduled) {
      expect(s.sessionId).toBeNull();
      expect(s.status).toBe(s.isRecoveryDay ? 'recovery' : 'pending');
    }
  });

  it('saves and reuses programme templates', async () => {
    const tpl = await saveWeekAsTemplate(
      2,
      { name: 'Wk 2 Overload Template', description: 'Reusable' });
    expect(tpl.days.length).toBe(7);

    const { week, scheduled } = await createWeekFromTemplate(
      tpl.id,
      { name: 'Week 4 From Template', description: '', startDate: '2026-12-28' });
    expect(week.sourceTemplateId).toBe(tpl.id);
    expect(scheduled.length).toBe(7);
  });

  it('supports dynamic set addition/removal/skip without altering templates, plus exercise CRUD & prev comparison', async () => {
    const session = await startSessionFromSchedule('sched-wk3-mon');
    const logs = cloudStore.getSnapshot().exerciseLogs.filter((l) => l.sessionId === session.id).sort((a, b) => a.orderIndex - b.orderIndex);
    const benchLog = logs[0]; // Prescribed 4 sets

    // Add a 5th dynamic set
    const extraSet = await addDynamicSet(benchLog.id);
    expect(extraSet.setNumber).toBe(5);
    expect(extraSet.setType).toBe('additional');

    await updateSetDetails(extraSet.id, { rawValue: '9', weightKg: 10 });
    const updatedExtra = cloudStore.getSnapshot().setRecords.find((s) => s.id === extraSet.id);
    expect(updatedExtra?.reps).toBe(9);
    expect(updatedExtra?.weightKg).toBe(10);

    // Original W1 template must still prescribe 4 sets
    const origTpl = cloudStore.getSnapshot().workoutTemplates.find((t) => t.id === 'tpl-w1');
    expect(origTpl?.exercises[0].targetSets).toBe(4);

    // Remove the extra set cleanly
    await removeDynamicSet(extraSet.id);
    const remainingSets = cloudStore.getSnapshot().setRecords.filter((s) => s.exerciseLogId === benchLog.id);
    expect(remainingSets).toHaveLength(4);

    // Add custom exercise from library
    const customLib = await createLibraryExercise(
      {
        name: 'Cable Hammer Curl',
        category: 'Biceps',
        measurementType: 'weight_reps',
        defaultSets: 3,
        defaultRepsDisplay: '10-12',
        defaultRestLabel: '60 sec',
      });
    await addExerciseToSession(
      session.id,
      {
        exerciseId: customLib.id,
        name: customLib.name,
        category: customLib.category,
        measurementType: customLib.measurementType,
        targetSets: 3,
        targetRepsDisplay: '10-12',
        restLabel: '60 sec',
      });
    const updatedLogs = cloudStore.getSnapshot().exerciseLogs.filter((l) => l.sessionId === session.id);
    expect(updatedLogs).toHaveLength(8);

    // Previous session comparison for Dumbbell Bench Press
    const prev = await getPreviousExerciseComparison(
      'Dumbbell Bench Press',
      session.sessionDate,
      session.id);
    expect(prev).not.toBeNull();
    expect(prev?.workingWeightKg).toBe(7.5);
    expect(prev?.completedSetsCount).toBe(4);
  });

  it('computes accurate analytics, personal records, volume, and CSV export from historical records', async () => {
    const sessions = cloudStore.getSnapshot().workoutSessions;
    const logs = cloudStore.getSnapshot().exerciseLogs;
    const sets = cloudStore.getSnapshot().setRecords;
    const scheduled = cloudStore.getSnapshot().scheduledWorkouts;

    const overview = computeDashboardMetrics(sessions, logs, sets, scheduled);
    expect(overview.completedSessionsCount).toBe(12);
    expect(overview.totalWorkingSets).toBeGreaterThan(200);
    expect(overview.totalVolumeKg).toBeGreaterThan(0);

    const latAnalytics = computeExerciseAnalytics('Lat Pulldown (Wide Grip)', sessions, logs, sets);
    expect(latAnalytics.points).toHaveLength(4);
    expect(latAnalytics.records.maxWeightKg).toBe(20);
    expect(latAnalytics.records.maxSessionVolumeKg).toBe(800); // 20 kg * 40 reps

    const weeks = cloudStore.getSnapshot().workoutWeeks;
    const csv = exportWorkoutsToCSV(sessions, logs, sets, weeks);
    expect(csv).toContain('Session Date,Training Phase,Training Microcycle,Session Title');
    expect(csv).toContain('Microcycle 1');
    expect(csv).toContain('Dumbbell Bench Press');
    expect(csv).toContain('12/10');
  });
});

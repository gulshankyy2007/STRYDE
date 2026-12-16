import { describe, expect, it } from 'vitest';
import {
  buildSyntheticSeedData as buildSeedData,
  SYNTHETIC_PLAN as WORKOUT_PLAN,
  SYNTHETIC_TEMPLATES as WORKOUT_TEMPLATES,
} from './syntheticFixtures';

describe('Workbook extraction & data integrity', () => {
  it('preserves all 3 workout templates with 7 exercises each (21 total)', () => {
    expect(WORKOUT_TEMPLATES).toHaveLength(3);
    const totalExercises = WORKOUT_TEMPLATES.reduce((sum, t) => sum + t.exercises.length, 0);
    expect(totalExercises).toBe(21);
  });

  it('preserves the 7-day weekly schedule and 4 progression rules', () => {
    expect(WORKOUT_PLAN.weeklySchedule).toHaveLength(7);
    expect(WORKOUT_PLAN.weeklySchedule[6].isRecovery).toBe(true);
    expect(WORKOUT_PLAN.rules).toHaveLength(4);
  });

  it('extracts all 12 historical sessions from Weeks 1 and 2 accurately', () => {
    const seed = buildSeedData();
    expect(seed.sessions).toHaveLength(12);
    expect(seed.exerciseLogs).toHaveLength(84); // 12 * 7

    // Verify Workout 2 Session 3 date-formatted rep cells ("12/10") are preserved raw and flagged for review
    const preacherLog = seed.exerciseLogs.find(
      (l) => l.sessionId === 'sess-w2-wk2-tue' && l.orderIndex === 6
    );
    expect(preacherLog).toBeDefined();
    const preacherSets = seed.setRecords.filter((s) => s.exerciseLogId === preacherLog!.id);
    expect(preacherSets[1].rawValue).toBe('12/10');
    expect(preacherSets[1].reps).toBeNull();
    expect(preacherSets[1].needsReview).toBe(true);
    expect(preacherSets[2].rawValue).toBe('12/10');
    expect(preacherSets[2].reps).toBeNull();
    expect(preacherSets[2].needsReview).toBe(true);

    // Verify Workout 1 Session 4 hold ("30secs Tuck Hold")
    const obliqueLog = seed.exerciseLogs.find(
      (l) => l.sessionId === 'sess-w1-wk2-thu' && l.orderIndex === 7
    );
    const obliqueSets = seed.setRecords.filter((s) => s.exerciseLogId === obliqueLog!.id);
    expect(obliqueSets[2].rawValue).toBe('30secs Tuck Hold');
    expect(obliqueSets[2].reps).toBeNull();
  });

  it('explicitly excludes Equipment & Setup Cues from all templates and seed data', () => {
    const serialized = JSON.stringify(buildSeedData()).toLowerCase();
    expect(serialized).not.toContain('equipment & setup cues');
    expect(serialized).not.toContain('setupcues');
  });
});

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UndoProvider } from '../components/ui/UndoProvider';
import { SessionModal } from '../components/programme/WeekModals';
import { ProgrammePage } from '../pages/ProgrammePage';
import { WorkoutSessionPage } from '../pages/WorkoutSessionPage';
import { cloudStore } from '../services/cloudStore';
import {
  createBlankWeek,
  createProgrammeTemplate,
  createWeekFromTemplate,
  deleteProgrammeTemplate,
  duplicateProgrammeTemplate,
  updateProgrammeTemplate,
} from '../services/programmeRepository';
import {
  getPreviousCompletedExerciseTarget,
  startSessionFromSchedule,
  updateExerciseLog,
} from '../services/workoutRepository';
import { seedCloudStoreForTest } from './testSeedHelper';

describe('STRYDE Workout Customization, Template Management & Progression Handoff', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    seedCloudStoreForTest();
  });

  it('skips incomplete in-progress sessions when resolving Today\'s Weight Target from the previous completed session', async () => {
    const snap = cloudStore.getSnapshot();
    const wk2ThuBench = snap.exerciseLogs.find(
      (l) => l.sessionId === 'sess-w1-wk2-thu' && l.exerciseName === 'Dumbbell Bench Press'
    )!;
    await updateExerciseLog(wk2ThuBench.id, {
      workingWeightKg: 5,
      nextSessionProgression: { action: 'increase_weight', value: 1 },
    });

    // Start an intermediate in-progress session with a note (NOT completed)
    const inProgress = await startSessionFromSchedule('sched-wk3-mon', {
      sessionDate: '2026-12-21',
    });
    const inProgressBench = cloudStore
      .getSnapshot()
      .exerciseLogs.find(
        (l) => l.sessionId === inProgress.id && l.exerciseName === 'Dumbbell Bench Press'
      )!;
    await updateExerciseLog(inProgressBench.id, {
      workingWeightKg: 99,
      notes: 'Interrupted workout',
    });

    // Start a subsequent session on 2026-12-24
    const nextSess = await startSessionFromSchedule('sched-wk3-thu', {
      sessionDate: '2026-12-24',
    });

    const targetComp = await getPreviousCompletedExerciseTarget(
      'Dumbbell Bench Press',
      nextSess.sessionDate,
      nextSess.id
    );
    expect(targetComp?.sessionId).toBe('sess-w1-wk2-thu');
    expect(targetComp?.workingWeightKg).toBe(5);
    expect(targetComp?.nextSessionProgression).toEqual({ action: 'increase_weight', value: 1 });

    render(
      <MemoryRouter initialEntries={[`/session/${nextSess.id}`]}>
        <UndoProvider>
          <Routes>
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </UndoProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      const targets = screen.getAllByText(/Today's Weight Target:/i);
      expect(targets.some((el) => el.textContent?.includes('6 kg'))).toBe(true);
      expect(targets.some((el) => el.textContent?.includes('99 kg'))).toBe(false);
    });
  });

  it('allows adding, reordering, replacing, and editing exercises in a newly created blank week and prevents empty workouts', async () => {
    const user = userEvent.setup();
    const blankWeek = await createBlankWeek({
      name: 'Week 4',
      description: 'Custom test week',
      startDate: '2026-12-28',
    });

    let closed = false;
    render(
      <SessionModal
        open
        weekNumber={blankWeek.weekNumber}
        editing={null}
        defaultDate="2026-12-28"
        onClose={() => {
          closed = true;
        }}
      />
    );

    await user.type(screen.getByPlaceholderText(/Upper Power/i), 'Custom Push Day');

    // Attempt to save with 0 exercises -> must show validation error and stay open
    await user.click(screen.getByRole('button', { name: 'Add Workout' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Add at least one exercise/i);
    expect(closed).toBe(false);

    // Add a custom exercise
    await user.type(screen.getByLabelText('Custom exercise name'), 'Incline Dumbbell Fly');
    await user.clear(screen.getByLabelText('New exercise sets'));
    await user.type(screen.getByLabelText('New exercise sets'), '4');
    await user.clear(screen.getByLabelText('New exercise reps'));
    await user.type(screen.getByLabelText('New exercise reps'), '10-12');
    await user.click(screen.getByRole('button', { name: /Add Exercise to Workout/i }));

    // Add a second custom exercise and move it up
    await user.type(screen.getByLabelText('Custom exercise name'), 'Weighted Dips');
    await user.click(screen.getByRole('button', { name: /Add Exercise to Workout/i }));
    await user.click(screen.getByLabelText('Move Weighted Dips up'));

    // Edit prescription on Weighted Dips
    await user.clear(screen.getByLabelText('Weighted Dips reps'));
    await user.type(screen.getByLabelText('Weighted Dips reps'), '6-8');

    await user.click(screen.getByRole('button', { name: 'Add Workout' }));
    await waitFor(() => expect(closed).toBe(true));

    const createdSched = cloudStore
      .getSnapshot()
      .scheduledWorkouts.find(
        (s) => s.weekNumber === blankWeek.weekNumber && s.title === 'Custom Push Day'
      );
    expect(createdSched).toBeDefined();
    expect(createdSched!.customExercises?.map((e) => [e.orderIndex, e.name, e.targetRepsDisplay])).toEqual([
      [1, 'Weighted Dips', '6-8'],
      [2, 'Incline Dumbbell Fly', '10-12'],
    ]);

    // Start a session from that customized workout and verify exercises carry over
    const sess = await startSessionFromSchedule(createdSched!.id);
    const sessLogs = cloudStore
      .getSnapshot()
      .exerciseLogs.filter((l) => l.sessionId === sess.id)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    expect(sessLogs.map((l) => [l.orderIndex, l.exerciseName, l.targetRepsDisplay])).toEqual([
      [1, 'Weighted Dips', '6-8'],
      [2, 'Incline Dumbbell Fly', '10-12'],
    ]);
  });

  it('supports creating, updating, duplicating, applying, and safely deleting workout templates', async () => {
    // Default template is protected
    const defaultTpl = cloudStore.getSnapshot().programmeTemplates.find((t) => t.isDefault)!;
    const delDefault = await deleteProgrammeTemplate(defaultTpl.id);
    expect(delDefault.deleted).toBe(false);
    await expect(updateProgrammeTemplate(defaultTpl.id, { name: 'Hack' })).rejects.toThrow(/protected/i);

    // Create custom template
    const created = await createProgrammeTemplate({
      name: 'Upper / Lower Split',
      description: 'Custom reusable template',
      days: [
        {
          dayOfWeek: 1,
          dayName: 'Monday',
          templateCode: 'CUSTOM',
          title: 'Upper Body A',
          focusLabel: 'Chest & Back',
          category: 'Upper',
          isRecoveryDay: false,
          isPreMatch: false,
          exercises: [
            {
              exerciseId: 'ex-custom-1',
              orderIndex: 1,
              name: 'Barbell Row',
              targetSets: 4,
              targetSetsDisplay: '4',
              targetRepsDisplay: '6-8',
              restLabel: '120 sec',
              category: 'Back',
              measurementType: 'weight_reps',
            },
          ],
        },
      ],
    });

    // Update template
    const updated = await updateProgrammeTemplate(created.id, {
      name: 'Upper / Lower v2',
      days: created.days,
    });
    expect(updated.name).toBe('Upper / Lower v2');

    // Duplicate template
    const copy = await duplicateProgrammeTemplate(created.id, 'Upper / Lower Copy');
    expect(copy.id).not.toBe(created.id);
    expect(copy.isDefault).toBe(false);
    expect(copy.days[0].exercises[0].name).toBe('Barbell Row');

    // Apply template to a new week
    const { week, scheduled } = await createWeekFromTemplate(copy.id, {
      name: 'Week 5',
      description: 'From template',
      startDate: '2027-01-04',
    });
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].weekNumber).toBe(week.weekNumber);
    expect(scheduled[0].customExercises?.[0].name).toBe('Barbell Row');

    // Delete copy safely
    const delCopy = await deleteProgrammeTemplate(copy.id);
    expect(delCopy.deleted).toBe(true);
    expect(
      cloudStore.getSnapshot().programmeTemplates.find((t) => t.id === copy.id)
    ).toBeUndefined();

    // ProgrammePage renders Template Management actions
    render(
      <MemoryRouter>
        <UndoProvider>
          <ProgrammePage />
        </UndoProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Upper / Lower v2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New Template/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Duplicate/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Use in New Week/i }).length).toBeGreaterThan(0);
  });

  it('preserves progression continuity by exerciseId on rename, isolates duplicate custom names, and falls back to name for legacy logs', async () => {
    const snap = cloudStore.getSnapshot();
    const wk2ThuBench = snap.exerciseLogs.find(
      (l) => l.sessionId === 'sess-w1-wk2-thu' && l.exerciseName === 'Dumbbell Bench Press'
    )!;
    const stableId = 'ex-stable-press-1';
    const distinctId = 'ex-distinct-press-2';
    const legacyLog = {
      ...wk2ThuBench,
      id: 'log-legacy-no-id',
      sessionId: 'sess-w1-wk1-mon',
      exerciseId: '',
      exerciseName: 'Legacy Cable Fly',
      workingWeightKg: 10,
      nextSessionTarget: 'Increase to 12 kg',
      nextSessionProgression: null,
    };

    cloudStore.hydrateFromPayload({
      ...snap,
      sessions: snap.workoutSessions,
      exerciseLogs: [
        ...snap.exerciseLogs.map((l) =>
          l.id === wk2ThuBench.id
            ? {
                ...l,
                exerciseId: stableId,
                exerciseName: 'Flat DB Press',
                workingWeightKg: 15,
                nextSessionProgression: { action: 'increase_weight' as const, value: 2.5 },
              }
            : l
        ),
        legacyLog,
      ],
    });

    // 1. Renamed exercise with same exerciseId matches!
    const renamedMatch = await getPreviousCompletedExerciseTarget(
      'Incline DB Press (Renamed)',
      '2026-12-21',
      'sess-new',
      stableId
    );
    expect(renamedMatch?.workingWeightKg).toBe(15);
    expect(renamedMatch?.nextSessionProgression).toEqual({ action: 'increase_weight', value: 2.5 });

    // 2. Different custom exerciseId with IDENTICAL name does NOT share history!
    const distinctMiss = await getPreviousCompletedExerciseTarget(
      'Flat DB Press',
      '2026-12-21',
      'sess-new',
      distinctId
    );
    expect(distinctMiss).toBeNull();

    // 3. Legacy log without exerciseId falls back to name match safely
    const legacyMatch = await getPreviousCompletedExerciseTarget(
      'Legacy Cable Fly',
      '2026-12-21',
      'sess-new',
      'ex-new-id'
    );
    expect(legacyMatch?.sessionId).toBe('sess-w1-wk1-mon');
    expect(legacyMatch?.nextSessionTarget).toBe('Increase to 12 kg');
  });

  it('selects previous completed session deterministically using session id tie-breaker when date and timestamp match', async () => {
    const snap = cloudStore.getSnapshot();
    const sharedDate = '2026-12-20';
    const sharedTime = '2026-12-20T10:00:00.000Z';

    const sessA = {
      ...snap.workoutSessions[0],
      id: 'sess-tie-a',
      sessionDate: sharedDate,
      completedAt: sharedTime,
      updatedAt: sharedTime,
      status: 'completed' as const,
    };
    const sessB = {
      ...snap.workoutSessions[0],
      id: 'sess-tie-b',
      sessionDate: sharedDate,
      completedAt: sharedTime,
      updatedAt: sharedTime,
      status: 'completed' as const,
    };
    const logA = {
      ...snap.exerciseLogs[0],
      id: 'log-tie-a',
      sessionId: 'sess-tie-a',
      exerciseId: 'ex-tie-1',
      exerciseName: 'Tie Break Press',
      workingWeightKg: 10,
      nextSessionTarget: 'Same weight',
      nextSessionProgression: { action: 'keep_same_weight' as const },
    };
    const logB = {
      ...snap.exerciseLogs[0],
      id: 'log-tie-b',
      sessionId: 'sess-tie-b',
      exerciseId: 'ex-tie-1',
      exerciseName: 'Tie Break Press',
      workingWeightKg: 20,
      nextSessionTarget: 'Set to 22.5 kg',
      nextSessionProgression: { action: 'set_specific_weight' as const, value: 22.5 },
    };

    // Order 1: [sessA, sessB]
    cloudStore.hydrateFromPayload({
      ...snap,
      sessions: [sessA, sessB],
      exerciseLogs: [logA, logB],
    });
    const pick1 = await getPreviousCompletedExerciseTarget(
      'Tie Break Press',
      '2026-12-21',
      'sess-next',
      'ex-tie-1'
    );

    // Order 2: [sessB, sessA] (reversed input order)
    cloudStore.hydrateFromPayload({
      ...snap,
      sessions: [sessB, sessA],
      exerciseLogs: [logB, logA],
    });
    const pick2 = await getPreviousCompletedExerciseTarget(
      'Tie Break Press',
      '2026-12-21',
      'sess-next',
      'ex-tie-1'
    );

    expect(pick1?.sessionId).toBe('sess-tie-b');
    expect(pick2?.sessionId).toBe('sess-tie-b');
  });
});

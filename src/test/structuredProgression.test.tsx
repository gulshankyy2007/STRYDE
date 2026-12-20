import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoProvider } from '../components/ui/UndoProvider';
import { WorkoutSessionPage } from '../pages/WorkoutSessionPage';
import { cloudStore } from '../services/cloudStore';
import {
  calculateNextWeightTarget,
  completeSession,
  formatProgressionSummary,
  resolveTodayWeightTarget,
  startSessionFromSchedule,
  updateExerciseLog,
} from '../services/workoutRepository';
import { seedCloudStoreForTest } from './testSeedHelper';

describe('Structured Next Session Progression', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    seedCloudStoreForTest();
  });

  it('calculates all five progression actions accurately including decimals and clamping', () => {
    expect(calculateNextWeightTarget(5, { action: 'keep_same_weight' })).toBe('5 kg');
    expect(calculateNextWeightTarget(5, { action: 'increase_weight', value: 1 })).toBe('6 kg');
    expect(calculateNextWeightTarget(5, { action: 'decrease_weight', value: 1 })).toBe('4 kg');
    expect(calculateNextWeightTarget(5, { action: 'set_specific_weight', value: 7.5 })).toBe('7.5 kg');
    expect(calculateNextWeightTarget(5, { action: 'increase_reps', repsDelta: 2 })).toBe(
      '5 kg (+2 reps/set)'
    );

    // Decimal precision & zero clamping
    expect(calculateNextWeightTarget(7.5, { action: 'increase_weight', value: 1.25 })).toBe('8.75 kg');
    expect(calculateNextWeightTarget(5, { action: 'decrease_weight', value: 1.5 })).toBe('3.5 kg');
    expect(calculateNextWeightTarget(2, { action: 'decrease_weight', value: 5 })).toBe('0 kg');

    // Notes preserved
    expect(
      calculateNextWeightTarget(5, { action: 'increase_weight', value: 1, note: 'pause reps' })
    ).toBe('6 kg (pause reps)');

    // Summary strings synced cleanly
    expect(formatProgressionSummary({ action: 'keep_same_weight' })).toBe('Same weight');
    expect(formatProgressionSummary({ action: 'increase_weight', value: 1 })).toBe('Increase by 1 kg');
    expect(formatProgressionSummary({ action: 'decrease_weight', value: 1 })).toBe('Decrease by 1 kg');
    expect(formatProgressionSummary({ action: 'set_specific_weight', value: 7.5 })).toBe('Set to 7.5 kg');
    expect(formatProgressionSummary({ action: 'increase_reps', repsDelta: 2 })).toBe('Add 2 reps per set');
  });

  it('handles missing previous weights, invalid values, and legacy free-text compatibility', () => {
    // Missing previous working weight never fabricates a baseline number
    expect(calculateNextWeightTarget(null, { action: 'keep_same_weight' })).toBe('Keep same weight');
    expect(calculateNextWeightTarget(null, { action: 'increase_weight', value: 1 })).toBe(
      'Increase by 1 kg'
    );
    expect(calculateNextWeightTarget(null, { action: 'decrease_weight', value: 1 })).toBe(
      'Decrease by 1 kg'
    );
    expect(calculateNextWeightTarget(null, { action: 'set_specific_weight', value: 7.5 })).toBe('7.5 kg');
    expect(calculateNextWeightTarget(null, { action: 'increase_reps', repsDelta: 1 })).toBe('+1 rep/set');

    // Invalid numeric inputs return null
    expect(calculateNextWeightTarget(5, { action: 'increase_weight', value: 0 })).toBeNull();
    expect(calculateNextWeightTarget(5, { action: 'increase_weight', value: -2 })).toBeNull();
    expect(calculateNextWeightTarget(5, { action: 'decrease_weight', value: -1 })).toBeNull();
    expect(calculateNextWeightTarget(5, { action: 'set_specific_weight', value: -5 })).toBeNull();

    // Legacy free-text record (no nextSessionProgression) continues to resolve properly
    expect(
      resolveTodayWeightTarget({
        workingWeightKg: 5,
        nextSessionTarget: 'Increase to 6 kg',
        nextSessionProgression: null,
        sessionStatus: 'completed',
      })
    ).toBe('6 kg');

    // Structured progression takes precedence over legacy text when both exist
    expect(
      resolveTodayWeightTarget({
        workingWeightKg: 5,
        nextSessionTarget: 'Increase to 99 kg',
        nextSessionProgression: { action: 'decrease_weight', value: 1 },
        sessionStatus: 'completed',
      })
    ).toBe('4 kg');
  });

  it('carries structured progression cleanly across consecutive sessions and isolates exercises', async () => {
    const user = userEvent.setup();
    const snap = cloudStore.getSnapshot();
    const wk2ThuLogs = snap.exerciseLogs.filter((l) => l.sessionId === 'sess-w1-wk2-thu');
    const bench = wk2ThuLogs.find((l) => l.exerciseName === 'Dumbbell Bench Press')!;
    const pulldown = wk2ThuLogs.find((l) => l.exerciseName === 'Lat Pulldown (Wide Grip)')!;

    await updateExerciseLog(bench.id, {
      workingWeightKg: 5,
      nextSessionProgression: { action: 'increase_weight', value: 1 },
    });
    await updateExerciseLog(pulldown.id, {
      workingWeightKg: 20,
      nextSessionProgression: { action: 'set_specific_weight', value: 22.5 },
    });

    const wk3 = await startSessionFromSchedule('sched-wk3-mon', { sessionDate: '2026-12-21' });

    render(
      <MemoryRouter initialEntries={[`/session/${wk3.id}`]}>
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
      expect(targets.some((el) => el.textContent?.includes('22.5 kg'))).toBe(true);
    });

    // Use the structured control on Bench Press to set Decrease Weight by 0.5 kg
    const selects = screen.getAllByLabelText('Dumbbell Bench Press next session progression');
    await user.selectOptions(selects[0], 'decrease_weight');

    const decInputs = screen.getAllByLabelText('Dumbbell Bench Press decrease amount kg');
    await user.clear(decInputs[0]);
    await user.type(decInputs[0], '0.5');
    await user.tab();

    await waitFor(() => {
      const updatedBench = cloudStore
        .getSnapshot()
        .exerciseLogs.find((l) => l.sessionId === wk3.id && l.exerciseName === 'Dumbbell Bench Press');
      expect(updatedBench?.nextSessionProgression).toMatchObject({
        action: 'decrease_weight',
        value: 0.5,
      });
      // Working weight must NOT have been overwritten by progression controls
      expect(updatedBench?.workingWeightKg).toBe(5);
    });

    await completeSession(wk3.id);
  });

  it('shows an error toast when saving next session progression fails', async () => {
    const user = userEvent.setup();
    const sched = cloudStore.getSnapshot().scheduledWorkouts.find((w) => w.weekNumber === 3 && w.templateCode === 'W1')!;
    const wk3 = await startSessionFromSchedule(sched.id);

    const mutateSpy = vi
      .spyOn(cloudStore, 'mutate')
      .mockRejectedValueOnce(new Error('Schema migration 008 required'));

    render(
      <UndoProvider>
        <MemoryRouter initialEntries={[`/workout/${wk3.id}`]}>
          <Routes>
            <Route path="/workout/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </MemoryRouter>
      </UndoProvider>
    );

    const selects = await screen.findAllByLabelText('Dumbbell Bench Press next session progression');
    await user.selectOptions(selects[0], 'increase_weight');

    await waitFor(() => {
      expect(
        screen.getByText(/Could not save next session target: Schema migration 008 required/i)
      ).toBeInTheDocument();
    });

    mutateSpy.mockRestore();
  });
});

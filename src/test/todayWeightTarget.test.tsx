import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UndoProvider } from '../components/ui/UndoProvider';
import { WorkoutSessionPage } from '../pages/WorkoutSessionPage';
import { cloudStore } from '../services/cloudStore';
import {
  resolveTodayWeightTarget,
  startSessionFromSchedule,
  updateExerciseLog,
  completeSession,
} from '../services/workoutRepository';
import { seedCloudStoreForTest } from './testSeedHelper';

describe("Today's Weight Target derivation and WorkoutSessionPage display", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    seedCloudStoreForTest();
  });

  it('resolves Same weight, explicit increase/decrease, relative delta, and preserves instructions', () => {
    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Same weight',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('5 kg');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Same weight — slow eccentric',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('5 kg (slow eccentric)');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Same weight',
        workingWeightKg: null,
        sessionStatus: 'completed',
      })
    ).toBe('Same weight');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Increase to 6 kg',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('6 kg');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Decrease to 7.5 kg',
        workingWeightKg: 10,
        sessionStatus: 'completed',
      })
    ).toBe('7.5 kg');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Increase by 2.5 kg',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('7.5 kg (Increase by 2.5 kg)');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Increase to 6 kg once all sets hit 12 reps',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('6 kg (Increase to 6 kg once all sets hit 12 reps)');

    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Add 1 rep per set',
        workingWeightKg: 5,
        sessionStatus: 'completed',
      })
    ).toBe('Add 1 rep per set');
  });

  it('returns null for missing target, no previous session, or non-completed previous session', () => {
    expect(resolveTodayWeightTarget(null)).toBeNull();
    expect(resolveTodayWeightTarget(undefined)).toBeNull();
    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: '',
        workingWeightKg: 10,
        sessionStatus: 'completed',
      })
    ).toBeNull();
    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: '   ',
        workingWeightKg: 10,
        sessionStatus: 'completed',
      })
    ).toBeNull();
    expect(
      resolveTodayWeightTarget({
        nextSessionTarget: 'Increase to 12.5 kg',
        workingWeightKg: 10,
        sessionStatus: 'in_progress',
      })
    ).toBeNull();
  });

  it('displays most recent completed target below Prescribed Target and above Last Time, isolated per exercise', async () => {
    const snap = cloudStore.getSnapshot();
    const olderMonLogs = snap.exerciseLogs.filter((l) => l.sessionId === 'sess-w1-wk1-mon');
    const latestThuLogs = snap.exerciseLogs.filter((l) => l.sessionId === 'sess-w1-wk2-thu');

    const olderBench = olderMonLogs.find((l) => l.exerciseName === 'Dumbbell Bench Press')!;
    const latestBench = latestThuLogs.find((l) => l.exerciseName === 'Dumbbell Bench Press')!;
    const latestPulldown = latestThuLogs.find((l) => l.exerciseName === 'Lat Pulldown (Wide Grip)')!;

    // Set conflicting targets across older vs latest session and across different exercises
    await updateExerciseLog(olderBench.id, {
      workingWeightKg: 5,
      nextSessionTarget: 'Increase to 99 kg',
    });
    await updateExerciseLog(latestBench.id, {
      workingWeightKg: 5,
      nextSessionTarget: 'Increase to 6 kg',
    });
    await updateExerciseLog(latestPulldown.id, {
      workingWeightKg: 20,
      nextSessionTarget: 'Same weight',
    });

    // Start Week 3 Monday session and change current working weight to verify target is NOT derived from current input
    const wk3 = await startSessionFromSchedule('sched-wk3-mon', { sessionDate: '2026-12-21' });
    const wk3Bench = cloudStore
      .getSnapshot()
      .exerciseLogs.find((l) => l.sessionId === wk3.id && l.exerciseName === 'Dumbbell Bench Press')!;
    await updateExerciseLog(wk3Bench.id, { workingWeightKg: 12.5 });

    render(
      <MemoryRouter initialEntries={[`/session/${wk3.id}`]}>
        <UndoProvider>
          <Routes>
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </UndoProvider>
      </MemoryRouter>
    );

    // Wait for Today's Weight Target from the latest completed session (6 kg, NOT 99 kg and NOT current 12.5 kg)
    await waitFor(() => {
      const targetEls = screen.getAllByText(/Today's Weight Target:/i);
      expect(targetEls.length).toBeGreaterThan(0);
    });

    // Mobile card ordering: Prescribed Target -> Today's Weight Target -> Last Time
    const prescribedEl = screen.getByText(/Prescribed Target:/i);
    const todayTargets = screen.getAllByText(/Today's Weight Target:/i);
    const mobileTargetEl = todayTargets.find(
      (el) => el.compareDocumentPosition(prescribedEl) & Node.DOCUMENT_POSITION_PRECEDING
    );
    expect(mobileTargetEl).toBeTruthy();
    expect(mobileTargetEl!.textContent).toContain('6 kg');
    expect(mobileTargetEl!.textContent).not.toContain('99 kg');
    expect(mobileTargetEl!.textContent).not.toContain('12.5 kg');

    // Last Time button is still preserved below Today's Weight Target
    const lastTimeBtns = screen.getAllByRole('button', {
      name: /Last Time performance for Dumbbell Bench Press/i,
    });
    expect(lastTimeBtns.length).toBeGreaterThan(0);
    const mobileLastTime = lastTimeBtns.find(
      (btn) => btn.compareDocumentPosition(mobileTargetEl!) & Node.DOCUMENT_POSITION_PRECEDING
    );
    expect(mobileLastTime).toBeTruthy();

    // Lat Pulldown row shows its own "Same weight" resolved to 20 kg (not Bench Press's 6 kg)
    const pulldownTarget = todayTargets.find((el) => el.textContent?.includes('20 kg'));
    expect(pulldownTarget).toBeTruthy();

    // Verify no stale state mutation issues when completing session
    await completeSession(wk3.id);
    expect(cloudStore.getSnapshot().workoutSessions.find((s) => s.id === wk3.id)?.status).toBe(
      'completed'
    );
  });

  it('does not show Today\'s Weight Target when no previous completed session exists', async () => {
    render(
      <MemoryRouter initialEntries={['/session/sess-w1-wk1-mon']}>
        <UndoProvider>
          <Routes>
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </UndoProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Dumbbell Bench Press').length).toBeGreaterThan(0);
    });

    expect(screen.queryByText(/Today's Weight Target:/i)).not.toBeInTheDocument();
  });
});

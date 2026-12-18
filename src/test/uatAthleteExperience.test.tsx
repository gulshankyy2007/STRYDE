import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoProvider } from '../components/ui/UndoProvider';
import { WorkoutSessionPage } from '../pages/WorkoutSessionPage';
import { computeCalendarWeekActivity } from '../services/analyticsService';
import { cloudStore } from '../services/cloudStore';
import { startSessionFromSchedule, updateSessionDate } from '../services/workoutRepository';
import { getTodayLocalDateISO } from '../utils/calendarDate';
import { seedCloudStoreForTest } from './testSeedHelper';

describe('STRYDE UAT Athlete Experience Regression Tests', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    seedCloudStoreForTest();
  });

  it('initializes new workout sessionDate to local calendar date without UTC shift', async () => {
    // 2026-12-17T18:45:00Z is 2026-12-18T00:15:00+05:30 (already Dec 18 in Asia/Kolkata)
    const lateNightUTC = new Date(2026, 11, 18, 0, 15, 0);
    expect(getTodayLocalDateISO(lateNightUTC)).toBe('2026-12-18');

    const expectedToday = getTodayLocalDateISO(new Date());
    const session = await startSessionFromSchedule('sched-wk3-mon');
    expect(session.sessionDate).toBe(expectedToday);
  });

  it('updates session date cleanly without duplicating sessions or losing sets', async () => {
    const beforeCount = cloudStore.getSnapshot().workoutSessions.length;
    const beforeSets = cloudStore
      .getSnapshot()
      .setRecords.filter((s) => s.sessionId === 'sess-w1-wk1-mon').length;

    const updated = await updateSessionDate('sess-w1-wk1-mon', '2026-12-02');
    expect(updated.id).toBe('sess-w1-wk1-mon');
    expect(updated.sessionDate).toBe('2026-12-02');
    expect(updated.dayOfWeek).toBe(3); // Wednesday

    const afterCount = cloudStore.getSnapshot().workoutSessions.length;
    const afterSets = cloudStore
      .getSnapshot()
      .setRecords.filter((s) => s.sessionId === 'sess-w1-wk1-mon').length;

    expect(afterCount).toBe(beforeCount);
    expect(afterSets).toBe(beforeSets);
  });

  it('immediately updates displayed working weight on + / - taps, handles rapid taps, and removes rest timer', async () => {
    const user = userEvent.setup();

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

    // Rest timer must not be present
    expect(screen.queryByText('-15s')).not.toBeInTheDocument();
    expect(screen.queryByText('+15s')).not.toBeInTheDocument();

    const mobileWeightInput = screen.getByLabelText('Working weight kg') as HTMLInputElement;
    expect(mobileWeightInput.value).toBe('7.5');

    const incBtn = screen.getByRole('button', { name: /Increase working weight by 2.5 kg/i });
    const decBtn = screen.getByRole('button', { name: /Decrease working weight by 2.5 kg/i });

    // Single + tap immediately updates displayed value
    await user.click(incBtn);
    expect(mobileWeightInput.value).toBe('10');

    // Rapid repeated taps accumulate accurately (10 -> 12.5 -> 15 -> 17.5)
    await user.click(incBtn);
    await user.click(incBtn);
    await user.click(incBtn);
    expect(mobileWeightInput.value).toBe('17.5');

    // Single - tap immediately decrements (17.5 -> 15)
    await user.click(decBtn);
    expect(mobileWeightInput.value).toBe('15');

    await waitFor(() => {
      const persisted = cloudStore
        .getSnapshot()
        .exerciseLogs.find((l) => l.sessionId === 'sess-w1-wk1-mon' && l.orderIndex === 1);
      expect(persisted?.workingWeightKg).toBe(15);
    });
  });

  it('rolls back weight and shows error feedback if persistence fails', async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Simulated save failure' }),
      }))
    );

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
      expect(screen.getByLabelText('Working weight kg')).toBeInTheDocument();
    });

    const mobileWeightInput = screen.getByLabelText('Working weight kg') as HTMLInputElement;
    expect(mobileWeightInput.value).toBe('7.5');

    const incBtn = screen.getByRole('button', { name: /Increase working weight by 2.5 kg/i });
    await user.click(incBtn);

    await waitFor(() => {
      expect(mobileWeightInput.value).toBe('7.5');
      expect(screen.getByText(/Simulated save failure/i)).toBeInTheDocument();
    });
  });

  it('handles overlapping weight mutations across different exercises without cross-talk', async () => {
    const user = userEvent.setup();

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
      expect(screen.getByLabelText('Working weight kg')).toBeInTheDocument();
    });

    // Exercise #1: 7.5 -> 10
    await user.click(screen.getByRole('button', { name: /Increase working weight by 2.5 kg/i }));
    expect((screen.getByLabelText('Working weight kg') as HTMLInputElement).value).toBe('10');

    // Switch to Exercise #2 (Lat Pulldown) and increment 20 -> 22.5
    await user.click(screen.getByRole('button', { name: /#2/i }));
    expect((screen.getByLabelText('Working weight kg') as HTMLInputElement).value).toBe('20');
    await user.click(screen.getByRole('button', { name: /Increase working weight by 2.5 kg/i }));
    expect((screen.getByLabelText('Working weight kg') as HTMLInputElement).value).toBe('22.5');

    // Switch back to #1 and confirm 10 is preserved
    await user.click(screen.getByRole('button', { name: /#1/i }));
    expect((screen.getByLabelText('Working weight kg') as HTMLInputElement).value).toBe('10');

    await waitFor(() => {
      const logs = cloudStore.getSnapshot().exerciseLogs.filter((l) => l.sessionId === 'sess-w1-wk1-mon');
      expect(logs.find((l) => l.orderIndex === 1)?.workingWeightKg).toBe(10);
      expect(logs.find((l) => l.orderIndex === 2)?.workingWeightKg).toBe(22.5);
    });
  });

  it('prevents an earlier failed tap from clobbering a newer queued tap', async () => {
    const user = userEvent.setup();
    let callCount = 0;
    let rejectFirst!: (val: unknown) => void;
    const firstFetchPromise = new Promise((resolve) => {
      rejectFirst = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return firstFetchPromise;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, newVersion: callCount + 1 }),
        };
      })
    );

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
      expect(screen.getByLabelText('Working weight kg')).toBeInTheDocument();
    });

    const incBtn = screen.getByRole('button', { name: /Increase working weight by 2.5 kg/i });
    await user.click(incBtn); // tap 1 -> 10 (still in-flight)
    await user.click(incBtn); // tap 2 -> 12.5 (queued behind tap 1)

    const input = screen.getByLabelText('Working weight kg') as HTMLInputElement;
    expect(input.value).toBe('12.5');

    // Now fail tap 1 while tap 2 is queued behind it
    rejectFirst({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Transient error on first tap' }),
    });

    await waitFor(() => {
      const persisted = cloudStore
        .getSnapshot()
        .exerciseLogs.find((l) => l.sessionId === 'sess-w1-wk1-mon' && l.orderIndex === 1);
      expect(persisted?.workingWeightKg).toBe(12.5);
    });
    expect(input.value).toBe('12.5');
  });

  it('does not duplicate sessions when starting an already-started scheduled workout and updates calendar on date change', async () => {
    const first = await startSessionFromSchedule('sched-wk3-mon');
    const countAfterFirst = cloudStore.getSnapshot().workoutSessions.length;
    const second = await startSessionFromSchedule('sched-wk3-mon');
    expect(second.id).toBe(first.id);
    expect(cloudStore.getSnapshot().workoutSessions.length).toBe(countAfterFirst);

    // Move a completed session to a different calendar week and verify calendar activity follows sessionDate
    await updateSessionDate('sess-w1-wk1-mon', '2026-12-28');
    const snap = cloudStore.getSnapshot();
    const cal = computeCalendarWeekActivity(
      snap.scheduledWorkouts,
      snap.workoutSessions,
      snap.exerciseLogs,
      snap.setRecords
    );
    const dec28Week = cal.find((w) => w.startDate === '2026-12-28');
    expect(dec28Week).toBeDefined();
    expect(dec28Week!.completedWorkouts).toBeGreaterThanOrEqual(1);
  });
});

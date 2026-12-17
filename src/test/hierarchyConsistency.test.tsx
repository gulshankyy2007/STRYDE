import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DashboardPage } from '../pages/DashboardPage';
import { HistoryAnalyticsPage } from '../pages/HistoryAnalyticsPage';
import {
  computeCalendarWeekActivity,
  computeDashboardMetrics,
  computeMicrocycleAnalyticsSeries,
  computePhaseAnalyticsSeries,
  exportWorkoutsToCSV,
} from '../services/analyticsService';
import { cloudStore } from '../services/cloudStore';
import type {
  ExerciseLog,
  ScheduledWorkout,
  SetRecord,
  WorkoutSession,
  WorkoutWeek,
} from '../types/workout';
import { seedCloudStoreForTest } from './testSeedHelper';

describe('STRYDE Training Phase -> Training Microcycle -> Calendar Week -> Session hierarchy', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(async () => {
    seedCloudStoreForTest();
  });

  it('keeps Training Phase, Training Microcycle, and Calendar Week analytics distinct and accurate', () => {
    const weeks: WorkoutWeek[] = [
      {
        id: 'w1',
        userId: 'u1',
        planId: 'p1',
        weekNumber: 1,
        name: 'Microcycle 1 — Foundation Block',
        phaseName: 'Foundation Block',
        description: '',
        startDate: '2026-11-23',
        endDate: '2026-12-03',
        status: 'active',
        version: 1,
        createdAt: '2026-11-23T00:00:00.000Z',
        updatedAt: '2026-11-23T00:00:00.000Z',
      },
      {
        id: 'w2',
        userId: 'u1',
        planId: 'p1',
        weekNumber: 2,
        name: 'Microcycle 2 — Foundation Block',
        phaseName: 'Foundation Block',
        description: '',
        startDate: '2026-12-04',
        endDate: '2026-12-10',
        status: 'active',
        version: 1,
        createdAt: '2026-12-04T00:00:00.000Z',
        updatedAt: '2026-12-04T00:00:00.000Z',
      },
    ];

    // Microcycle 1 spans two calendar weeks (Nov 23-29 and Nov 30-Dec 6).
    // Calendar week Nov 30-Dec 6 contains both Microcycle 1 (Dec 3) and Microcycle 2 (Dec 4).
    const scheduled: ScheduledWorkout[] = [
      {
        id: 'sw1',
        userId: 'u1',
        planId: 'p1',
        weekNumber: 1,
        dayOfWeek: 1,
        dayName: 'Monday',
        scheduledDate: '2026-11-23',
        templateId: 't1',
        templateCode: 'W1',
        title: 'Upper A',
        focusLabel: 'Chest & Back',
        isRecoveryDay: false,
        isPreMatch: false,
        status: 'completed',
        sessionId: 's1',
        updatedAt: '2026-11-23T09:00:00.000Z',
        version: 1,
      },
      {
        id: 'sw2',
        userId: 'u1',
        planId: 'p1',
        weekNumber: 1,
        dayOfWeek: 4,
        dayName: 'Thursday',
        scheduledDate: '2026-12-03',
        templateId: 't1',
        templateCode: 'W1',
        title: 'Upper B',
        focusLabel: 'Chest & Back',
        isRecoveryDay: false,
        isPreMatch: false,
        status: 'completed',
        sessionId: 's2',
        updatedAt: '2026-12-03T09:00:00.000Z',
        version: 1,
      },
      {
        id: 'sw3',
        userId: 'u1',
        planId: 'p1',
        weekNumber: 2,
        dayOfWeek: 5,
        dayName: 'Friday',
        scheduledDate: '2026-12-04',
        templateId: 't1',
        templateCode: 'W2',
        title: 'Lower A',
        focusLabel: 'Legs & Core',
        isRecoveryDay: false,
        isPreMatch: false,
        status: 'pending',
        sessionId: 's3',
        updatedAt: '2026-12-04T09:00:00.000Z',
        version: 1,
      },
    ];

    const sessions: WorkoutSession[] = [
      {
        id: 's1',
        userId: 'u1',
        scheduledWorkoutId: 'sw1',
        weekNumber: 1,
        dayOfWeek: 1,
        templateId: 't1',
        templateCode: 'W1',
        title: 'Upper A',
        sessionSubtitle: 'Microcycle 1 — Monday',
        sessionDate: '2026-11-23',
        status: 'completed',
        isPreMatch: false,
        prescribedSnapshot: [],
        startedAt: '2026-11-23T08:00:00.000Z',
        completedAt: '2026-11-23T09:00:00.000Z',
        updatedAt: '2026-11-23T09:00:00.000Z',
        version: 1,
        syncStatus: 'synced',
      },
      {
        id: 's2',
        userId: 'u1',
        scheduledWorkoutId: 'sw2',
        weekNumber: 1,
        dayOfWeek: 4,
        templateId: 't1',
        templateCode: 'W1',
        title: 'Upper B',
        sessionSubtitle: 'Microcycle 1 — Thursday',
        sessionDate: '2026-12-03',
        status: 'completed',
        isPreMatch: false,
        prescribedSnapshot: [],
        startedAt: '2026-12-03T08:00:00.000Z',
        completedAt: '2026-12-03T09:00:00.000Z',
        updatedAt: '2026-12-03T09:00:00.000Z',
        version: 1,
        syncStatus: 'synced',
      },
    ];

    const logs: ExerciseLog[] = [
      {
        id: 'l1',
        sessionId: 's1',
        userId: 'u1',
        exerciseId: 'ex1',
        exerciseName: 'Bench Press',
        category: 'Chest',
        orderIndex: 0,
        targetSets: 2,
        targetSetsDisplay: '2',
        targetRepsDisplay: '8',
        restLabel: '90 sec',
        measurementType: 'weight_reps',
        warmupWeightKg: null,
        workingWeightKg: 60,
        notes: '',
        nextSessionTarget: '',
        completed: true,
        updatedAt: '2026-11-23T09:00:00.000Z',
        version: 1,
      },
      {
        id: 'l2',
        sessionId: 's2',
        userId: 'u1',
        exerciseId: 'ex1',
        exerciseName: 'Bench Press',
        category: 'Chest',
        orderIndex: 0,
        targetSets: 2,
        targetSetsDisplay: '2',
        targetRepsDisplay: '8',
        restLabel: '90 sec',
        measurementType: 'weight_reps',
        warmupWeightKg: null,
        workingWeightKg: 65,
        notes: '',
        nextSessionTarget: '',
        completed: true,
        updatedAt: '2026-12-03T09:00:00.000Z',
        version: 1,
      },
    ];

    const sets: SetRecord[] = [
      {
        id: 'sr1',
        userId: 'u1',
        sessionId: 's1',
        exerciseLogId: 'l1',
        setNumber: 1,
        setType: 'prescribed',
        weightKg: 60,
        reps: 8,
        rawValue: '8',
        isCompleted: true,
        status: 'completed',
        updatedAt: '2026-11-23T09:00:00.000Z',
      },
      {
        id: 'sr2',
        userId: 'u1',
        sessionId: 's2',
        exerciseLogId: 'l2',
        setNumber: 1,
        setType: 'prescribed',
        weightKg: 65,
        reps: 10,
        rawValue: '10',
        isCompleted: true,
        status: 'completed',
        updatedAt: '2026-12-03T09:00:00.000Z',
      },
    ];

    const microSeries = computeMicrocycleAnalyticsSeries(scheduled, sessions, logs, sets, weeks);
    expect(
      microSeries.map((m) => [m.weekNumber, m.microcycleLabel, m.phaseName, m.volumeKg, m.completedWorkouts])
    ).toEqual([
      [1, 'Microcycle 1', 'Foundation Block', 1130, 2],
      [2, 'Microcycle 2', 'Foundation Block', 0, 0],
    ]);

    const phaseSeries = computePhaseAnalyticsSeries(scheduled, sessions, logs, sets, weeks);
    expect(phaseSeries).toEqual([
      {
        phaseName: 'Foundation Block',
        microcycleCount: 2,
        completedWorkouts: 2,
        totalWorkouts: 3,
        completionPct: 67,
        volumeKg: 1130,
        completedSets: 2,
      },
    ]);

    const calWeeks = computeCalendarWeekActivity(scheduled, sessions, logs, sets);
    expect(calWeeks).toEqual([
      {
        startDate: '2026-11-23',
        endDate: '2026-11-29',
        label: '2026-11-23 → 2026-11-29',
        scheduledWorkouts: 1,
        completedWorkouts: 1,
        volumeKg: 480,
        completedSets: 1,
      },
      {
        startDate: '2026-11-30',
        endDate: '2026-12-06',
        label: '2026-11-30 → 2026-12-06',
        scheduledWorkouts: 2,
        completedWorkouts: 1,
        volumeKg: 650,
        completedSets: 1,
      },
    ]);

    const csv = exportWorkoutsToCSV(sessions, logs, sets, weeks);
    expect(csv).toContain('Session Date,Training Phase,Training Microcycle,Session Title');
    expect(csv).toContain('2026-11-23,Foundation Block,Microcycle 1,Upper A');
    expect(csv).toContain('2026-12-03,Foundation Block,Microcycle 1,Upper B');
  });

  it('DashboardPage displays active Training Phase and Microcycle completion consistently', async () => {
    const snap = cloudStore.getSnapshot();
    const metrics = computeDashboardMetrics(
      snap.workoutSessions,
      snap.exerciseLogs,
      snap.setRecords,
      snap.scheduledWorkouts
    );

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Microcycle 3 Completion/i)).toBeInTheDocument();
    });

    expect(screen.getAllByText(/Continuation Block/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Phase:\s*Continuation Block/i)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${metrics.completedSessionsCount} sessions`))).toBeInTheDocument();
  });

  it('HistoryAnalyticsPage filters by Training Phase and Microcycle and renders Calendar Weeks', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HistoryAnalyticsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Volume by Microcycle')).toBeInTheDocument();
    });

    expect(screen.getByText('Working Sets by Microcycle')).toBeInTheDocument();
    expect(screen.getByText('Phase Progress')).toBeInTheDocument();
    expect(screen.getByText('Calendar Week Activity')).toBeInTheDocument();

    const phaseSelect = screen.getByLabelText('Filter by training phase');
    await user.selectOptions(phaseSelect, 'Foundation Block');
    expect((phaseSelect as HTMLSelectElement).value).toBe('Foundation Block');

    const microcycleSelect = screen.getByLabelText('Filter by microcycle');
    await user.selectOptions(microcycleSelect, '1');
    expect((microcycleSelect as HTMLSelectElement).value).toBe('1');

    await user.click(screen.getByRole('button', { name: /Calendar/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/Calendar Week:/i).length).toBeGreaterThan(0);
    });
  });
});

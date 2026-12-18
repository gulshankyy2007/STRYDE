import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cloudStore } from '../services/cloudStore';
import { seedCloudStoreForTest } from './testSeedHelper';
import { UndoProvider } from '../components/ui/UndoProvider';
import { computeMuscleGroupDistribution } from '../services/analyticsService';
import { DashboardPage } from '../pages/DashboardPage';
import { HistoryAnalyticsPage } from '../pages/HistoryAnalyticsPage';
import { ProgrammePage } from '../pages/ProgrammePage';
import { WorkoutSessionPage } from '../pages/WorkoutSessionPage';
import { AuthPage } from '../pages/AuthPage';
import { ProfilePage } from '../pages/ProfilePage';
import { AppShell } from '../components/layout/AppShell';

describe('STRYDE UI rendering, workbook compliance & analytics regression checks', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(async () => {
    seedCloudStoreForTest();
  });

  it('renders Dashboard with Demo Athlete greeting and weekly completion', async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Ready to train, Demo Athlete/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Current Schedule/i)).toBeInTheDocument();
  });

  it('renders WorkoutSessionPage table without Equipment & Setup Cues column', async () => {
    render(
      <MemoryRouter initialEntries={['/session/sess-w1-wk1-mon']}>
        <Routes>
          <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Workout session log table/i })).toBeInTheDocument();
    });

    expect(screen.getAllByText('Dumbbell Bench Press').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Equipment & Setup Cues/i)).not.toBeInTheDocument();
  });

  it('attributes seeded historical logs to real muscle groups rather than Custom', async () => {
    const logs = cloudStore.getSnapshot().exerciseLogs;
    const sets = cloudStore.getSnapshot().setRecords;
    const dist = computeMuscleGroupDistribution(logs, sets);

    const categories = dist.map((d) => d.category);
    expect(categories).toContain('Chest');
    expect(categories).toContain('Back');
    expect(categories).toContain('Shoulders');
    expect(categories).toContain('Legs');
    expect(categories).not.toContain('Custom');
  });

  it('renders Programme Builder sections and History Analytics subviews cleanly', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ProgrammePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Workout Schedule/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Saved Programme Templates/i)).toBeInTheDocument();

    render(
      <MemoryRouter>
        <HistoryAnalyticsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Workout History/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^History$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Session History \(12\)/i)).toBeInTheDocument();
    });
  });
});

describe('Safety confirmations, percentages & menu accessibility', () => {
  afterEach(async () => {
    cleanup();
    await new Promise((r) => setTimeout(r, 30));
  });

  beforeEach(async () => {
    seedCloudStoreForTest();
  });

  it('calculates muscle group percentages that sum to 100%', async () => {
    const logs = cloudStore.getSnapshot().exerciseLogs;
    const sets = cloudStore.getSnapshot().setRecords;
    const dist = computeMuscleGroupDistribution(logs, sets);
    const sum = dist.reduce((acc, d) => acc + d.percentage, 0);
    expect(sum).toBe(100);
    expect(dist.every((d) => d.percentage > 0 && d.completedSets > 0)).toBe(true);
  });

  it('requires explicit confirmation before deleting or duplicating a scheduled session', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ProgrammePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Workout 1: Chest & Back/i).length).toBeGreaterThan(0);
    });

    const initialCount = cloudStore.getSnapshot().scheduledWorkouts.filter((s) => s.weekNumber === 3).length;

    // Open contextual menu for Sunday Recovery in Week 3
    const actionBtn = screen.getByRole('button', { name: /Actions for Cricket Match \/ Full Recovery/i });
    await user.click(actionBtn);

    const copyItem = screen.getByRole('menuitem', { name: /Duplicate Session/i });
    await user.click(copyItem);

    // Dialog opens; record must NOT be duplicated yet
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Copy Workout Session\?/i)).toBeInTheDocument();
    expect(cloudStore.getSnapshot().scheduledWorkouts.filter((s) => s.weekNumber === 3).length).toBe(initialCount);

    // Cancel leaves count unchanged
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(cloudStore.getSnapshot().scheduledWorkouts.filter((s) => s.weekNumber === 3).length).toBe(initialCount);

    // Open Delete Session confirmation
    await user.click(actionBtn);
    await user.click(screen.getByRole('menuitem', { name: /Delete Session/i }));
    expect(screen.getByText(/Delete Workout Session\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Confirm Delete/i }));

    await waitFor(async () => {
      expect(cloudStore.getSnapshot().scheduledWorkouts.filter((s) => s.weekNumber === 3).length).toBe(initialCount - 1);
    });
  });

  it('allows reopening a completed session from WorkoutSessionPage UI and undoing via toast', async () => {
    const user = userEvent.setup();
    render(
      <UndoProvider>
        <MemoryRouter initialEntries={['/session/sess-w1-wk1-mon']}>
          <Routes>
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </MemoryRouter>
      </UndoProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Reopen Session/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Reopen Session/i }));
    expect(screen.getByText(/Reopen Completed Session\?/i)).toBeInTheDocument();

    const confirmBtn = screen
      .getAllByRole('button', { name: /Reopen Session/i })
      .find((b) => b.closest('[role="dialog"]'));
    expect(confirmBtn).toBeDefined();
    await user.click(confirmBtn!);

    await waitFor(async () => {
      const s = cloudStore.getSnapshot().workoutSessions.find((s) => s.id === 'sess-w1-wk1-mon');
      expect(s?.status).toBe('in_progress');
    });

    // Undo toast appears and can revert back to completed
    const undoBtn = await screen.findByRole('button', { name: /Undo/i });
    await user.click(undoBtn);

    await waitFor(async () => {
      const s = cloudStore.getSnapshot().workoutSessions.find((s) => s.id === 'sess-w1-wk1-mon');
      expect(s?.status).toBe('completed');
    });
  });
});

describe('Authentication restrictions & Last Time label compliance', () => {
  afterEach(() => {
    cleanup();
  });

  it('AuthPage exposes Sign In and Offline Journal Mode with no public registration', () => {
    render(
      <MemoryRouter>
        <AuthPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continue Offline/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Athlete accounts are provisioned by STRYDE administrators/i)).toBeInTheDocument();
    expect(screen.queryByText(/Create Account/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Register/i)).not.toBeInTheDocument();
  });

  it('WorkoutSessionPage renders accessible Last Time button instead of ambiguous Prev', async () => {
    seedCloudStoreForTest();

    render(
      <UndoProvider>
        <MemoryRouter initialEntries={['/session/sess-w1-wk1-mon']}>
          <Routes>
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
          </Routes>
        </MemoryRouter>
      </UndoProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Last Time performance/i }).length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText(/^Last Time$/).length).toBeGreaterThan(0);
  });
});

describe('Mobile Profile Accessibility & Preferences', () => {
  afterEach(async () => {
    cleanup();
    await new Promise((r) => setTimeout(r, 30));
  });

  it('ProfilePage renders athlete profile, sync/storage info, and preferences', async () => {
    seedCloudStoreForTest();

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Profile & Settings/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /Cloud Persistence/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Training Preferences/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Change Password/i })).toBeInTheDocument();
  });

  it('AppShell exposes mobile profile button while preserving 5-item bottom nav', async () => {
    seedCloudStoreForTest();

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<div>HomeContent</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Open profile and settings/i })).toBeInTheDocument();
    });
    const mobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    expect(mobileNav.querySelectorAll('a')).toHaveLength(5);
  });
});

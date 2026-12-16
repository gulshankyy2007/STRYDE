import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { cloudStore } from '../services/cloudStore';
import { App } from '../App';

function mockSession(user: {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'athlete';
  hasAthleteAccess: boolean;
  roleContext: 'admin' | 'athlete';
}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/.netlify/functions/auth-me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            roleContext: user.roleContext,
            user,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/.netlify/functions/sessions')) {
        return new Response(
          JSON.stringify({
            workoutPlans: [],
            workoutTemplates: [],
            workoutWeeks: [],
            programmeTemplates: [],
            exerciseLibrary: [],
            scheduledWorkouts: [],
            sessions: [],
            exerciseLogs: [],
            setRecords: [],
            sessionNotes: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true, users: [], events: [], athletes: [], failures: [], accounts: { totalAthletes: 1, activeAthletes: 1, deactivatedAthletes: 0, pendingInvitations: 0 }, sync: { successfulSyncs: 0, pendingOperations: 0, failedOperations: 0 }, status: { api: 'healthy', database: 'healthy', syncService: 'healthy', latestBackup: null }, recentActivity: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
}

describe('Role-Based Navigation & Admin Console UI (Cloud-Only)', () => {
  beforeEach(() => {
    cloudStore.clear();
    vi.unstubAllGlobals();
  });

  it('1. Administrator receives the dedicated Admin Console without athlete navigation', async () => {
    mockSession({
      id: 'admin-1',
      name: 'STRYDE Admin',
      email: 'admin@stryde.fit',
      role: 'admin',
      hasAthleteAccess: false,
      roleContext: 'admin',
    });
    window.history.pushState({}, '', '/admin');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Platform Overview/i)).toBeInTheDocument();
    });

    expect(screen.getAllByText('Admin Console').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Overview').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Athlete Accounts').length).toBeGreaterThan(0);
    expect(screen.getAllByText('System Health').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Account').length).toBeGreaterThan(0);

    expect(screen.queryByText('Activity & Audit Logs')).not.toBeInTheDocument();
    expect(screen.queryByText('Operations Monitor')).not.toBeInTheDocument();
    expect(screen.queryByText('Maintenance & Settings')).not.toBeInTheDocument();

    expect(screen.queryByText('Programme')).not.toBeInTheDocument();
    expect(screen.queryByText('Workout')).not.toBeInTheDocument();
    expect(screen.queryByText('Library')).not.toBeInTheDocument();
    expect(screen.queryByText(/Switch to Athlete View/i)).not.toBeInTheDocument();
  });

  it('2. Administrator without athlete access is redirected from / to /admin', async () => {
    mockSession({
      id: 'admin-2',
      name: 'STRYDE Admin',
      email: 'admin@stryde.fit',
      role: 'admin',
      hasAthleteAccess: false,
      roleContext: 'admin',
    });
    window.history.pushState({}, '', '/');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Platform Overview/i)).toBeInTheDocument();
    });
  });

  it('3. Athlete receives the athlete app and is redirected from /admin to /', async () => {
    mockSession({
      id: 'user-athlete-demo',
      name: 'Demo Athlete',
      email: 'athlete.demo@stryde.test',
      role: 'athlete',
      hasAthleteAccess: true,
      roleContext: 'athlete',
    });
    window.history.pushState({}, '', '/admin');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Ready to train/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Platform Overview/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Switch to Admin Console/i)).not.toBeInTheDocument();
  });

  it('4. Dual-role administrator sees Switch to Athlete View option', async () => {
    mockSession({
      id: 'admin-dual',
      name: 'Dual Admin',
      email: 'dual@stryde.fit',
      role: 'admin',
      hasAthleteAccess: true,
      roleContext: 'admin',
    });
    window.history.pushState({}, '', '/admin');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Switch to Athlete View/i })).toBeInTheDocument();
    });
  });
});

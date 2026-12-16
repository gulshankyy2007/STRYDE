import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { checkServerSession, type AccessMode } from './services/authSession';
import { cloudStore } from './services/cloudStore';
import { AppShell } from './components/layout/AppShell';
import { AdminShell } from './components/layout/AdminShell';
import { DashboardPage } from './pages/DashboardPage';
import { ProgrammePage } from './pages/ProgrammePage';
import { WorkoutSessionPage } from './pages/WorkoutSessionPage';
import { HistoryAnalyticsPage } from './pages/HistoryAnalyticsPage';
import { LibraryPage } from './pages/LibraryPage';
import { AuthPage } from './pages/AuthPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { ProfilePage } from './pages/ProfilePage';
import { MyAccountPage } from './pages/MyAccountPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminAccountsPage } from './pages/admin/AdminAccountsPage';
import { AdminHealthPage } from './pages/admin/AdminHealthPage';
import { UndoProvider } from './components/ui/UndoProvider';

interface AuthRoutingState {
  accessMode: AccessMode;
  role: 'admin' | 'athlete';
  hasAthleteAccess: boolean;
  roleContext: 'admin' | 'athlete';
}

function AthleteAppGuard({ state }: { state: AuthRoutingState }) {
  if (state.accessMode !== 'authenticated_cloud') {
    return <Navigate to="/auth" replace />;
  }
  if (state.role === 'admin' && (!state.hasAthleteAccess || state.roleContext === 'admin')) {
    return <Navigate to="/admin" replace />;
  }
  return <AppShell />;
}

function AdminAppGuard({ state }: { state: AuthRoutingState }) {
  if (state.accessMode !== 'authenticated_cloud') {
    return <Navigate to="/auth" replace />;
  }
  if (state.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <AdminShell />;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [authState, setAuthState] = useState<AuthRoutingState>({
    accessMode: 'guest_unauthenticated',
    role: 'athlete',
    hasAthleteAccess: false,
    roleContext: 'athlete',
  });

  const resolveAuth = useCallback(async () => {
    try {
      cloudStore.initConnectivityListeners();
      const serverCheck = await checkServerSession();

      if (serverCheck.authenticated && serverCheck.user) {
        const user = serverCheck.user;
        const hasAthleteAccess = Boolean(user.hasAthleteAccess || user.role === 'athlete');
        const roleContext: 'admin' | 'athlete' =
          serverCheck.roleContext === 'athlete' && hasAthleteAccess
            ? 'athlete'
            : user.role === 'admin'
            ? 'admin'
            : 'athlete';

        cloudStore.setUser(user);
        if (roleContext === 'athlete' && hasAthleteAccess) {
          void cloudStore.refreshFromCloud();
        }

        setAuthState({
          accessMode: 'authenticated_cloud',
          role: user.role,
          hasAthleteAccess,
          roleContext,
        });
      } else {
        cloudStore.clear();
        setAuthState({
          accessMode: 'guest_unauthenticated',
          role: 'athlete',
          hasAthleteAccess: false,
          roleContext: 'athlete',
        });
      }
    } catch {
      cloudStore.clear();
      setAuthState({
        accessMode: 'guest_unauthenticated',
        role: 'athlete',
        hasAthleteAccess: false,
        roleContext: 'athlete',
      });
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void resolveAuth();
    const handleAuthChanged = () => {
      void resolveAuth();
    };
    window.addEventListener('stryde:auth-changed', handleAuthChanged);
    return () => {
      window.removeEventListener('stryde:auth-changed', handleAuthChanged);
    };
  }, [resolveAuth]);

  if (!ready) {
    return (
      <div className="min-h-dvh bg-[#0D0E10] text-[#F4F5F7] flex flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 rounded-full border-2 border-[#C4F82A] border-t-transparent animate-spin" />
        <p className="text-xs font-medium tracking-widest uppercase text-[#9CA3AF]">
          Connecting to STRYDE…
        </p>
      </div>
    );
  }

  return (
    <UndoProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/invite" element={<AcceptInvitePage />} />

          <Route element={<AdminAppGuard state={authState} />}>
            <Route path="/admin" element={<AdminOverviewPage />} />
            <Route path="/admin/accounts" element={<AdminAccountsPage />} />
            <Route path="/admin/health" element={<AdminHealthPage />} />
            <Route path="/admin/account" element={<MyAccountPage />} />
          </Route>

          <Route element={<AthleteAppGuard state={authState} />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/programme" element={<ProgrammePage />} />
            <Route path="/session" element={<WorkoutSessionPage />} />
            <Route path="/session/:sessionId" element={<WorkoutSessionPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/history" element={<HistoryAnalyticsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </UndoProvider>
  );
}

export default App;

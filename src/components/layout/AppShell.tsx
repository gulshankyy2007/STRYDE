import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarDays,
  Download,
  Dumbbell,
  LayoutDashboard,
  Library,
  LineChart,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User,
  WifiOff,
} from 'lucide-react';
import { logoutServerSession, switchServerRoleContext } from '../../services/authSession';
import { cloudStore, useCloudStore } from '../../services/cloudStore';
import { StrydeLogo } from '../ui/StrydeLogo';
import { CloudStatusBadge } from '../ui/CloudStatusBadge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const NAV_ITEMS = [
  { to: '/', label: 'Home', fullLabel: 'Home', icon: LayoutDashboard, end: true },
  { to: '/programme', label: 'Workouts', fullLabel: 'My Workouts', icon: CalendarDays, end: false },
  { to: '/session', label: 'Workout', fullLabel: 'Active Workout', icon: Dumbbell, end: false },
  { to: '/library', label: 'Library', fullLabel: 'Exercises', icon: Library, end: false },
  { to: '/history', label: 'History', fullLabel: 'Workout History', icon: LineChart, end: false },
];

export const AppShell: React.FC = () => {
  const navigate = useNavigate();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const { user, online, conflict } = useCloudStore();

  const isAuthenticated = Boolean(user);
  const displayName = user?.name || 'Athlete';
  const canSwitchToAdmin = Boolean(user?.role === 'admin' && user?.hasAthleteAccess);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleSwitchToAdmin = async () => {
    if (!canSwitchToAdmin) return;
    const res = await switchServerRoleContext('admin');
    if (!res.ok) return;
    window.dispatchEvent(new Event('stryde:auth-changed'));
    navigate('/admin');
  };

  const handleSignOut = async () => {
    await logoutServerSession();
    cloudStore.clear();
    window.dispatchEvent(new Event('stryde:auth-changed'));
    navigate('/auth');
  };

  return (
    <div className="min-h-dvh bg-[#0D0E10] text-[#F4F5F7] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-[#262A32] bg-[#15171B] z-30">
        <div className="p-5 border-b border-[#262A32]">
          <StrydeLogo />
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, fullLabel, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#C4F82A]/12 text-[#C4F82A] border border-[#C4F82A]/25'
                    : 'text-[#9CA3AF] hover:bg-[#1C1F25] hover:text-[#F4F5F7] border border-transparent'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{fullLabel}</span>
            </NavLink>
          ))}
          {canSwitchToAdmin && (
            <button
              type="button"
              onClick={() => void handleSwitchToAdmin()}
              className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-[#C4F82A] bg-[#C4F82A]/10 border border-[#C4F82A]/25 hover:bg-[#C4F82A]/20 transition-colors cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Switch to Admin Console</span>
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-[#262A32] space-y-3">
          {installPrompt && (
            <button
              type="button"
              onClick={() => void handleInstall()}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#C4F82A]/40 bg-[#C4F82A]/10 px-3 py-2 text-xs font-semibold text-[#C4F82A] hover:bg-[#C4F82A]/20 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Install STRYDE App
            </button>
          )}

          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0D0E10] px-3 py-2.5 border border-[#262A32]">
            <NavLink
              to="/profile"
              className="flex items-center gap-2.5 min-w-0 flex-1 hover:opacity-85 transition-opacity"
            >
              <div className="h-8 w-8 rounded-full bg-[#C4F82A]/15 border border-[#C4F82A]/30 flex items-center justify-center text-[#C4F82A] shrink-0">
                <User className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#F4F5F7] truncate">{displayName}</p>
                <p className="text-[11px] text-[#9CA3AF] truncate">
                  {online ? 'Cloud Connected' : 'Connection Lost'}
                </p>
              </div>
            </NavLink>
            {isAuthenticated ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Sign out"
                aria-label="Sign out"
                className="p-1.5 rounded-md text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#1C1F25] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <NavLink
                to="/auth"
                title="Sign in"
                aria-label="Sign in"
                className="p-1.5 rounded-md text-[#C4F82A] hover:bg-[#1C1F25]"
              >
                <LogIn className="h-4 w-4" />
              </NavLink>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 border-b border-[#262A32] bg-[#0D0E10]/95 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 md:hidden">
              <StrydeLogo compact />
              <span className="font-display font-bold tracking-[0.14em] text-sm text-[#F4F5F7] whitespace-nowrap">
                STRYDE
              </span>
            </div>

            <div className="hidden md:flex items-center gap-2 text-xs text-[#9CA3AF] min-w-0">
              <span className="font-medium text-[#F4F5F7] whitespace-nowrap">
                6-Day Athletic Bodybuilding
              </span>
              <span>·</span>
              <span className="truncate">Your training. Your progress. Your journey.</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {installPrompt && (
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  className="md:hidden inline-flex items-center gap-1 rounded-full border border-[#C4F82A]/40 bg-[#C4F82A]/10 px-2.5 py-1 text-xs font-medium text-[#C4F82A] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Install</span>
                </button>
              )}
              <CloudStatusBadge />
              <NavLink
                to="/profile"
                aria-label="Open profile and settings"
                className={({ isActive }) =>
                  `md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                    isActive
                      ? 'border-[#C4F82A] bg-[#C4F82A]/15 text-[#C4F82A]'
                      : 'border-[#262A32] bg-[#15171B] text-[#F4F5F7]'
                  }`
                }
              >
                <User className="h-4 w-4" />
              </NavLink>
            </div>
          </div>

          {!online && (
            <div
              role="alert"
              className="border-t border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-2 text-xs text-[#EF4444] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <WifiOff className="h-4 w-4 shrink-0" />
                <span>
                  Internet connection lost. New workout edits cannot be saved until connectivity returns.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void cloudStore.refreshFromCloud()}
                className="shrink-0 underline font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {conflict && (
            <div
              role="alert"
              className="border-t border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2 text-xs text-[#F59E0B] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{conflict.message}</span>
              </div>
              <button
                type="button"
                onClick={() => void cloudStore.refreshFromCloud()}
                className="inline-flex items-center gap-1 shrink-0 rounded bg-[#F59E0B]/20 px-2.5 py-1 font-semibold hover:bg-[#F59E0B]/30 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Refresh Latest</span>
              </button>
            </div>
          )}
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 pb-24 md:pb-8 min-w-0">
          <Outlet />
        </main>
      </div>

      {/* Single-Row Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#262A32] bg-[#15171B]/95 backdrop-blur-sm"
        style={{
          paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="grid grid-cols-5 items-stretch h-14 px-1">
          {NAV_ITEMS.map(({ to, label, fullLabel, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              aria-label={fullLabel}
              className={({ isActive }) =>
                `min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'text-[#C4F82A]'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex items-center justify-center rounded-full px-2.5 py-0.5 transition-colors ${
                      isActive ? 'bg-[#C4F82A]/15' : ''
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                  </span>
                  <span className="truncate max-w-full leading-tight">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
};

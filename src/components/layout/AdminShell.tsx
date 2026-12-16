import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { checkServerSession, logoutServerSession, switchServerRoleContext } from '../../services/authSession';
import { cloudStore, useCloudStore } from '../../services/cloudStore';
import { StrydeLogo } from '../ui/StrydeLogo';

const ADMIN_NAV_ITEMS = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/accounts', label: 'Athletes', fullLabel: 'Athlete Accounts', icon: Users, end: false },
  { to: '/admin/health', label: 'Health', fullLabel: 'System Health', icon: HeartPulse, end: false },
  { to: '/admin/account', label: 'My Account', icon: User, end: false },
];

export const AdminShell: React.FC = () => {
  const navigate = useNavigate();
  const { user: storeUser } = useCloudStore();
  const [account, setAccount] = useState(storeUser);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (storeUser) setAccount(storeUser);
    void checkServerSession().then((s) => {
      if (s.authenticated && s.user) setAccount(s.user);
    });
  }, [storeUser]);

  const handleSwitchToAthlete = async () => {
    if (!account?.hasAthleteAccess) return;
    setSwitching(true);
    try {
      const res = await switchServerRoleContext('athlete');
      if (!res.ok) return;
      await cloudStore.refreshFromCloud();
      window.dispatchEvent(new Event('stryde:auth-changed'));
      navigate('/');
    } finally {
      setSwitching(false);
    }
  };

  const handleSignOut = async () => {
    await logoutServerSession();
    cloudStore.clear();
    window.dispatchEvent(new Event('stryde:auth-changed'));
    navigate('/auth');
  };

  return (
    <div className="min-h-dvh bg-[#0D0E10] text-[#F4F5F7] flex flex-col md:flex-row">
      {/* Desktop Admin Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-[#262A32] bg-[#15171B] z-30">
        <div className="p-5 border-b border-[#262A32] space-y-2">
          <StrydeLogo />
          <div className="inline-flex items-center gap-1.5 rounded-md bg-[#C4F82A]/12 border border-[#C4F82A]/30 px-2 py-0.5 text-[11px] font-semibold text-[#C4F82A]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Admin Console</span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Administrator navigation">
          {ADMIN_NAV_ITEMS.map(({ to, label, fullLabel, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#C4F82A]/12 text-[#C4F82A] border border-[#C4F82A]/30'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#1C1F25]'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{fullLabel ?? label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-[#262A32] space-y-2.5">
          {account?.hasAthleteAccess && (
            <button
              type="button"
              disabled={switching}
              onClick={() => void handleSwitchToAthlete()}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#C4F82A]/30 bg-[#C4F82A]/10 px-3 py-2 text-xs font-semibold text-[#C4F82A] hover:bg-[#C4F82A]/20 transition-colors cursor-pointer disabled:opacity-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>Switch to Athlete View</span>
            </button>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#F4F5F7] truncate">
                {account?.name ?? 'STRYDE Admin'}
              </p>
              <p className="text-[11px] text-[#9CA3AF] truncate">{account?.email ?? 'admin'}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="text-[#9CA3AF] hover:text-[#F4F5F7] p-1.5 rounded-md hover:bg-[#1C1F25] cursor-pointer"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="md:hidden sticky top-0 z-20 border-b border-[#262A32] bg-[#0D0E10]/95 backdrop-blur px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <StrydeLogo compact />
              <span className="inline-flex items-center gap-1 rounded bg-[#C4F82A]/12 border border-[#C4F82A]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#C4F82A]">
                <Activity className="h-3 w-3" />
                Admin
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {account?.hasAthleteAccess && (
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => void handleSwitchToAthlete()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#C4F82A]/30 bg-[#C4F82A]/10 px-2 py-1 text-[11px] font-semibold text-[#C4F82A]"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  <span>Athlete</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign Out"
                className="p-2 rounded-lg border border-[#262A32] bg-[#15171B] text-[#9CA3AF] hover:text-[#F4F5F7]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <nav
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            aria-label="Mobile administrator navigation"
          >
            {ADMIN_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    isActive
                      ? 'bg-[#C4F82A]/15 text-[#C4F82A] border border-[#C4F82A]/30'
                      : 'text-[#9CA3AF] bg-[#15171B] border border-[#262A32]'
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 md:py-7 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

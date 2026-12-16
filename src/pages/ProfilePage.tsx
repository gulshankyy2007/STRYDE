import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Cloud, LogOut, RefreshCw, ShieldCheck, Sliders, User } from 'lucide-react';
import { logoutServerSession } from '../services/authSession';
import { cloudStore, useCloudStore } from '../services/cloudStore';
import { Badge, Button, Card, PageHeader } from '../components/ui/primitives';
import { ChangePasswordCard } from '../components/account/ChangePasswordCard';

export const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, online, saveState, lastSavedAt, prefs, loading } = useCloudStore();

  const displayName = user?.name || 'Athlete';
  const displayRole = user?.role || 'athlete';
  const isAdmin = user?.role === 'admin';

  const togglePref = (key: string, current: string | undefined) => {
    cloudStore.setPref(key, current === 'false' ? 'true' : 'false');
  };

  const handleSignOut = async () => {
    await logoutServerSession();
    cloudStore.clear();
    window.dispatchEvent(new Event('stryde:auth-changed'));
    navigate('/auth');
  };

  return (
    <div className="space-y-6 min-w-0 max-w-3xl">
      <PageHeader
        eyebrow="Account & Preferences"
        title="Profile & Settings"
        subtitle="Manage your athlete profile, PostgreSQL cloud connection, security, and training preferences."
      />

      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-12 w-12 rounded-full bg-[#C4F82A]/15 border border-[#C4F82A]/30 flex items-center justify-center text-[#C4F82A] shrink-0">
              <User className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[#F4F5F7]">{displayName}</h2>
                <Badge variant={isAdmin ? 'accent' : 'default'}>{displayRole}</Badge>
                <Badge variant={online ? 'success' : 'danger'}>
                  {online ? 'Cloud Authenticated' : 'Offline'}
                </Badge>
              </div>
              <p className="text-xs text-[#9CA3AF] font-mono truncate">
                Account ID: {user?.id ?? 'not-signed-in'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => navigate('/admin')}>
                <ShieldCheck className="h-4 w-4" />
                <span>Admin Console</span>
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => void handleSignOut()}>
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[#C4F82A]" />
            <h2 className="text-base font-semibold text-[#F4F5F7]">Cloud Persistence</h2>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={!online || loading}
            onClick={() => void cloudStore.refreshFromCloud()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh from Cloud</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg bg-[#0D0E10] border border-[#262A32] p-3">
            <p className="text-[#9CA3AF]">Authoritative Store</p>
            <p className="font-semibold text-[#F4F5F7] mt-0.5">PostgreSQL (Cloud)</p>
          </div>
          <div className="rounded-lg bg-[#0D0E10] border border-[#262A32] p-3">
            <p className="text-[#9CA3AF]">Save Status</p>
            <p className="font-semibold text-[#F4F5F7] mt-0.5 capitalize">{saveState}</p>
          </div>
          <div className="rounded-lg bg-[#0D0E10] border border-[#262A32] p-3">
            <p className="text-[#9CA3AF]">Last Confirmed Save</p>
            <p className="font-semibold text-[#F4F5F7] mt-0.5 tabular-nums">
              {lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString() : '—'}
            </p>
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#C4F82A]" />
          <h2 className="text-base font-semibold text-[#F4F5F7]">Training Preferences</h2>
        </div>

        <div className="divide-y divide-[#262A32] text-sm">
          <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="font-medium text-[#F4F5F7]">Double Progression Hints (+1–2 kg)</p>
              <p className="text-xs text-[#9CA3AF]">
                Show progression suggestions when all working sets reach the top of the rep range.
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.pref_doubleProgressionHints !== 'false'}
              onChange={() => togglePref('pref_doubleProgressionHints', prefs.pref_doubleProgressionHints)}
              className="h-4 w-4 accent-[#C4F82A]"
            />
          </label>

          <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="font-medium text-[#F4F5F7]">Prescribed Rest Timer Defaults</p>
              <p className="text-xs text-[#9CA3AF]">
                Automatically set the rest timer from each exercise&apos;s prescribed rest interval.
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.pref_autoRestTimer !== 'false'}
              onChange={() => togglePref('pref_autoRestTimer', prefs.pref_autoRestTimer)}
              className="h-4 w-4 accent-[#C4F82A]"
            />
          </label>
        </div>
      </Card>

      <ChangePasswordCard />
    </div>
  );
};

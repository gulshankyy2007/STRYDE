import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, User } from 'lucide-react';
import { checkServerSession, logoutServerSession, type AuthenticatedUser } from '../services/authSession';
import { cloudStore } from '../services/cloudStore';
import { ChangePasswordCard } from '../components/account/ChangePasswordCard';
import { Badge, Button, Card, PageHeader } from '../components/ui/primitives';

export const MyAccountPage: React.FC = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthenticatedUser | null>(cloudStore.getSnapshot().user);

  useEffect(() => {
    void checkServerSession().then((res) => {
      if (res.authenticated && res.user) {
        setUser(res.user);
      }
    });
  }, []);

  const handleSignOut = async () => {
    await logoutServerSession();
    cloudStore.clear();
    window.dispatchEvent(new Event('stryde:auth-changed'));
    navigate('/auth');
  };

  return (
    <div className="space-y-6 min-w-0 max-w-3xl">
      <PageHeader
        eyebrow="Account & Security"
        title="My Account"
        subtitle="Manage your administrator profile, password security, and active cloud sessions."
      />

      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-12 w-12 rounded-full bg-[#C4F82A]/15 border border-[#C4F82A]/30 flex items-center justify-center text-[#C4F82A] shrink-0">
              {user?.role === 'admin' ? <ShieldCheck className="h-5 w-5" /> : <User className="h-5 w-5" />}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[#F4F5F7]">{user?.name ?? 'STRYDE Admin'}</h2>
                <Badge variant="accent">{user?.role ?? 'admin'}</Badge>
                <Badge variant="success">Cloud Authenticated</Badge>
              </div>
              <p className="text-xs text-[#9CA3AF] truncate">{user?.email ?? '—'}</p>
              <p className="text-[11px] text-[#9CA3AF] font-mono truncate">
                Account ID: {user?.id ?? '—'}
              </p>
            </div>
          </div>

          <Button size="sm" variant="secondary" onClick={() => void handleSignOut()}>
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </Button>
        </div>
      </Card>

      <ChangePasswordCard />
    </div>
  );
};

import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Lock } from 'lucide-react';
import { cloudStore } from '../services/cloudStore';
import { StrydeLogo } from '../components/ui/StrydeLogo';
import { Button, Card } from '../components/ui/primitives';

export const AcceptInvitePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('Missing invitation token.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/.netlify/functions/auth-accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to activate account');
      }
      cloudStore.setUser(data.user);
      window.dispatchEvent(new Event('stryde:auth-changed'));
      if (data.user.role !== 'admin') {
        await cloudStore.refreshFromCloud();
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to establish password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0D0E10] flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <StrydeLogo />
          <h1 className="text-lg font-bold text-[#F4F5F7]">Set Your STRYDE Password</h1>
          <p className="text-xs text-[#9CA3AF]">
            Complete your administrator-provisioned account setup.
          </p>
        </div>

        {done ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="h-10 w-10 text-[#22C55E] mx-auto" />
            <p className="text-sm text-[#F4F5F7]">Password established and account activated.</p>
            <Button className="w-full" onClick={() => navigate('/')}>
              Open STRYDE
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="inv-pass" className="text-xs font-medium text-[#9CA3AF]">
                New Password (min 8 characters)
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-3" />
                <input
                  id="inv-pass"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] pl-9 pr-3 py-2.5 text-sm text-[#F4F5F7]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inv-confirm" className="text-xs font-medium text-[#9CA3AF]">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-3" />
                <input
                  id="inv-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] pl-9 pr-3 py-2.5 text-sm text-[#F4F5F7]"
                />
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg p-2.5">
                {error}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Activating…' : 'Establish Password & Sign In'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
};

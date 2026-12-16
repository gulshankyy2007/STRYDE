import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Mail, WifiOff } from 'lucide-react';
import { cloudStore, useCloudStore } from '../services/cloudStore';
import { StrydeLogo } from '../components/ui/StrydeLogo';
import { Button, Card } from '../components/ui/primitives';

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const { online } = useCloudStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!online) {
      setError('An active internet connection is required to sign in.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/.netlify/functions/auth-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

      cloudStore.setUser(data.user);
      window.dispatchEvent(new Event('stryde:auth-changed'));

      if (data.user.role === 'admin') {
        navigate('/admin');
        return;
      }

      await cloudStore.refreshFromCloud();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0D0E10] flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <StrydeLogo />
          <p className="text-xs text-[#9CA3AF]">
            Your training. Your progress. Your journey.
          </p>
        </div>

        {!online && (
          <div
            role="alert"
            className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 flex items-start gap-2.5 text-xs text-[#EF4444]"
          >
            <WifiOff className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">No internet connection</p>
              <p className="text-[#D1D5DB] mt-0.5">
                STRYDE is a cloud-only platform. Connect to the internet to sign in and log workouts.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="text-xs font-medium text-[#9CA3AF]">
              Email
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-3" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                placeholder="athlete@stryde.fit"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] pl-9 pr-3 py-2.5 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="text-xs font-medium text-[#9CA3AF]">
              Password
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-3" />
              <input
                id="auth-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] pl-9 pr-3 py-2.5 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg p-2.5"
            >
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={loading || !online}>
            {loading ? 'Signing In…' : 'Sign In'}
          </Button>
        </form>

        <div className="pt-3 border-t border-[#262A32] text-center">
          <p className="text-xs text-[#9CA3AF]">
            Athlete accounts are provisioned by STRYDE administrators.
          </p>
        </div>
      </Card>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Laptop, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card } from '../ui/primitives';

interface ActiveSessionItem {
  id: string;
  roleContext: 'admin' | 'athlete';
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export const ChangePasswordCard: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [revokingOther, setRevokingOther] = useState(false);

  const loadSessions = async () => {
    setSessionsLoading(true);
    try {
      const res = await fetch('/.netlify/functions/account-password', {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions ?? []);
      }
    } catch {
      // offline or unreachable
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleRevokeOtherSessions = async () => {
    setRevokingOther(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/.netlify/functions/account-password', {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke other sessions');
      setSuccess(
        data.otherSessionsRevoked > 0
          ? `Revoked ${data.otherSessionsRevoked} other active session(s).`
          : 'No other active sessions to revoke.'
      );
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke sessions');
    } finally {
      setRevokingOther(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/.netlify/functions/account-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Password change failed');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(
        data.otherSessionsRevoked > 0
          ? `Password updated. ${data.otherSessionsRevoked} other active session(s) were revoked.`
          : 'Password updated successfully.'
      );
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#C4F82A]" />
          <h3 className="text-sm font-semibold text-[#F4F5F7]">Change Password</h3>
        </div>
        <p className="text-xs text-[#9CA3AF]">
          Updating your password verifies your current credential, prevents password reuse, and revokes all other active sessions.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 max-w-md">
          <div className="space-y-1">
            <label htmlFor="cp-current" className="text-xs font-medium text-[#9CA3AF]">
              Current Password
            </label>
            <input
              id="cp-current"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-new" className="text-xs font-medium text-[#9CA3AF]">
              New Password (min 8 characters)
            </label>
            <input
              id="cp-new"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-confirm" className="text-xs font-medium text-[#9CA3AF]">
              Confirm New Password
            </label>
            <input
              id="cp-confirm"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg p-2.5"
            >
              {error}
            </p>
          )}

          {success && (
            <p
              role="status"
              className="text-xs text-[#22C55E] bg-[#22C55E]/10 border border-[#22C55E]/30 rounded-lg p-2.5 flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </p>
          )}

          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? 'Updating Password…' : 'Update Password'}
          </Button>
        </form>
      </Card>

      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#C4F82A]" />
            <h3 className="text-sm font-semibold text-[#F4F5F7]">Active Sessions</h3>
            <Badge variant="default">{sessions.length}</Badge>
          </div>
          {sessions.filter((s) => !s.isCurrent).length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              disabled={revokingOther}
              onClick={() => void handleRevokeOtherSessions()}
            >
              {revokingOther ? 'Revoking…' : 'Revoke Other Sessions'}
            </Button>
          )}
        </div>

        {sessionsLoading ? (
          <p className="text-xs text-[#9CA3AF]">Checking active sessions…</p>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-[#9CA3AF]">No active cloud sessions reported (offline or not signed in).</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-[#262A32] bg-[#0D0E10] p-3 text-xs"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Laptop className="h-4 w-4 text-[#9CA3AF] shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[#F4F5F7] truncate max-w-[260px]">
                        {s.userAgent}
                      </span>
                      {s.isCurrent && <Badge variant="accent">Current Session</Badge>}
                      <Badge variant="default">{s.roleContext}</Badge>
                    </div>
                    <p className="text-[#9CA3AF] tabular-nums">
                      Last seen: {new Date(s.lastSeenAt).toLocaleString()} · Expires:{' '}
                      {new Date(s.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

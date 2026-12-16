import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  KeyRound,
  LogOut,
  Search,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { Badge, Button, Card, PageHeader } from '../../components/ui/primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';

interface ManagedAccount {
  id: string;
  name: string;
  email: string;
  role: 'athlete' | 'admin';
  status: 'active' | 'deactivated';
  hasAthleteAccess: boolean;
  createdAt: string;
  lastLoginAt?: string | null;
  activeSessionCount?: number;
}

export const AdminAccountsPage: React.FC = () => {
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'deactivated'>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newStatus, setNewStatus] = useState<'active' | 'deactivated'>('active');
  const [submitting, setSubmitting] = useState(false);

  const [editing, setEditing] = useState<ManagedAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAthleteAccess, setEditAthleteAccess] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant?: 'danger' | 'primary';
    run: () => Promise<void>;
  } | null>(null);

  const [inviteBanner, setInviteBanner] = useState<{
    label: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAccounts = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/.netlify/functions/admin-users', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load accounts');
      setAccounts(data.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load accounts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const filtered = useMemo(() => {
    return accounts.filter((acc) => {
      if (statusFilter !== 'all' && acc.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          acc.name.toLowerCase().includes(q) ||
          acc.email.toLowerCase().includes(q) ||
          acc.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [accounts, search, statusFilter]);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/.netlify/functions/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: newName, email: newEmail, status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to provision athlete');

      setInviteBanner({
        label: `Single-use onboarding link for ${data.user.name}`,
        url: `${window.location.origin}${data.invitation.invitePath}`,
        expiresAt: data.invitation.expiresAt,
      });
      setCreateOpen(false);
      setNewName('');
      setNewEmail('');
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Provisioning failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = await fetch('/.netlify/functions/admin-users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        userId: editing.id,
        action: 'update',
        name: editName,
        email: editEmail,
        hasAthleteAccess: editAthleteAccess,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to update account');
      return;
    }
    setEditing(null);
    await loadAccounts();
  };

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Identity & Access"
        title="Athlete Accounts"
        subtitle="Provision athletes, manage account status, reset passwords, and revoke active sessions."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="h-4 w-4" />
            <span>Provision Athlete</span>
          </Button>
        }
      />

      {inviteBanner && (
        <Card className="p-4 border-[#C4F82A]/40 bg-[#C4F82A]/5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#C4F82A]">{inviteBanner.label}</p>
            <button
              type="button"
              onClick={() => setInviteBanner(null)}
              className="text-[#9CA3AF] hover:text-[#F4F5F7]"
              aria-label="Dismiss invitation banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-[11px] text-[#9CA3AF]">
            Expires: {new Date(inviteBanner.expiresAt).toLocaleString()} · Single-use token (not shown again after dismissal).
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-[#0D0E10] border border-[#262A32] rounded px-2.5 py-1.5 text-[#F4F5F7] truncate">
              {inviteBanner.url}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(inviteBanner.url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </Button>
          </div>
        </Card>
      )}

      {error && (
        <Card className="p-3.5 border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#EF4444]">
          {error}
        </Card>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-2.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or account ID…"
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] pl-9 pr-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'deactivated')}
          aria-label="Filter by account status"
          className="rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </div>

      {createOpen && (
        <Card className="p-5 space-y-4 border-[#C4F82A]/30">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Provision New Athlete</h2>
            <button type="button" onClick={() => setCreateOpen(false)} aria-label="Close">
              <X className="h-4 w-4 text-[#9CA3AF]" />
            </button>
          </div>
          <form onSubmit={(e) => void handleProvision(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Athlete Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
            <input
              type="email"
              required
              placeholder="athlete@stryde.fit"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
            <div className="flex gap-2">
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'active' | 'deactivated')}
                className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              >
                <option value="active">Active</option>
                <option value="deactivated">Deactivated</option>
              </select>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create & Invite'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {editing && (
        <Card className="p-5 space-y-4 border-[#C4F82A]/30">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Edit Account: {editing.name}</h2>
            <button type="button" onClick={() => setEditing(null)} aria-label="Close">
              <X className="h-4 w-4 text-[#9CA3AF]" />
            </button>
          </div>
          <form onSubmit={(e) => void handleEditSave(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              />
              <input
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              />
            </div>
            {editing.role === 'admin' && (
              <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAthleteAccess}
                  onChange={(e) => setEditAthleteAccess(e.target.checked)}
                  className="h-4 w-4 accent-[#C4F82A]"
                />
                <span>Grant dual-role Athlete View access to this administrator</span>
              </label>
            )}
            <Button type="submit" size="sm">Save Changes</Button>
          </form>
        </Card>
      )}

      <Card className="divide-y divide-[#262A32]">
        {loading ? (
          <div className="p-6 text-center text-xs text-[#9CA3AF]">Loading accounts…</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#9CA3AF]">No matching accounts found.</div>
        ) : (
          filtered.map((acc) => (
            <div
              key={acc.id}
              className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-[#F4F5F7]">{acc.name}</span>
                  <Badge variant={acc.role === 'admin' ? 'accent' : 'default'}>{acc.role}</Badge>
                  <Badge variant={acc.status === 'active' ? 'success' : 'danger'}>{acc.status}</Badge>
                  {acc.role === 'admin' && acc.hasAthleteAccess && (
                    <Badge variant="info">Dual Role</Badge>
                  )}
                </div>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {acc.email} · Created {new Date(acc.createdAt).toLocaleDateString()} · Last login:{' '}
                  {acc.lastLoginAt ? new Date(acc.lastLoginAt).toLocaleString() : 'Never'} · Active sessions:{' '}
                  <span className="tabular-nums">{acc.activeSessionCount ?? 0}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditing(acc);
                    setEditName(acc.name);
                    setEditEmail(acc.email);
                    setEditAthleteAccess(Boolean(acc.hasAthleteAccess));
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setConfirmAction({
                      title: 'Generate Password Reset Link?',
                      description: `This will invalidate any prior unused reset links for ${acc.name} (${acc.email}) and create a new 24-hour single-use link.`,
                      confirmLabel: 'Generate Reset Link',
                      run: async () => {
                        const res = await fetch('/.netlify/functions/admin-users', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'include',
                          body: JSON.stringify({ userId: acc.id, action: 'reset_password' }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Reset failed');
                        setInviteBanner({
                          label: `Single-use password reset link for ${acc.name}`,
                          url: `${window.location.origin}${data.resetInvitation.invitePath}`,
                          expiresAt: data.resetInvitation.expiresAt,
                        });
                      },
                    })
                  }
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Reset Password</span>
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setConfirmAction({
                      title: 'Revoke Active Sessions?',
                      description: `This will sign out ${acc.name} from all active cloud sessions while preserving all workout history and pending offline records.`,
                      confirmLabel: 'Revoke Sessions',
                      variant: 'danger',
                      run: async () => {
                        const res = await fetch('/.netlify/functions/admin-users', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'include',
                          body: JSON.stringify({ userId: acc.id, action: 'revoke_sessions' }),
                        });
                        if (!res.ok) {
                          const data = await res.json();
                          throw new Error(data.error || 'Session revocation failed');
                        }
                        await loadAccounts();
                      },
                    })
                  }
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Revoke Sessions</span>
                </Button>

                {acc.role !== 'admin' && (
                  <Button
                    size="sm"
                    variant={acc.status === 'active' ? 'danger' : 'secondary'}
                    onClick={() =>
                      setConfirmAction({
                        title: acc.status === 'active' ? 'Deactivate Athlete Account?' : 'Reactivate Athlete Account?',
                        description:
                          acc.status === 'active'
                            ? `Deactivating ${acc.name} blocks sign-in and revokes active sessions, while preserving all historical workout records.`
                            : `Reactivating ${acc.name} restores sign-in access to their workout journal.`,
                        confirmLabel: acc.status === 'active' ? 'Deactivate' : 'Reactivate',
                        variant: acc.status === 'active' ? 'danger' : 'primary',
                        run: async () => {
                          const nextStatus = acc.status === 'active' ? 'deactivated' : 'active';
                          const res = await fetch('/.netlify/functions/admin-users', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify({ userId: acc.id, action: 'update', status: nextStatus }),
                          });
                          if (!res.ok) {
                            const data = await res.json();
                            throw new Error(data.error || 'Status update failed');
                          }
                          await loadAccounts();
                        },
                      })
                    }
                  >
                    {acc.status === 'active' ? (
                      <>
                        <UserX className="h-3.5 w-3.5" />
                        <span>Deactivate</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Reactivate</span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </Card>

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        confirmLabel={confirmAction?.confirmLabel ?? 'Confirm'}
        variant={confirmAction?.variant ?? 'primary'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          try {
            await confirmAction.run();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Action failed');
          } finally {
            setConfirmAction(null);
          }
        }}
      />
    </div>
  );
};

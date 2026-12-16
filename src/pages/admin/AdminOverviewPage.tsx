import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { Badge, Button, Card, PageHeader } from '../../components/ui/primitives';

interface OverviewData {
  accounts: {
    totalAthletes: number;
    activeAthletes: number;
    deactivatedAthletes: number;
    pendingInvitations: number;
  };
  status: {
    api: 'healthy' | 'degraded' | 'unavailable';
    database: 'healthy' | 'degraded' | 'unavailable';
  };
  recentActivity: Array<{
    id: string;
    created_at: string;
    actor_email: string | null;
    actor_role: string;
    action_type: string;
    target_entity: string | null;
    outcome: 'success' | 'failure' | 'denied';
  }>;
}

export const AdminOverviewPage: React.FC = () => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/.netlify/functions/admin-overview', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load overview');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load overview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const overallHealthy =
    data?.status.api === 'healthy' && data?.status.database === 'healthy';

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Admin Console"
        title="Platform Overview"
        subtitle="Athlete account summary, database & API availability, and recent administrative activity."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      {error && (
        <Card className="p-4 border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#EF4444]">
          {error}
        </Card>
      )}

      {data && (
        <>
          <section className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Account &amp; System Summary
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card className="p-4 space-y-1">
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span className="text-xs">Total Athletes</span>
                  <Users className="h-4 w-4" />
                </div>
                <p className="text-2xl font-bold text-[#F4F5F7] tabular-nums">
                  {data.accounts.totalAthletes}
                </p>
              </Card>
              <Card className="p-4 space-y-1">
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span className="text-xs">Active Athletes</span>
                  <UserCheck className="h-4 w-4 text-[#22C55E]" />
                </div>
                <p className="text-2xl font-bold text-[#22C55E] tabular-nums">
                  {data.accounts.activeAthletes}
                </p>
              </Card>
              <Card className="p-4 space-y-1">
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span className="text-xs">Pending Invitations</span>
                  <Activity className="h-4 w-4 text-[#C4F82A]" />
                </div>
                <p className="text-2xl font-bold text-[#C4F82A] tabular-nums">
                  {data.accounts.pendingInvitations}
                </p>
              </Card>
              <Card className="p-4 space-y-1">
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span className="text-xs">System Health</span>
                  <CheckCircle2 className={`h-4 w-4 ${overallHealthy ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`} />
                </div>
                <p className="text-lg font-bold text-[#F4F5F7]">
                  {overallHealthy ? 'Healthy' : 'Degraded'}
                </p>
              </Card>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Card className="p-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#F4F5F7]">
                  <CheckCircle2 className="h-4 w-4 text-[#22C55E]" />
                  <span>API Availability</span>
                </div>
                <Badge variant="success">{data.status.api}</Badge>
              </Card>
              <Card className="p-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#F4F5F7]">
                  <Database className="h-4 w-4 text-[#22C55E]" />
                  <span>PostgreSQL Database</span>
                </div>
                <Badge variant="success">{data.status.database}</Badge>
              </Card>
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Recent Administrative &amp; Account Activity
            </h2>
            <Card className="divide-y divide-[#262A32]">
              {data.recentActivity.length === 0 ? (
                <div className="p-5 text-xs text-[#9CA3AF]">No audit events recorded yet.</div>
              ) : (
                data.recentActivity.map((evt) => (
                  <div
                    key={evt.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {evt.outcome === 'success' ? (
                        <CheckCircle2 className="h-4 w-4 text-[#22C55E] shrink-0" />
                      ) : evt.outcome === 'denied' ? (
                        <ShieldAlert className="h-4 w-4 text-[#F59E0B] shrink-0" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-[#EF4444] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-[#F4F5F7] truncate">
                          {evt.action_type}{' '}
                          <span className="text-[#9CA3AF] font-normal">
                            · {evt.actor_email ?? evt.actor_role}
                          </span>
                        </p>
                        {evt.target_entity && (
                          <p className="text-[11px] text-[#9CA3AF] truncate">
                            Target: {evt.target_entity}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant={
                          evt.outcome === 'success'
                            ? 'success'
                            : evt.outcome === 'denied'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {evt.outcome}
                      </Badge>
                      <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                        {new Date(evt.created_at).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </section>
        </>
      )}
    </div>
  );
};

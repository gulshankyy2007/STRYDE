import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Database, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, PageHeader } from '../../components/ui/primitives';

interface HealthSnapshot {
  health: {
    api: string;
    functions: string;
    database: string;
    dbLatencyMs: number;
    authService: string;
    appVersion: string;
    pwaVersion: string;
    checkedAt: string;
  };
  database: {
    schemaVersion: string;
    migrationsApplied: string[];
    sizeBytes: number;
  };
}

export const AdminHealthPage: React.FC = () => {
  const [data, setData] = useState<HealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/.netlify/functions/admin-maintenance', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Health check failed');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach health endpoints');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const badgeFor = (state: string) => {
    if (state === 'healthy') return <Badge variant="success">healthy</Badge>;
    if (state === 'degraded') return <Badge variant="warning">degraded</Badge>;
    if (state === 'unavailable') return <Badge variant="danger">unavailable</Badge>;
    return <Badge variant="default">unknown</Badge>;
  };

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Diagnostics"
        title="System Health"
        subtitle="PostgreSQL connectivity, API availability, authentication service, migration status, and application versions."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Run Health Check</span>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Card className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#F4F5F7]">
                <Database className="h-4 w-4 text-[#C4F82A]" />
                <div>
                  <p>PostgreSQL Connectivity</p>
                  <p className="text-[11px] text-[#9CA3AF] tabular-nums">{data.health.dbLatencyMs} ms latency</p>
                </div>
              </div>
              {badgeFor(data.health.database)}
            </Card>

            <Card className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#F4F5F7]">
                <Server className="h-4 w-4 text-[#C4F82A]" />
                <div>
                  <p>API Availability</p>
                  <p className="text-[11px] text-[#9CA3AF]">Netlify Functions</p>
                </div>
              </div>
              {badgeFor(data.health.api)}
            </Card>

            <Card className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#F4F5F7]">
                <ShieldCheck className="h-4 w-4 text-[#C4F82A]" />
                <div>
                  <p>Authentication Service</p>
                  <p className="text-[11px] text-[#9CA3AF]">HttpOnly JWT + DB sessions</p>
                </div>
              </div>
              {badgeFor(data.health.authService)}
            </Card>

            <Card className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#F4F5F7]">
                <CheckCircle2 className="h-4 w-4 text-[#C4F82A]" />
                <div>
                  <p>App / PWA Version</p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    v{data.health.appVersion} · {data.health.pwaVersion}
                  </p>
                </div>
              </div>
              <Badge variant="accent">Active</Badge>
            </Card>

            <Card className="p-4 flex items-center justify-between sm:col-span-2">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#F4F5F7]">
                <Clock className="h-4 w-4 text-[#C4F82A]" />
                <div>
                  <p>Last Successful Health Check</p>
                  <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                    {new Date(data.health.checkedAt).toLocaleString()}
                  </p>
                </div>
              </div>
              <Badge variant="success">Verified</Badge>
            </Card>
          </div>

          <Card className="p-5 space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Database Migration Status</h2>
            <p className="text-[#9CA3AF]">
              Latest schema: <span className="font-mono text-[#F4F5F7]">{data.database.schemaVersion}</span> · DB size:{' '}
              <span className="tabular-nums text-[#F4F5F7]">
                {(data.database.sizeBytes / (1024 * 1024)).toFixed(2)} MB
              </span>
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {data.database.migrationsApplied.map((m) => (
                <Badge key={m} variant="default">{m}</Badge>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
};

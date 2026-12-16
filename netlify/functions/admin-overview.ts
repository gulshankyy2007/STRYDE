import type { Handler } from '@netlify/functions';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const pool = getPool();
  const auth = await verifyActiveSession(
    pool,
    event.headers.authorization || event.headers.Authorization,
    event.headers.cookie || event.headers.Cookie
  );
  if (!auth) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }
  if (auth.role !== 'admin') {
    await recordAuditEvent(pool, {
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      actionType: 'ADMIN_ACTION_DENIED',
      targetEntity: 'admin_overview',
      outcome: 'denied',
    });
    return jsonResponse(403, { error: 'Administrator access required' });
  }

  try {
    const [acctRes, invRes, syncOpsRes, syncDevRes, failRes, auditRes, backupRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE role = 'athlete')::int AS total_athletes,
           COUNT(*) FILTER (WHERE role = 'athlete' AND status = 'active')::int AS active_athletes,
           COUNT(*) FILTER (WHERE role = 'athlete' AND status = 'deactivated')::int AS deactivated_athletes
         FROM users`
      ),
      pool.query(
        `SELECT COUNT(*)::int AS pending_invitations
         FROM user_invitations
         WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()`
      ),
      pool.query('SELECT COUNT(*)::int AS total_synced_ops FROM sync_operations_log'),
      pool.query(
        `SELECT
           COALESCE(SUM(pending_count), 0)::int AS pending_ops,
           COALESCE(SUM(failed_count), 0)::int AS failed_ops
         FROM sync_device_status`
      ),
      pool.query(
        'SELECT COUNT(*)::int AS unresolved_failures FROM sync_operation_failures WHERE resolved = FALSE'
      ),
      pool.query(
        `SELECT id, created_at, actor_email, actor_role, action_type, target_entity, target_id, outcome
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT 8`
      ),
      pool.query(
        `SELECT id, created_at, completed_at, status, verified, size_bytes
         FROM system_backups
         WHERE status = 'completed' AND verified = TRUE
         ORDER BY completed_at DESC NULLS LAST
         LIMIT 1`
      ),
    ]);

    const acct = acctRes.rows[0];
    const inv = invRes.rows[0];
    const syncOps = syncOpsRes.rows[0];
    const syncDev = syncDevRes.rows[0];
    const fails = failRes.rows[0];
    const failedTotal = Math.max(syncDev.failed_ops, fails.unresolved_failures);

    return jsonResponse(200, {
      accounts: {
        totalAthletes: acct.total_athletes,
        activeAthletes: acct.active_athletes,
        deactivatedAthletes: acct.deactivated_athletes,
        pendingInvitations: inv.pending_invitations,
      },
      sync: {
        successfulSyncs: syncOps.total_synced_ops,
        pendingOperations: syncDev.pending_ops,
        failedOperations: failedTotal,
      },
      status: {
        api: 'healthy',
        database: 'healthy',
        syncService: failedTotal > 0 ? 'degraded' : 'healthy',
        latestBackup: backupRes.rows[0] ?? null,
      },
      recentActivity: auditRes.rows,
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Failed to load admin overview',
    });
  }
};

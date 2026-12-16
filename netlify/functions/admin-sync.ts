import type { Handler } from '@netlify/functions';
import { z } from 'zod';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

const retrySchema = z.object({
  action: z.literal('mark_retry_ready'),
  failureId: z.string().min(1),
});

export const handler: Handler = async (event) => {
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
      targetEntity: 'admin_sync',
      outcome: 'denied',
    });
    return jsonResponse(403, { error: 'Administrator access required' });
  }

  if (event.httpMethod === 'GET') {
    const q = event.queryStringParameters || {};
    const conditions: string[] = ["u.role = 'athlete'"];
    const params: unknown[] = [];

    if (q.userId) {
      params.push(q.userId);
      conditions.push(`u.id = $${params.length}`);
    }
    if (q.status && q.status !== 'all') {
      params.push(q.status);
      conditions.push(`COALESCE(s.status, 'idle') = $${params.length}`);
    }
    if (q.from) {
      params.push(q.from);
      conditions.push(`s.last_sync_at >= $${params.length}::timestamptz`);
    }
    if (q.to) {
      params.push(`${q.to}T23:59:59.999Z`);
      conditions.push(`s.last_sync_at <= $${params.length}::timestamptz`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    try {
      const [athletesRes, failuresRes, opsCountRes] = await Promise.all([
        pool.query(
          `SELECT u.id AS user_id, u.name, u.email, u.status AS account_status,
                  COALESCE(s.last_sync_at, (SELECT MAX(processed_at) FROM sync_operations_log l WHERE l.user_id = u.id)) AS last_sync_at,
                  COALESCE(s.pending_count, 0)::int AS pending_count,
                  COALESCE(s.failed_count, 0)::int AS failed_count,
                  COALESCE(s.retry_count, 0)::int AS retry_count,
                  COALESCE(s.conflict_count, 0)::int AS conflict_count,
                  s.latest_error,
                  COALESCE(s.status, CASE WHEN EXISTS (SELECT 1 FROM sync_operations_log l WHERE l.user_id = u.id) THEN 'synced' ELSE 'idle' END) AS sync_status,
                  (SELECT COUNT(*)::int FROM sync_operations_log l WHERE l.user_id = u.id) AS total_synced_ops
           FROM users u
           LEFT JOIN sync_device_status s ON s.user_id = u.id
           ${whereClause}
           ORDER BY u.created_at ASC`,
          params
        ),
        pool.query(
          `SELECT f.id, f.op_id, f.user_id, u.email AS user_email, f.entity_type, f.entity_id,
                  f.operation, f.error_message, f.retry_count, f.resolved, f.created_at, f.updated_at
           FROM sync_operation_failures f
           JOIN users u ON u.id = f.user_id
           ORDER BY f.resolved ASC, f.created_at DESC
           LIMIT 100`
        ),
        pool.query(
          `SELECT op_id, user_id, entity_type, entity_id, operation, processed_at
           FROM sync_operations_log
           ORDER BY processed_at DESC
           LIMIT 30`
        ),
      ]);

      return jsonResponse(200, {
        athletes: athletesRes.rows,
        failures: failuresRes.rows,
        recentOperations: opsCountRes.rows,
      });
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'Failed to load sync monitor data',
      });
    }
  }

  if (event.httpMethod === 'POST') {
    const parsed = retrySchema.safeParse(JSON.parse(event.body || '{}'));
    if (!parsed.success) {
      return jsonResponse(400, { error: 'Invalid sync retry payload' });
    }
    try {
      const res = await pool.query(
        `UPDATE sync_operation_failures
         SET retry_count = retry_count + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING id, op_id, user_id, entity_type, entity_id, retry_count`,
        [parsed.data.failureId]
      );
      if (res.rows.length === 0) {
        return jsonResponse(404, { error: 'Sync failure record not found' });
      }
      const row = res.rows[0];
      await recordAuditEvent(pool, {
        actorId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        actionType: 'SYNC_RETRY',
        targetEntity: 'sync_operation_failure',
        targetId: row.id,
        outcome: 'success',
        metadata: { opId: row.op_id, userId: row.user_id, retryCount: row.retry_count },
      });
      return jsonResponse(200, { ok: true, failure: row });
    } catch (err) {
      return jsonResponse(500, { error: err instanceof Error ? err.message : 'Retry update failed' });
    }
  }

  return jsonResponse(405, { error: 'Method not allowed' });
};

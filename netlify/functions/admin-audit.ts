import type { Handler } from '@netlify/functions';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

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
      targetEntity: 'audit_logs',
      outcome: 'denied',
    });
    return jsonResponse(403, { error: 'Administrator access required' });
  }

  const q = event.queryStringParameters || {};
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q.from) {
    params.push(q.from);
    conditions.push(`created_at >= $${params.length}::timestamptz`);
  }
  if (q.to) {
    params.push(`${q.to}T23:59:59.999Z`);
    conditions.push(`created_at <= $${params.length}::timestamptz`);
  }
  if (q.actor) {
    params.push(`%${q.actor}%`);
    conditions.push(`(actor_email ILIKE $${params.length} OR actor_id ILIKE $${params.length})`);
  }
  if (q.actionType) {
    params.push(q.actionType);
    conditions.push(`action_type = $${params.length}`);
  }
  if (q.outcome) {
    params.push(q.outcome);
    conditions.push(`outcome = $${params.length}`);
  }
  if (q.q) {
    params.push(`%${q.q}%`);
    conditions.push(
      `(id ILIKE $${params.length} OR COALESCE(actor_email,'') ILIKE $${params.length} OR action_type ILIKE $${params.length} OR COALESCE(target_entity,'') ILIKE $${params.length} OR COALESCE(target_id,'') ILIKE $${params.length})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const page = Math.max(1, Number(q.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(q.pageSize || 25)));
  const offset = (page - 1) * pageSize;

  try {
    if (q.format === 'csv') {
      const exportRes = await pool.query(
        `SELECT id, created_at, actor_id, actor_email, actor_role, action_type, target_entity, target_id, outcome, metadata
         FROM audit_logs ${whereClause}
         ORDER BY created_at DESC
         LIMIT 2000`,
        params
      );
      await recordAuditEvent(pool, {
        actorId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        actionType: 'DATA_EXPORT',
        targetEntity: 'audit_logs',
        outcome: 'success',
        metadata: { rowCount: exportRes.rows.length, format: 'csv' },
      });

      const header = ['id', 'created_at_utc', 'actor_id', 'actor_email', 'actor_role', 'action_type', 'target_entity', 'target_id', 'outcome', 'metadata'];
      const lines = [
        header.join(','),
        ...exportRes.rows.map((r) =>
          [
            r.id,
            new Date(r.created_at).toISOString(),
            r.actor_id,
            r.actor_email,
            r.actor_role,
            r.action_type,
            r.target_entity,
            r.target_id,
            r.outcome,
            JSON.stringify(r.metadata ?? {}),
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ];
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="stryde-audit-logs.csv"',
          'Cache-Control': 'no-store',
        },
        body: lines.join('\n'),
      };
    }

    const [countRes, rowsRes, actionsRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total FROM audit_logs ${whereClause}`, params),
      pool.query(
        `SELECT id, created_at, actor_id, actor_email, actor_role, action_type, target_entity, target_id, outcome, metadata
         FROM audit_logs ${whereClause}
         ORDER BY created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset]
      ),
      pool.query('SELECT DISTINCT action_type FROM audit_logs ORDER BY action_type'),
    ]);

    return jsonResponse(200, {
      total: countRes.rows[0].total,
      page,
      pageSize,
      actionTypes: actionsRes.rows.map((r) => r.action_type),
      events: rowsRes.rows.map((r) => ({
        id: r.id,
        createdAt: new Date(r.created_at).toISOString(),
        actorId: r.actor_id,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        actionType: r.action_type,
        targetEntity: r.target_entity,
        targetId: r.target_id,
        outcome: r.outcome,
        metadata: r.metadata ?? {},
      })),
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Failed to query audit logs',
    });
  }
};

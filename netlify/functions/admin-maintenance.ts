import type { Handler } from '@netlify/functions';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { jsonResponse, revokeOtherUserSessions, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

const postActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create_backup') }),
  z.object({ action: z.literal('revoke_invitation'), invitationId: z.string().min(1) }),
  z.object({ action: z.literal('revoke_session'), sessionId: z.string().min(1) }),
  z.object({ action: z.literal('force_reauth_user'), userId: z.string().min(1) }),
  z.object({
    action: z.literal('export_data'),
    dataset: z.enum(['athletes', 'workouts', 'programmes', 'audit']),
  }),
]);

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  return [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escapeCsv(r[h])).join(',')),
  ].join('\n');
}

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
      targetEntity: 'admin_maintenance',
      outcome: 'denied',
    });
    return jsonResponse(403, { error: 'Administrator access required' });
  }

  if (event.httpMethod === 'GET') {
    try {
      const dbStart = Date.now();
      await pool.query('SELECT 1');
      const dbLatencyMs = Date.now() - dbStart;

      const [
        sizeRes,
        countsRes,
        invRes,
        sessRes,
        backupRes,
        syncFailRes,
      ] = await Promise.all([
        pool.query('SELECT pg_database_size(current_database())::bigint AS db_size_bytes'),
        pool.query(`
          SELECT
            (SELECT COUNT(*)::int FROM users) AS users_count,
            (SELECT COUNT(*)::int FROM workout_sessions) AS sessions_count,
            (SELECT COUNT(*)::int FROM exercise_logs) AS logs_count,
            (SELECT COUNT(*)::int FROM set_records) AS sets_count,
            (SELECT COUNT(*)::int FROM workout_weeks) AS weeks_count,
            (SELECT COUNT(*)::int FROM audit_logs) AS audit_count,
            (SELECT COUNT(*)::int FROM sync_operations_log) AS sync_ops_count
        `),
        pool.query(`
          SELECT i.id, i.user_id, u.name AS user_name, u.email AS user_email, i.purpose,
                 i.expires_at, i.used_at, i.revoked_at, i.created_at
          FROM user_invitations i
          JOIN users u ON u.id = i.user_id
          ORDER BY i.created_at DESC
          LIMIT 50
        `),
        pool.query(`
          SELECT s.id, s.user_id, u.name AS user_name, u.email AS user_email, u.role AS user_role,
                 s.role_context, s.user_agent, s.created_at, s.last_seen_at, s.expires_at
          FROM user_sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.revoked_at IS NULL AND s.expires_at > NOW()
          ORDER BY s.last_seen_at DESC
          LIMIT 50
        `),
        pool.query(`
          SELECT id, created_at, completed_at, triggered_by, status, verified, size_bytes, record_counts, checksum_sha256, error_message
          FROM system_backups
          ORDER BY created_at DESC
          LIMIT 20
        `),
        pool.query('SELECT COUNT(*)::int AS unresolved FROM sync_operation_failures WHERE resolved = FALSE'),
      ]);

      const migrationFiles = fs.existsSync('db/migrations')
        ? fs.readdirSync('db/migrations').filter((f) => f.endsWith('.sql')).sort()
        : [];

      const counts = countsRes.rows[0];
      const unresolvedSyncFailures = syncFailRes.rows[0].unresolved;

      return jsonResponse(200, {
        health: {
          api: 'healthy',
          functions: 'healthy',
          database: 'healthy',
          dbLatencyMs,
          authService: 'healthy',
          syncService: unresolvedSyncFailures > 0 ? 'degraded' : 'healthy',
          appVersion: '1.0.0',
          pwaVersion: 'sw-v2',
          checkedAt: new Date().toISOString(),
        },
        database: {
          schemaVersion: migrationFiles[migrationFiles.length - 1] ?? 'unknown',
          migrationsApplied: migrationFiles,
          sizeBytes: Number(sizeRes.rows[0].db_size_bytes || 0),
          tables: counts,
        },
        invitations: invRes.rows.map((r) => ({
          id: r.id,
          userId: r.user_id,
          userName: r.user_name,
          userEmail: r.user_email,
          purpose: r.purpose,
          expiresAt: r.expires_at,
          usedAt: r.used_at,
          revokedAt: r.revoked_at,
          createdAt: r.created_at,
          status: r.revoked_at
            ? 'revoked'
            : r.used_at
            ? 'accepted'
            : new Date(r.expires_at).getTime() <= Date.now()
            ? 'expired'
            : 'pending',
        })),
        sessions: sessRes.rows.map((r) => ({
          id: r.id,
          userId: r.user_id,
          userName: r.user_name,
          userEmail: r.user_email,
          userRole: r.user_role,
          roleContext: r.role_context,
          userAgent: r.user_agent || 'Unknown browser',
          createdAt: r.created_at,
          lastSeenAt: r.last_seen_at,
          expiresAt: r.expires_at,
          isCurrent: r.id === auth.sessionId,
        })),
        backups: backupRes.rows,
      });
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'Failed to load maintenance diagnostics',
      });
    }
  }

  if (event.httpMethod === 'POST') {
    const parsed = postActionSchema.safeParse(JSON.parse(event.body || '{}'));
    if (!parsed.success) {
      return jsonResponse(400, { error: 'Invalid maintenance action payload' });
    }

    const body = parsed.data;
    try {
      if (body.action === 'create_backup') {
        const backupId = `bkp-${crypto.randomUUID()}`;
        const [users, plans, templates, weeks, scheduled, sessions, logs, sets] = await Promise.all([
          pool.query('SELECT id, name, email, role, status, has_athlete_access, created_at FROM users ORDER BY created_at'),
          pool.query('SELECT * FROM workout_plans'),
          pool.query('SELECT * FROM workout_templates'),
          pool.query('SELECT * FROM workout_weeks'),
          pool.query('SELECT * FROM scheduled_workouts'),
          pool.query('SELECT * FROM workout_sessions'),
          pool.query('SELECT * FROM exercise_logs'),
          pool.query('SELECT * FROM set_records'),
        ]);

        const snapshot = {
          backupId,
          createdAt: new Date().toISOString(),
          users: users.rows,
          workoutPlans: plans.rows,
          workoutTemplates: templates.rows,
          workoutWeeks: weeks.rows,
          scheduledWorkouts: scheduled.rows,
          workoutSessions: sessions.rows,
          exerciseLogs: logs.rows,
          setRecords: sets.rows,
        };
        const serialized = JSON.stringify(snapshot, null, 2);
        const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
        const sizeBytes = Buffer.byteLength(serialized, 'utf8');

        const backupDir = path.resolve('/tmp/stryde-backups');
        fs.mkdirSync(backupDir, { recursive: true });
        const filePath = path.join(backupDir, `${backupId}.json`);
        fs.writeFileSync(filePath, serialized, 'utf8');
        const verified = fs.existsSync(filePath) && fs.statSync(filePath).size === sizeBytes;

        const recordCounts = {
          users: users.rows.length,
          weeks: weeks.rows.length,
          sessions: sessions.rows.length,
          logs: logs.rows.length,
          sets: sets.rows.length,
        };

        await pool.query(
          `INSERT INTO system_backups (id, completed_at, triggered_by, status, verified, size_bytes, record_counts, checksum_sha256, storage_location)
           VALUES ($1, NOW(), $2, $3, $4, $5, $6::jsonb, $7, $8)`,
          [
            backupId,
            auth.userId,
            verified ? 'completed' : 'failed',
            verified,
            sizeBytes,
            JSON.stringify(recordCounts),
            checksum,
            filePath,
          ]
        );

        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'BACKUP_CREATE',
          targetEntity: 'system_backup',
          targetId: backupId,
          outcome: verified ? 'success' : 'failure',
          metadata: { sizeBytes, verified, recordCounts },
        });

        return jsonResponse(201, {
          ok: verified,
          backup: {
            id: backupId,
            status: verified ? 'completed' : 'failed',
            verified,
            sizeBytes,
            checksumSha256: checksum,
            recordCounts,
            completedAt: new Date().toISOString(),
          },
        });
      }

      if (body.action === 'revoke_invitation') {
        const res = await pool.query(
          `UPDATE user_invitations
           SET revoked_at = NOW(), revoked_by = $2
           WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL
           RETURNING id, user_id`,
          [body.invitationId, auth.userId]
        );
        if (res.rows.length === 0) {
          return jsonResponse(404, { error: 'Pending invitation not found or already used/revoked' });
        }
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'INVITATION_REVOKE',
          targetEntity: 'user_invitation',
          targetId: body.invitationId,
          outcome: 'success',
          metadata: { targetUserId: res.rows[0].user_id },
        });
        return jsonResponse(200, { ok: true });
      }

      if (body.action === 'revoke_session') {
        const res = await pool.query(
          `UPDATE user_sessions
           SET revoked_at = NOW(), revoked_by = $2, revoke_reason = 'admin_revoked'
           WHERE id = $1 AND revoked_at IS NULL
           RETURNING id, user_id`,
          [body.sessionId, auth.userId]
        );
        if (res.rows.length === 0) {
          return jsonResponse(404, { error: 'Active session not found' });
        }
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'SESSION_REVOKE',
          targetEntity: 'user_session',
          targetId: body.sessionId,
          outcome: 'success',
          metadata: { targetUserId: res.rows[0].user_id },
        });
        return jsonResponse(200, { ok: true });
      }

      if (body.action === 'force_reauth_user') {
        const count = await revokeOtherUserSessions(
          pool,
          body.userId,
          undefined,
          auth.userId,
          'admin_forced_reauth'
        );
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'SESSION_REVOKE',
          targetEntity: 'user',
          targetId: body.userId,
          outcome: 'success',
          metadata: { revokedCount: count, forcedReauth: true },
        });
        return jsonResponse(200, { ok: true, revokedCount: count });
      }

      if (body.action === 'export_data') {
        let csv = '';
        let filename = `stryde-${body.dataset}.csv`;
        if (body.dataset === 'athletes') {
          const r = await pool.query(
            `SELECT id, name, email, role, status, has_athlete_access, created_at, last_login_at
             FROM users ORDER BY created_at`
          );
          csv = toCsv(
            ['id', 'name', 'email', 'role', 'status', 'has_athlete_access', 'created_at', 'last_login_at'],
            r.rows
          );
        } else if (body.dataset === 'workouts') {
          const r = await pool.query(
            `SELECT ws.id AS session_id, ws.user_id, ws.title, ws.week_number, ws.session_date, ws.status,
                    el.exercise_name, sr.set_number, el.working_weight_kg, sr.raw_reps
             FROM workout_sessions ws
             LEFT JOIN exercise_logs el ON el.session_id = ws.id
             LEFT JOIN set_records sr ON sr.exercise_log_id = el.id
             ORDER BY ws.session_date DESC, el.order_index ASC, sr.set_number ASC
             LIMIT 5000`
          );
          csv = toCsv(
            ['session_id', 'user_id', 'title', 'week_number', 'session_date', 'status', 'exercise_name', 'set_number', 'working_weight_kg', 'raw_reps'],
            r.rows
          );
        } else if (body.dataset === 'programmes') {
          const r = await pool.query(
            `SELECT id, user_id, week_number, name, start_date, end_date, status, created_at
             FROM workout_weeks ORDER BY week_number`
          );
          csv = toCsv(
            ['id', 'user_id', 'week_number', 'name', 'start_date', 'end_date', 'status', 'created_at'],
            r.rows
          );
        } else {
          const r = await pool.query(
            `SELECT id, created_at, actor_id, actor_email, actor_role, action_type, target_entity, target_id, outcome
             FROM audit_logs ORDER BY created_at DESC LIMIT 2000`
          );
          csv = toCsv(
            ['id', 'created_at', 'actor_id', 'actor_email', 'actor_role', 'action_type', 'target_entity', 'target_id', 'outcome'],
            r.rows
          );
        }

        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'DATA_EXPORT',
          targetEntity: body.dataset,
          outcome: 'success',
          metadata: { format: 'csv' },
        });

        return jsonResponse(200, { ok: true, filename, csv });
      }
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'Maintenance action failed',
      });
    }
  }

  return jsonResponse(405, { error: 'Method not allowed' });
};

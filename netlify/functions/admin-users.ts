import type { Handler } from '@netlify/functions';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  hashPassword,
  jsonResponse,
  revokeOtherUserSessions,
  verifyActiveSession,
} from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { withTransaction, getPool } from './_lib/db';

const createAthleteSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  status: z.enum(['active', 'deactivated']).default('active'),
});

const updateAthleteSchema = z.object({
  userId: z.string().min(1),
  action: z.enum(['update', 'reset_password', 'revoke_sessions']),
  name: z.string().min(2).max(80).optional(),
  email: z.string().email().optional(),
  status: z.enum(['active', 'deactivated']).optional(),
  hasAthleteAccess: z.boolean().optional(),
});

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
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
      targetEntity: 'admin_users',
      outcome: 'denied',
    });
    return jsonResponse(403, { error: 'Forbidden: Administrator privileges required' });
  }

  try {
    if (event.httpMethod === 'GET') {
      const res = await pool.query(
        `SELECT u.id, u.name, u.email, u.role, u.status, u.has_athlete_access,
                u.created_at, u.updated_at, u.last_login_at, u.password_changed_at,
                (SELECT COUNT(*)::int FROM user_sessions s
                 WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_session_count
         FROM users u
         ORDER BY u.created_at ASC`
      );
      const users = res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.role,
        status: r.status ?? 'active',
        hasAthleteAccess: Boolean(r.has_athlete_access || r.role === 'athlete'),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        lastLoginAt: r.last_login_at,
        passwordChangedAt: r.password_changed_at,
        activeSessionCount: r.active_session_count ?? 0,
      }));
      return jsonResponse(200, { users });
    }

    if (event.httpMethod === 'POST') {
      const parsed = createAthleteSchema.safeParse(JSON.parse(event.body || '{}'));
      if (!parsed.success) {
        return jsonResponse(400, { error: 'Invalid athlete provisioning payload', issues: parsed.error.issues });
      }

      const { name, email, status } = parsed.data;
      const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
      if (existing.rows.length > 0) {
        return jsonResponse(409, { error: 'An account with this email already exists' });
      }

      const userId = `user-${crypto.randomUUID()}`;
      const lockedHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256(rawToken);
      const inviteId = `inv-${crypto.randomUUID()}`;
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const created = await withTransaction(async (client) => {
        const userRes = await client.query(
          `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
           VALUES ($1, $2, $3, $4, 'athlete', $5, TRUE)
           RETURNING id, name, email, role, status, has_athlete_access, created_at`,
          [userId, name.trim(), email.toLowerCase(), lockedHash, status]
        );
        await client.query(
          `INSERT INTO user_invitations (id, user_id, token_hash, purpose, expires_at, created_by)
           VALUES ($1, $2, $3, 'invite', $4, $5)`,
          [inviteId, userId, tokenHash, expiresAt, auth.userId]
        );
        await recordAuditEvent(client, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'ACCOUNT_CREATE',
          targetEntity: 'user',
          targetId: userId,
          outcome: 'success',
          metadata: { email: email.toLowerCase(), status },
        });
        await recordAuditEvent(client, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'INVITATION_CREATE',
          targetEntity: 'user_invitation',
          targetId: inviteId,
          outcome: 'success',
          metadata: { targetUserId: userId, purpose: 'invite', expiresAt },
        });
        return userRes.rows[0];
      });

      return jsonResponse(201, {
        user: {
          id: created.id,
          name: created.name,
          email: created.email,
          role: created.role,
          status: created.status,
          hasAthleteAccess: Boolean(created.has_athlete_access),
          createdAt: created.created_at,
        },
        invitation: {
          token: rawToken,
          expiresAt,
          invitePath: `/invite?token=${rawToken}`,
        },
      });
    }

    if (event.httpMethod === 'PATCH') {
      const parsed = updateAthleteSchema.safeParse(JSON.parse(event.body || '{}'));
      if (!parsed.success) {
        return jsonResponse(400, { error: 'Invalid update payload', issues: parsed.error.issues });
      }

      const { userId, action, name, email, status, hasAthleteAccess } = parsed.data;
      const targetRes = await pool.query('SELECT id, email, role, status FROM users WHERE id = $1', [userId]);
      if (targetRes.rows.length === 0) {
        return jsonResponse(404, { error: 'Account not found' });
      }
      const prev = targetRes.rows[0];

      if (action === 'revoke_sessions') {
        const revokedCount = await revokeOtherUserSessions(
          pool,
          userId,
          userId === auth.userId ? auth.sessionId : undefined,
          auth.userId,
          'admin_revoked_user_sessions'
        );
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'SESSION_REVOKE',
          targetEntity: 'user',
          targetId: userId,
          outcome: 'success',
          metadata: { revokedCount },
        });
        return jsonResponse(200, { ok: true, revokedCount });
      }

      if (action === 'reset_password') {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256(rawToken);
        const inviteId = `inv-${crypto.randomUUID()}`;
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        await withTransaction(async (client) => {
          await client.query(
            `UPDATE user_invitations SET used_at = NOW()
             WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
            [userId]
          );
          await client.query(
            `INSERT INTO user_invitations (id, user_id, token_hash, purpose, expires_at, created_by)
             VALUES ($1, $2, $3, 'password_reset', $4, $5)`,
            [inviteId, userId, tokenHash, expiresAt, auth.userId]
          );
          await recordAuditEvent(client, {
            actorId: auth.userId,
            actorEmail: auth.email,
            actorRole: auth.role,
            actionType: 'PASSWORD_RESET_REQUEST',
            targetEntity: 'user',
            targetId: userId,
            outcome: 'success',
            metadata: { inviteId, expiresAt },
          });
        });

        return jsonResponse(200, {
          resetInvitation: {
            token: rawToken,
            expiresAt,
            invitePath: `/invite?token=${rawToken}`,
          },
        });
      }

      if (userId === auth.userId && status === 'deactivated') {
        return jsonResponse(400, { error: 'Cannot deactivate your own active administrator account' });
      }

      const updated = await pool.query(
        `UPDATE users SET
           name = COALESCE($2, name),
           email = COALESCE($3, email),
           status = COALESCE($4, status),
           has_athlete_access = COALESCE($5, has_athlete_access),
           updated_at = NOW()
         WHERE id = $1
         RETURNING id, name, email, role, status, has_athlete_access, created_at, updated_at, last_login_at`,
        [
          userId,
          name?.trim() ?? null,
          email?.toLowerCase() ?? null,
          status ?? null,
          typeof hasAthleteAccess === 'boolean' ? hasAthleteAccess : null,
        ]
      );

      const u = updated.rows[0];
      if (status && status !== prev.status) {
        if (status === 'deactivated') {
          await revokeOtherUserSessions(pool, userId, undefined, auth.userId, 'account_deactivated');
        }
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: status === 'deactivated' ? 'ACCOUNT_DEACTIVATE' : 'ACCOUNT_REACTIVATE',
          targetEntity: 'user',
          targetId: userId,
          outcome: 'success',
          metadata: { previousStatus: prev.status, newStatus: status },
        });
      } else {
        await recordAuditEvent(pool, {
          actorId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          actionType: 'ACCOUNT_UPDATE',
          targetEntity: 'user',
          targetId: userId,
          outcome: 'success',
          metadata: {
            updatedName: Boolean(name),
            updatedEmail: Boolean(email),
            updatedAthleteAccess: typeof hasAthleteAccess === 'boolean' ? hasAthleteAccess : undefined,
          },
        });
      }

      return jsonResponse(200, {
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          status: u.status,
          hasAthleteAccess: Boolean(u.has_athlete_access || u.role === 'athlete'),
          createdAt: u.created_at,
          updatedAt: u.updated_at,
          lastLoginAt: u.last_login_at,
        },
      });
    }

    return jsonResponse(405, { error: 'Method not allowed' });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Admin operation failed',
    });
  }
};

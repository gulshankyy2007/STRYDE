import type { Handler } from '@netlify/functions';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  buildSessionCookie,
  createServerSession,
  hashPassword,
  isHttpsRequest,
  jsonResponse,
  signAuthToken,
} from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool, withTransaction } from './_lib/db';
import {
  checkRateLimit,
  clearRateLimit,
  extractClientIp,
  hashRateKey,
  rateLimitResponse,
  recordRateLimitFailure,
} from './_lib/rateLimit';

const INVITE_IP_POLICY = {
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  blockDurationMs: 15 * 60 * 1000,
};

const acceptInviteSchema = z.object({
  token: z.string().min(16),
  password: z.string().min(8).max(128),
});

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const pool = getPool();
    const clientIp = extractClientIp(event.headers);
    const ipKey = hashRateKey('invite:ip', clientIp);
    const limit = await checkRateLimit(pool, ipKey, INVITE_IP_POLICY);
    if (!limit.allowed) {
      return rateLimitResponse(
        limit.retryAfterSeconds,
        'Too many invitation attempts. Please try again later.'
      );
    }

    const parsed = acceptInviteSchema.safeParse(JSON.parse(event.body || '{}'));
    if (!parsed.success) {
      await recordRateLimitFailure(pool, ipKey, INVITE_IP_POLICY);
      return jsonResponse(400, {
        error: 'Password must be at least 8 characters and a valid invitation token is required.',
      });
    }

    const { token, password } = parsed.data;
    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    const result = await withTransaction(async (client) => {
      const invRes = await client.query(
        `SELECT i.id AS invite_id, i.user_id, i.purpose, i.expires_at, i.used_at, i.revoked_at,
                u.name, u.email, u.role, u.status, u.has_athlete_access, u.created_at
         FROM user_invitations i
         JOIN users u ON u.id = i.user_id
         WHERE i.token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (invRes.rows.length === 0) {
        return { error: 'Invalid or unknown invitation token', status: 404 as const };
      }

      const row = invRes.rows[0];
      if (row.revoked_at) {
        return { error: 'This invitation link has been revoked by an administrator', status: 410 as const };
      }
      if (row.used_at) {
        return { error: 'This invitation link has already been used', status: 410 as const };
      }
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return { error: 'This invitation link has expired. Request a new one from your administrator.', status: 410 as const };
      }
      if (row.status === 'deactivated') {
        return { error: 'This account is currently deactivated', status: 403 as const };
      }

      const passwordHash = await hashPassword(password);
      await client.query(
        `UPDATE users
         SET password_hash = $1, password_changed_at = NOW(), last_login_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [passwordHash, row.user_id]
      );
      await client.query(
        'UPDATE user_invitations SET used_at = NOW() WHERE id = $1',
        [row.invite_id]
      );

      await recordAuditEvent(client, {
        actorId: row.user_id,
        actorEmail: row.email,
        actorRole: row.role,
        actionType: row.purpose === 'password_reset' ? 'PASSWORD_RESET_COMPLETE' : 'INVITATION_ACCEPT',
        targetEntity: 'user_invitation',
        targetId: row.invite_id,
        outcome: 'success',
      });

      return { user: row };
    });

    if ('error' in result) {
      await recordRateLimitFailure(pool, ipKey, INVITE_IP_POLICY);
      return jsonResponse(result.status, { error: result.error });
    }

    await clearRateLimit(pool, ipKey);
    const u = result.user;
    const roleContext: 'athlete' | 'admin' = u.role === 'admin' ? 'admin' : 'athlete';
    const hasAthleteAccess = Boolean(u.has_athlete_access || u.role === 'athlete');
    const sessionId = await createServerSession(
      pool,
      u.user_id,
      roleContext,
      event.headers['user-agent'] || event.headers['User-Agent'] || ''
    );

    const jwt = await signAuthToken({
      userId: u.user_id,
      email: u.email,
      name: u.name,
      role: u.role,
      hasAthleteAccess,
      sessionId,
    });

    const secure = isHttpsRequest(event.headers);
    return jsonResponse(
      200,
      {
        user: {
          id: u.user_id,
          name: u.name,
          email: u.email,
          role: u.role,
          hasAthleteAccess,
          createdAt: u.created_at,
        },
        sessionId,
        roleContext,
      },
      { 'Set-Cookie': buildSessionCookie(jwt, secure) }
    );
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Unable to establish password',
    });
  }
};

import type { Handler } from '@netlify/functions';
import { z } from 'zod';
import {
  hashPassword,
  jsonResponse,
  revokeOtherUserSessions,
  verifyActiveSession,
  verifyPassword,
} from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
  confirmPassword: z.string().min(1),
});

// Simple per-user sliding window rate limiter (max 5 failed/change attempts per 15 min)
const attemptWindow = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (attemptWindow.get(userId) ?? []).filter((ts) => now - ts < WINDOW_MS);
  attemptWindow.set(userId, recent);
  return recent.length < MAX_ATTEMPTS;
}

function recordAttempt(userId: string) {
  const recent = attemptWindow.get(userId) ?? [];
  recent.push(Date.now());
  attemptWindow.set(userId, recent);
}

export const handler: Handler = async (event) => {
  const pool = getPool();
  const session = await verifyActiveSession(
    pool,
    event.headers.authorization || event.headers.Authorization,
    event.headers.cookie || event.headers.Cookie
  );
  if (!session) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  if (event.httpMethod === 'GET') {
    try {
      const res = await pool.query(
        `SELECT id, role_context, user_agent, created_at, last_seen_at, expires_at
         FROM user_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY last_seen_at DESC`,
        [session.userId]
      );
      return jsonResponse(200, {
        currentSessionId: session.sessionId ?? null,
        sessions: res.rows.map((r) => ({
          id: r.id,
          roleContext: r.role_context,
          userAgent: r.user_agent || 'Unknown browser',
          createdAt: r.created_at,
          lastSeenAt: r.last_seen_at,
          expiresAt: r.expires_at,
          isCurrent: r.id === session.sessionId,
        })),
      });
    } catch (err) {
      return jsonResponse(500, { error: err instanceof Error ? err.message : 'Failed to load sessions' });
    }
  }

  if (event.httpMethod === 'DELETE') {
    try {
      const revokedCount = await revokeOtherUserSessions(
        pool,
        session.userId,
        session.sessionId,
        session.userId,
        'user_revoked_other_sessions'
      );
      await recordAuditEvent(pool, {
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        actionType: 'SESSION_REVOKE',
        targetEntity: 'user_session',
        targetId: session.sessionId ?? null,
        outcome: 'success',
        metadata: { otherSessionsRevoked: revokedCount },
      });
      return jsonResponse(200, { ok: true, otherSessionsRevoked: revokedCount });
    } catch (err) {
      return jsonResponse(500, { error: err instanceof Error ? err.message : 'Failed to revoke other sessions' });
    }
  }

  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  if (!checkRateLimit(session.userId)) {
    return jsonResponse(429, { error: 'Too many password change attempts. Please wait 15 minutes.' });
  }

  const parsed = changePasswordSchema.safeParse(JSON.parse(event.body || '{}'));
  if (!parsed.success) {
    return jsonResponse(400, {
      error: 'New password must be at least 8 characters and all password fields are required.',
    });
  }

  const { currentPassword, newPassword, confirmPassword } = parsed.data;
  if (newPassword !== confirmPassword) {
    return jsonResponse(400, { error: 'New password and confirmation do not match.' });
  }
  if (newPassword === currentPassword) {
    return jsonResponse(400, { error: 'New password must be different from your current password.' });
  }

  try {
    const userRes = await pool.query(
      'SELECT password_hash FROM users WHERE id = $1 LIMIT 1',
      [session.userId]
    );
    if (userRes.rows.length === 0) {
      return jsonResponse(404, { error: 'Account not found' });
    }

    const valid = await verifyPassword(currentPassword, userRes.rows[0].password_hash);
    if (!valid) {
      recordAttempt(session.userId);
      await recordAuditEvent(pool, {
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        actionType: 'PASSWORD_CHANGE',
        targetEntity: 'user',
        targetId: session.userId,
        outcome: 'failure',
        metadata: { reason: 'incorrect_current_password' },
      });
      return jsonResponse(403, { error: 'Current password is incorrect.' });
    }

    const nextHash = await hashPassword(newPassword);
    await pool.query(
      'UPDATE users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2',
      [nextHash, session.userId]
    );

    const revokedCount = await revokeOtherUserSessions(
      pool,
      session.userId,
      session.sessionId,
      session.userId,
      'password_changed'
    );

    await recordAuditEvent(pool, {
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      actionType: 'PASSWORD_CHANGE',
      targetEntity: 'user',
      targetId: session.userId,
      outcome: 'success',
      metadata: { otherSessionsRevoked: revokedCount },
    });

    return jsonResponse(200, {
      ok: true,
      otherSessionsRevoked: revokedCount,
      message: 'Password updated and other active sessions revoked.',
    });
  } catch (err) {
    return jsonResponse(500, { error: err instanceof Error ? err.message : 'Password change failed' });
  }
};

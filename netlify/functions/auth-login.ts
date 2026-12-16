import type { Handler } from '@netlify/functions';
import { z } from 'zod';
import {
  buildSessionCookie,
  createServerSession,
  isHttpsRequest,
  jsonResponse,
  signAuthToken,
  verifyPassword,
} from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const parsed = loginSchema.safeParse(JSON.parse(event.body || '{}'));
    if (!parsed.success) {
      return jsonResponse(400, { error: 'Invalid credentials payload' });
    }

    const { email, password } = parsed.data;
    const pool = getPool();
    const res = await pool.query(
      `SELECT id, name, email, password_hash, role, status, has_athlete_access, created_at
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );

    if (res.rows.length === 0) {
      await recordAuditEvent(pool, {
        actorEmail: email.toLowerCase(),
        actorRole: 'anonymous',
        actionType: 'LOGIN_FAILED',
        targetEntity: 'user',
        outcome: 'failure',
        metadata: { reason: 'unknown_email' },
      });
      return jsonResponse(401, { error: 'Invalid email or password' });
    }

    const user = res.rows[0];
    if (user.status === 'deactivated') {
      await recordAuditEvent(pool, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: 'LOGIN_FAILED',
        targetEntity: 'user',
        targetId: user.id,
        outcome: 'denied',
        metadata: { reason: 'account_deactivated' },
      });
      return jsonResponse(403, { error: 'This account has been deactivated. Contact a STRYDE administrator.' });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      await recordAuditEvent(pool, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: 'LOGIN_FAILED',
        targetEntity: 'user',
        targetId: user.id,
        outcome: 'failure',
        metadata: { reason: 'invalid_password' },
      });
      return jsonResponse(401, { error: 'Invalid email or password' });
    }

    const roleContext: 'athlete' | 'admin' = user.role === 'admin' ? 'admin' : 'athlete';
    const hasAthleteAccess = Boolean(user.has_athlete_access || user.role === 'athlete');
    const userAgent = event.headers['user-agent'] || event.headers['User-Agent'] || '';
    const sessionId = await createServerSession(pool, user.id, roleContext, userAgent);

    await pool.query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [user.id]);

    const token = await signAuthToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      hasAthleteAccess,
      sessionId,
    });

    await recordAuditEvent(pool, {
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: 'LOGIN_SUCCESS',
      targetEntity: 'user_session',
      targetId: sessionId,
      outcome: 'success',
      metadata: { roleContext },
    });

    const secure = isHttpsRequest(event.headers);
    return jsonResponse(
      200,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          hasAthleteAccess,
          createdAt: user.created_at,
        },
        sessionId,
        roleContext,
      },
      { 'Set-Cookie': buildSessionCookie(token, secure) }
    );
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Authentication failed',
    });
  }
};

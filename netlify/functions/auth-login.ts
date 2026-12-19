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
import { classifyDatabaseError, getPool } from './_lib/db';
import {
  checkRateLimit,
  clearRateLimit,
  extractClientIp,
  hashRateKey,
  rateLimitResponse,
  recordRateLimitFailure,
} from './_lib/rateLimit';

const LOGIN_ACCOUNT_POLICY = {
  windowMs: 15 * 60 * 1000,
  maxAttempts: 5,
  blockDurationMs: 15 * 60 * 1000,
};

const LOGIN_IP_POLICY = {
  windowMs: 15 * 60 * 1000,
  maxAttempts: 20,
  blockDurationMs: 15 * 60 * 1000,
};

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
    const normalizedEmail = email.trim().toLowerCase();
    const clientIp = extractClientIp(event.headers);
    const acctKey = hashRateKey('login:acct', `${clientIp}:${normalizedEmail}`);
    const ipKey = hashRateKey('login:ip', clientIp);

    const pool = getPool();
    const [acctLimit, ipLimit] = await Promise.all([
      checkRateLimit(pool, acctKey, LOGIN_ACCOUNT_POLICY),
      checkRateLimit(pool, ipKey, LOGIN_IP_POLICY),
    ]);
    if (!acctLimit.allowed || !ipLimit.allowed) {
      const retryAfter = Math.max(acctLimit.retryAfterSeconds, ipLimit.retryAfterSeconds);
      return rateLimitResponse(retryAfter, 'Too many sign-in attempts. Please try again later.');
    }

    const res = await pool.query(
      `SELECT id, name, email, password_hash, role, status, has_athlete_access, created_at
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [normalizedEmail]
    );

    if (res.rows.length === 0) {
      await Promise.all([
        recordRateLimitFailure(pool, acctKey, LOGIN_ACCOUNT_POLICY),
        recordRateLimitFailure(pool, ipKey, LOGIN_IP_POLICY),
      ]);
      await recordAuditEvent(pool, {
        actorEmail: normalizedEmail,
        actorRole: 'anonymous',
        actionType: 'LOGIN_FAILED',
        targetEntity: 'user',
        outcome: 'failure',
        metadata: { reason: 'unknown_email' },
      });
      return jsonResponse(401, { error: 'Invalid email or password' });
    }

    const user = res.rows[0];
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      await Promise.all([
        recordRateLimitFailure(pool, acctKey, LOGIN_ACCOUNT_POLICY),
        recordRateLimitFailure(pool, ipKey, LOGIN_IP_POLICY),
      ]);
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

    await clearRateLimit(pool, acctKey);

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
    const classified = classifyDatabaseError(err);
    console.error(`[auth-login] ${classified.category}`);
    return jsonResponse(classified.statusCode, {
      error: classified.publicMessage,
    });
  }
};

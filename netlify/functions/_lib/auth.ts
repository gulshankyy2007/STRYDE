import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import type { Pool, PoolClient } from 'pg';

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET environment variable must be set (min 16 characters)');
  }
  return new TextEncoder().encode(secret);
}

export interface AuthTokenPayload {
  userId: string;
  email: string;
  name: string;
  role: 'athlete' | 'admin';
  hasAthleteAccess?: boolean;
  sessionId?: string;
}

export async function signAuthToken(payload: AuthTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(getSecret());
}

export function extractCookieToken(cookieHeader: string | undefined, name = 'stryde_session'): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export async function verifyAuthToken(
  authHeader: string | undefined,
  cookieHeader?: string | undefined
): Promise<AuthTokenPayload | null> {
  let token: string | null = extractCookieToken(cookieHeader);
  if (!token && authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim() || null;
  }
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (typeof payload.userId !== 'string' || typeof payload.email !== 'string') {
      return null;
    }
    return {
      userId: payload.userId,
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : 'Athlete',
      role: payload.role === 'admin' ? 'admin' : 'athlete',
      hasAthleteAccess:
        typeof payload.hasAthleteAccess === 'boolean'
          ? payload.hasAthleteAccess
          : payload.role !== 'admin',
      sessionId: typeof payload.sessionId === 'string' ? payload.sessionId : undefined,
    };
  } catch {
    return null;
  }
}

export async function createServerSession(
  db: Pool | PoolClient,
  userId: string,
  roleContext: 'athlete' | 'admin',
  userAgent?: string | null
): Promise<string> {
  const sessionId = `sid-${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await db.query(
    `INSERT INTO user_sessions (id, user_id, role_context, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, userId, roleContext, (userAgent || '').slice(0, 240), expiresAt]
  );
  return sessionId;
}

export interface VerifiedSessionContext {
  userId: string;
  email: string;
  name: string;
  role: 'athlete' | 'admin';
  hasAthleteAccess: boolean;
  sessionId?: string;
  roleContext: 'athlete' | 'admin';
}

export async function verifyActiveSession(
  db: Pool | PoolClient,
  authHeader: string | undefined,
  cookieHeader?: string | undefined
): Promise<VerifiedSessionContext | null> {
  const tokenPayload = await verifyAuthToken(authHeader, cookieHeader);
  if (!tokenPayload) return null;

  const userRes = await db.query(
    `SELECT id, name, email, role, status, has_athlete_access
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [tokenPayload.userId]
  );
  if (userRes.rows.length === 0 || userRes.rows[0].status !== 'active') {
    return null;
  }
  const u = userRes.rows[0];
  let roleContext: 'athlete' | 'admin' = u.role === 'admin' ? 'admin' : 'athlete';

  if (tokenPayload.sessionId) {
    const sessRes = await db.query(
      `SELECT id, role_context, revoked_at, expires_at
       FROM user_sessions
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [tokenPayload.sessionId, u.id]
    );
    if (sessRes.rows.length === 0) return null;
    const s = sessRes.rows[0];
    if (s.revoked_at || new Date(s.expires_at).getTime() <= Date.now()) {
      return null;
    }
    roleContext = s.role_context === 'admin' && u.role === 'admin' ? 'admin' : 'athlete';
    await db.query('UPDATE user_sessions SET last_seen_at = NOW() WHERE id = $1', [s.id]);
  }

  return {
    userId: u.id,
    email: u.email,
    name: u.name,
    role: u.role === 'admin' ? 'admin' : 'athlete',
    hasAthleteAccess: Boolean(u.has_athlete_access || u.role === 'athlete'),
    sessionId: tokenPayload.sessionId,
    roleContext,
  };
}

export async function revokeSessionById(
  db: Pool | PoolClient,
  sessionId: string,
  revokedBy: string | null,
  reason: string
): Promise<void> {
  await db.query(
    `UPDATE user_sessions
     SET revoked_at = NOW(), revoked_by = $2, revoke_reason = $3
     WHERE id = $1 AND revoked_at IS NULL`,
    [sessionId, revokedBy, reason]
  );
}

export async function revokeOtherUserSessions(
  db: Pool | PoolClient,
  userId: string,
  keepSessionId: string | undefined,
  revokedBy: string | null,
  reason: string
): Promise<number> {
  const res = keepSessionId
    ? await db.query(
        `UPDATE user_sessions
         SET revoked_at = NOW(), revoked_by = $3, revoke_reason = $4
         WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [userId, keepSessionId, revokedBy, reason]
      )
    : await db.query(
        `UPDATE user_sessions
         SET revoked_at = NOW(), revoked_by = $2, revoke_reason = $3
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId, revokedBy, reason]
      );
  return res.rowCount ?? 0;
}

export function isHttpsRequest(headers: Record<string, string | undefined>): boolean {
  const proto = headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'];
  return proto === 'https' || process.env.NODE_ENV === 'production';
}

export function buildSessionCookie(token: string, secure: boolean): string {
  return `stryde_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000${
    secure ? '; Secure' : ''
  }`;
}

export function buildClearSessionCookie(secure: boolean): string {
  return `stryde_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function jsonResponse(
  statusCode: number,
  body: unknown,
  extraHeaders?: Record<string, string>
) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

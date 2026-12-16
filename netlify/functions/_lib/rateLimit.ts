import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { jsonResponse } from './auth';

export interface RateLimitPolicy {
  windowMs: number;
  maxAttempts: number;
  blockDurationMs: number;
}

export interface RateLimitStatus {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function extractClientIp(headers: Record<string, string | undefined> | undefined): string {
  if (!headers) return 'unknown';
  const nfIp = headers['x-nf-client-connection-ip'] || headers['X-Nf-Client-Connection-Ip'];
  if (nfIp && nfIp.trim()) return nfIp.trim();

  const forwarded = headers['x-forwarded-for'] || headers['X-Forwarded-For'];
  if (forwarded && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const clientIp = headers['client-ip'] || headers['Client-Ip'];
  if (clientIp && clientIp.trim()) return clientIp.trim();

  return 'unknown';
}

export function hashRateKey(prefix: string, rawIdentity: string): string {
  const digest = crypto.createHash('sha256').update(rawIdentity).digest('hex');
  return `${prefix}:${digest}`;
}

export async function checkRateLimit(
  db: Pool | PoolClient,
  rateKey: string,
  policy: RateLimitPolicy
): Promise<RateLimitStatus> {
  const res = await db.query(
    `SELECT attempt_count, window_started_at, blocked_until
     FROM auth_rate_limits
     WHERE rate_key = $1
     LIMIT 1`,
    [rateKey]
  );

  if (res.rows.length === 0) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const row = res.rows[0];
  const now = Date.now();
  const blockedUntilMs = row.blocked_until ? new Date(row.blocked_until).getTime() : 0;
  if (blockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntilMs - now) / 1000)),
    };
  }

  const windowStartMs = new Date(row.window_started_at).getTime();
  const windowEndMs = windowStartMs + policy.windowMs;
  if (windowEndMs > now && Number(row.attempt_count) >= policy.maxAttempts) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowEndMs - now) / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordRateLimitFailure(
  db: Pool | PoolClient,
  rateKey: string,
  policy: RateLimitPolicy
): Promise<void> {
  await db.query(
    `INSERT INTO auth_rate_limits (rate_key, attempt_count, window_started_at, blocked_until, updated_at)
     VALUES (
       $1,
       1,
       NOW(),
       CASE WHEN 1 >= $2 THEN NOW() + ($3 * INTERVAL '1 millisecond') ELSE NULL END,
       NOW()
     )
     ON CONFLICT (rate_key) DO UPDATE SET
       attempt_count = CASE
         WHEN auth_rate_limits.window_started_at + ($4 * INTERVAL '1 millisecond') <= NOW()
              AND (auth_rate_limits.blocked_until IS NULL OR auth_rate_limits.blocked_until <= NOW())
         THEN 1
         ELSE auth_rate_limits.attempt_count + 1
       END,
       window_started_at = CASE
         WHEN auth_rate_limits.window_started_at + ($4 * INTERVAL '1 millisecond') <= NOW()
              AND (auth_rate_limits.blocked_until IS NULL OR auth_rate_limits.blocked_until <= NOW())
         THEN NOW()
         ELSE auth_rate_limits.window_started_at
       END,
       blocked_until = CASE
         WHEN (
           CASE
             WHEN auth_rate_limits.window_started_at + ($4 * INTERVAL '1 millisecond') <= NOW()
                  AND (auth_rate_limits.blocked_until IS NULL OR auth_rate_limits.blocked_until <= NOW())
             THEN 1
             ELSE auth_rate_limits.attempt_count + 1
           END
         ) >= $2
         THEN NOW() + ($3 * INTERVAL '1 millisecond')
         ELSE NULL
       END,
       updated_at = NOW()`,
    [rateKey, policy.maxAttempts, policy.blockDurationMs, policy.windowMs]
  );

  // Best-effort occasional cleanup of stale rate-limit rows (>24h old)
  if (Math.random() < 0.02) {
    await db.query(
      `DELETE FROM auth_rate_limits WHERE updated_at < NOW() - INTERVAL '24 hours'`
    );
  }
}

export async function clearRateLimit(db: Pool | PoolClient, rateKey: string): Promise<void> {
  await db.query('DELETE FROM auth_rate_limits WHERE rate_key = $1', [rateKey]);
}

export function rateLimitResponse(retryAfterSeconds: number, message: string) {
  return jsonResponse(
    429,
    { error: message, retryAfterSeconds },
    { 'Retry-After': String(retryAfterSeconds) }
  );
}

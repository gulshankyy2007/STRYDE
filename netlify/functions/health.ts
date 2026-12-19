import type { Handler } from '@netlify/functions';
import { jsonResponse } from './_lib/auth';
import { classifyDatabaseError, getPool, validateDatabaseConfig } from './_lib/db';

export const handler: Handler = async () => {
  const dbStatus = validateDatabaseConfig(process.env.DATABASE_URL);
  const hasJwt = Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16);

  if (!process.env.DATABASE_URL?.trim()) {
    return jsonResponse(200, {
      ok: true,
      mode: 'local-only',
      databaseConfigured: false,
      authConfigured: hasJwt,
    });
  }

  if (!dbStatus.ok) {
    return jsonResponse(503, {
      ok: false,
      mode: 'degraded',
      databaseConfigured: false,
      authConfigured: hasJwt,
      error: dbStatus.reason || 'Database configuration is invalid.',
    });
  }

  try {
    await getPool().query('SELECT 1');
    return jsonResponse(200, {
      ok: true,
      mode: 'cloud',
      databaseConfigured: true,
      authConfigured: hasJwt,
    });
  } catch (err) {
    const classified = classifyDatabaseError(err);
    console.error(`[health] ${classified.category}`);
    return jsonResponse(503, {
      ok: false,
      mode: 'degraded',
      databaseConfigured: true,
      authConfigured: hasJwt,
      error:
        classified.category === 'db_auth_error'
          ? 'Database authentication failed. Check DATABASE_URL credentials.'
          : classified.category === 'db_connection_error'
            ? 'Database connection unavailable.'
            : 'Database health check failed.',
    });
  }
};

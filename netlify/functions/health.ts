import type { Handler } from '@netlify/functions';
import { jsonResponse } from './_lib/auth';
import { getPool } from './_lib/db';

export const handler: Handler = async () => {
  const hasDb = Boolean(process.env.DATABASE_URL);
  const hasJwt = Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16);

  if (!hasDb) {
    return jsonResponse(200, {
      ok: true,
      mode: 'local-only',
      databaseConfigured: false,
      authConfigured: hasJwt,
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
    return jsonResponse(503, {
      ok: false,
      mode: 'degraded',
      databaseConfigured: true,
      authConfigured: hasJwt,
      error: err instanceof Error ? err.message : 'Database connection error',
    });
  }
};

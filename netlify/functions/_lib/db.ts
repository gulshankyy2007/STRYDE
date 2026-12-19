import { Pool, type PoolClient } from 'pg';

export type PgSslConfig = false | { rejectUnauthorized: true; ca?: string };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function buildSslConfig(
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): PgSslConfig {
  let hostname = '';
  let sslMode = '';
  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname.toLowerCase();
    sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  } catch {
    hostname = '';
    sslMode = '';
  }

  const isLocalHost = LOCAL_HOSTS.has(hostname);
  const isProduction = env.CONTEXT === 'production' || env.NODE_ENV === 'production';
  const wantsPlaintext = env.DATABASE_SSL === 'false' || sslMode === 'disable';

  if (wantsPlaintext) {
    if (isProduction || !isLocalHost) {
      throw new Error(
        'Refusing to disable PostgreSQL TLS for production or non-local database connections.'
      );
    }
    return false;
  }

  const rawCa = env.DATABASE_SSL_CA?.trim();
  if (rawCa) {
    return {
      rejectUnauthorized: true,
      ca: rawCa.replace(/\\n/g, '\n'),
    };
  }

  return { rejectUnauthorized: true };
}

export interface DatabaseConfigStatus {
  ok: boolean;
  reason?: string;
  hasPassword?: boolean;
  isLocalHost?: boolean;
}

/**
 * Validates DATABASE_URL structure without ever exposing secrets, passwords, or URLs.
 */
export function validateDatabaseConfig(connectionString?: string): DatabaseConfigStatus {
  const raw = connectionString?.trim() ?? '';
  if (!raw) {
    return { ok: false, reason: 'DATABASE_URL environment variable is not configured.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'DATABASE_URL is not a valid PostgreSQL connection URL.' };
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return {
      ok: false,
      reason: 'DATABASE_URL must use the postgres:// or postgresql:// protocol.',
    };
  }
  const hostname = parsed.hostname.toLowerCase();
  return {
    ok: true,
    hasPassword: parsed.password.length > 0,
    isLocalHost: LOCAL_HOSTS.has(hostname),
  };
}

/**
 * Classifies PostgreSQL / configuration / SASL errors into a safe public message
 * so internal database details are never leaked to end users.
 */
export function classifyDatabaseError(err: unknown): {
  isDatabaseFailure: boolean;
  statusCode: number;
  publicMessage: string;
  category: string;
} {
  const message = err instanceof Error ? err.message : '';
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';

  if (
    message.includes('DATABASE_URL') ||
    message.includes('Refusing to disable PostgreSQL TLS')
  ) {
    return {
      isDatabaseFailure: true,
      statusCode: 503,
      publicMessage: 'Authentication service is temporarily unavailable. Please try again later.',
      category: 'db_config_error',
    };
  }

  if (
    message.includes('SCRAM-SERVER-FIRST-MESSAGE') ||
    message.includes('client password must be a string') ||
    code === '28P01' ||
    code === '28000'
  ) {
    return {
      isDatabaseFailure: true,
      statusCode: 503,
      publicMessage: 'Authentication service is temporarily unavailable. Please try again later.',
      category: 'db_auth_error',
    };
  }

  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === '57P03' ||
    code === '08006' ||
    code === '08001'
  ) {
    return {
      isDatabaseFailure: true,
      statusCode: 503,
      publicMessage: 'Authentication service is temporarily unavailable. Please try again later.',
      category: 'db_connection_error',
    };
  }

  return {
    isDatabaseFailure: false,
    statusCode: 500,
    publicMessage: 'Authentication failed. Please try again later.',
    category: 'internal_error',
  };
}

let pool: Pool | null = null;

export function getPool(): Pool {
  const status = validateDatabaseConfig(process.env.DATABASE_URL);
  if (!status.ok) {
    throw new Error(status.reason || 'DATABASE_URL environment variable is not configured.');
  }
  const connectionString = process.env.DATABASE_URL!.trim();
  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: buildSslConfig(connectionString, process.env),
      max: 5,
      idleTimeoutMillis: 10000,
    });
  }
  return pool;
}

export async function resetPool(): Promise<void> {
  if (pool) {
    const closing = pool;
    pool = null;
    await closing.end();
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

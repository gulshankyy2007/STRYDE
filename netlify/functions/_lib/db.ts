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

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL environment variable is not configured');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: buildSslConfig(process.env.DATABASE_URL, process.env),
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

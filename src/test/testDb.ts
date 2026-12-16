import fs from 'node:fs';
import type { Pool } from 'pg';
import { getPool, resetPool } from '../../netlify/functions/_lib/db';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function assertSafeTestDatabaseUrl(
  connectionString: string | undefined,
  env: Record<string, string | undefined> = process.env
): string {
  if (!connectionString || !connectionString.trim()) {
    throw new Error(
      'TEST_DATABASE_URL is required for PostgreSQL integration tests. Refusing to fall back to DATABASE_URL.'
    );
  }

  if (env.NODE_ENV === 'production' || env.CONTEXT === 'production') {
    throw new Error('Refusing to run PostgreSQL integration tests in a production environment.');
  }

  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocalHost = LOCAL_HOSTS.has(hostname);
  if (!isLocalHost && env.ALLOW_REMOTE_TEST_DB !== 'true') {
    throw new Error(
      `Refusing to run integration tests against non-local host "${hostname}". Use a local test database or set ALLOW_REMOTE_TEST_DB=true with a *_test database.`
    );
  }

  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  if (!dbName.includes('test')) {
    throw new Error(
      `Refusing to run integration tests against database "${dbName || '(empty)'}". Test database name must contain "test" (e.g. stryde_test).`
    );
  }

  return connectionString;
}

function loadEnvKey(filePath: string, key: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq > 0 && t.slice(0, eq).trim() === key) {
      return t.slice(eq + 1).trim();
    }
  }
  return undefined;
}

export async function setupTestDatabase(): Promise<Pool> {
  if (!process.env.TEST_DATABASE_URL) {
    const fromTestEnv = loadEnvKey('.env.test', 'TEST_DATABASE_URL');
    const fromDotEnv = loadEnvKey('.env', 'TEST_DATABASE_URL');
    if (fromTestEnv || fromDotEnv) {
      process.env.TEST_DATABASE_URL = fromTestEnv || fromDotEnv;
    }
  }

  const safeUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env);
  const parsed = new URL(safeUrl);
  const isLocal = LOCAL_HOSTS.has(parsed.hostname.toLowerCase());

  if (process.env.DATABASE_URL !== safeUrl) {
    await resetPool();
  }

  process.env.DATABASE_URL = safeUrl;
  process.env.DATABASE_SSL = isLocal ? 'false' : 'true';
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
  }

  return getPool();
}

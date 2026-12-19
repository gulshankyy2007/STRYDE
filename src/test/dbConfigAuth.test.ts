// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import {
  classifyDatabaseError,
  resetPool,
  validateDatabaseConfig,
} from '../../netlify/functions/_lib/db';
import { handler as loginHandler } from '../../netlify/functions/auth-login';
import { handler as healthHandler } from '../../netlify/functions/health';

const ORIGINAL_DB_URL = process.env.DATABASE_URL;

describe('Database configuration validation & safe auth error handling', () => {
  afterEach(async () => {
    await resetPool();
    if (ORIGINAL_DB_URL === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = ORIGINAL_DB_URL;
    }
  });

  it('validates DATABASE_URL structure safely without exposing secrets', () => {
    expect(validateDatabaseConfig(undefined).ok).toBe(false);
    expect(validateDatabaseConfig('').ok).toBe(false);
    expect(validateDatabaseConfig('not-a-url').ok).toBe(false);
    expect(validateDatabaseConfig('mysql://user:pass@localhost:3306/db').ok).toBe(false);

    expect(validateDatabaseConfig('postgresql://user@127.0.0.1:5432/stryde_dev')).toEqual({
      ok: true,
      hasPassword: false,
      isLocalHost: true,
    });

    expect(validateDatabaseConfig('postgresql://user:secret@db.example.com:5432/neondb')).toEqual({
      ok: true,
      hasPassword: true,
      isLocalHost: false,
    });
  });

  it('classifies SASL, auth, connection, and config errors safely without leaking raw messages', () => {
    const sasl = classifyDatabaseError(
      new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string')
    );
    expect(sasl.isDatabaseFailure).toBe(true);
    expect(sasl.statusCode).toBe(503);
    expect(sasl.category).toBe('db_auth_error');
    expect(sasl.publicMessage).not.toMatch(/SASL|SCRAM|password/i);

    const connErr = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    });
    const conn = classifyDatabaseError(connErr);
    expect(conn.statusCode).toBe(503);
    expect(conn.category).toBe('db_connection_error');
    expect(conn.publicMessage).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);

    const cfg = classifyDatabaseError(new Error('DATABASE_URL environment variable is not configured.'));
    expect(cfg.statusCode).toBe(503);
    expect(cfg.category).toBe('db_config_error');
  });

  it('returns 503 with safe message from auth-login when DATABASE_URL is missing', async () => {
    delete process.env.DATABASE_URL;
    const res = await loginHandler(
      {
        httpMethod: 'POST',
        headers: {},
        body: JSON.stringify({ email: 'athlete@stryde.test', password: 'password123' }),
      } as never,
      {} as never
    );
    expect(res?.statusCode).toBe(503);
    const body = JSON.parse(res?.body || '{}');
    expect(body.error).toBe('Authentication service is temporarily unavailable. Please try again later.');
  });

  it('returns 503 from health when DATABASE_URL is malformed without leaking the value', async () => {
    process.env.DATABASE_URL = 'not-a-valid-url-super-secret';
    const res = await healthHandler({ httpMethod: 'GET', headers: {} } as never, {} as never);
    expect(res?.statusCode).toBe(503);
    const body = JSON.parse(res?.body || '{}');
    expect(body.ok).toBe(false);
    expect(body.error).not.toContain('super-secret');
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildSslConfig } from '../../netlify/functions/_lib/db';
import { assertSafeTestDatabaseUrl } from './testDb';

describe('PostgreSQL TLS Configuration Hardening', () => {
  it('enforces certificate verification (rejectUnauthorized: true) by default', () => {
    const ssl = buildSslConfig('postgresql://user:pass@ep-db.neon.tech/stryde?sslmode=require', {});
    expect(ssl).toEqual({ rejectUnauthorized: true });
  });

  it('supports provider CA certificates via DATABASE_SSL_CA with escaped newlines', () => {
    const ssl = buildSslConfig('postgresql://user:pass@db.example.com:5432/stryde', {
      DATABASE_SSL_CA: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
    });
    expect(ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  it('refuses to disable TLS in production even for localhost', () => {
    expect(() =>
      buildSslConfig('postgresql://user:pass@127.0.0.1:5432/stryde', {
        CONTEXT: 'production',
        DATABASE_SSL: 'false',
      })
    ).toThrow(/Refusing to disable PostgreSQL TLS/);

    expect(() =>
      buildSslConfig('postgresql://user:pass@localhost:5432/stryde?sslmode=disable', {
        NODE_ENV: 'production',
      })
    ).toThrow(/Refusing to disable PostgreSQL TLS/);
  });

  it('refuses to disable TLS for non-local hosts', () => {
    expect(() =>
      buildSslConfig('postgresql://user:pass@ep-db.neon.tech/stryde', {
        DATABASE_SSL: 'false',
      })
    ).toThrow(/Refusing to disable PostgreSQL TLS/);

    expect(() =>
      buildSslConfig('postgresql://user:pass@db.supabase.co:5432/postgres?sslmode=disable', {})
    ).toThrow(/Refusing to disable PostgreSQL TLS/);
  });

  it('allows plaintext only for local development when not in production', () => {
    expect(
      buildSslConfig('postgresql://user:pass@127.0.0.1:5432/stryde_dev', {
        DATABASE_SSL: 'false',
        NODE_ENV: 'test',
      })
    ).toBe(false);
  });
});

describe('Integration Test Database Isolation Guard', () => {
  it('requires explicit TEST_DATABASE_URL', () => {
    expect(() => assertSafeTestDatabaseUrl(undefined, {})).toThrow(/TEST_DATABASE_URL is required/);
  });

  it('rejects production environments and non-local or non-test databases', () => {
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/stryde_test', {
        CONTEXT: 'production',
      })
    ).toThrow(/production environment/);

    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://u:p@ep-db.neon.tech/stryde_test', {})
    ).toThrow(/non-local host/);

    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/stryde_dev', {})
    ).toThrow(/must contain "test"/);

    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://u:p@127.0.0.1:5432/stryde', {})
    ).toThrow(/must contain "test"/);
  });

  it('accepts an explicit local test database URL', () => {
    const url = 'postgresql://u:p@127.0.0.1:5432/stryde_test';
    expect(assertSafeTestDatabaseUrl(url, { NODE_ENV: 'test' })).toBe(url);
  });
});

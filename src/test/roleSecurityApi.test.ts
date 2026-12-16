// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { signAuthToken } from '../../netlify/functions/_lib/auth';
import { getPool } from '../../netlify/functions/_lib/db';

beforeAll(() => {
  if (fs.existsSync('.env')) {
    for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq > 0 && !process.env[t.slice(0, eq).trim()]) {
        process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
      }
    }
  }
});
import { sanitizeAuditMetadata } from '../../netlify/functions/_lib/audit';
import { handler as overviewHandler } from '../../netlify/functions/admin-overview';
import { handler as auditHandler } from '../../netlify/functions/admin-audit';
import { handler as syncMonHandler } from '../../netlify/functions/admin-sync';
import { handler as maintHandler } from '../../netlify/functions/admin-maintenance';
import { handler as switchHandler } from '../../netlify/functions/auth-switch-context';
import { handler as passHandler } from '../../netlify/functions/account-password';
import { handler as sessionsHandler } from '../../netlify/functions/sessions';
import { handler as mutateHandler } from '../../netlify/functions/mutate';

function makeEvent(overrides: Partial<Parameters<typeof overviewHandler>[0]> = {}) {
  return {
    httpMethod: 'GET',
    headers: {},
    body: null,
    rawUrl: 'http://localhost:9999/.netlify/functions/test',
    rawQuery: '',
    path: '/.netlify/functions/test',
    isBase64Encoded: false,
    multiValueHeaders: {},
    queryStringParameters: {},
    multiValueQueryStringParameters: {},
    ...overrides,
  } as Parameters<typeof overviewHandler>[0];
}

const dummyContext = {} as Parameters<typeof overviewHandler>[1];

describe('Role-Based Security, Audit Sanitization & Context Enforcement', () => {
  it('sanitizes sensitive keys out of audit metadata', () => {
    const clean = sanitizeAuditMetadata({
      email: 'athlete.demo@stryde.test',
      password: 'secret-password',
      passwordHash: 'hash',
      token: 'raw-token',
      cookie: 'stryde_session=abc',
      nested: { authorization: 'Bearer x', reason: 'invalid_password' },
    });
    expect(clean).toEqual({
      email: 'athlete.demo@stryde.test',
      nested: { reason: 'invalid_password' },
    });
  });

  it('rejects athlete access to all admin endpoints with 403', async () => {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
    const athRes = await getPool().query("SELECT id, email, name FROM users WHERE role = 'athlete' LIMIT 1");
    const ath = athRes.rows[0];
    const athleteToken = await signAuthToken({
      userId: ath.id,
      email: ath.email,
      name: ath.name,
      role: 'athlete',
      hasAthleteAccess: true,
    });
    const headers = { cookie: `stryde_session=${athleteToken}` };

    expect((await overviewHandler(makeEvent({ headers }), dummyContext))?.statusCode).toBe(403);
    expect((await auditHandler(makeEvent({ headers }), dummyContext))?.statusCode).toBe(403);
    expect((await syncMonHandler(makeEvent({ headers }), dummyContext))?.statusCode).toBe(403);
    expect((await maintHandler(makeEvent({ headers }), dummyContext))?.statusCode).toBe(403);
  });

  it('rejects admin without athlete access from athlete endpoints and context switch (403)', async () => {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
    const adminToken = await signAuthToken({
      userId: 'admin-0df92d06-8405-4501-801b-5ac14d70396a',
      email: 'admin@stryde.fit',
      name: 'STRYDE Admin',
      role: 'admin',
      hasAthleteAccess: false,
    });
    const headers = { cookie: `stryde_session=${adminToken}` };

    const resSessions = await sessionsHandler(makeEvent({ headers }), dummyContext);
    expect(resSessions?.statusCode).toBe(403);

    const resSync = await mutateHandler(
      makeEvent({ httpMethod: 'POST', headers, body: JSON.stringify({ opId: 'op-1', entityType: 'session', entityId: 's-1', operation: 'UPSERT_SESSION', payload: {} }) }),
      dummyContext
    );
    expect(resSync?.statusCode).toBe(403);

    const resSwitch = await switchHandler(
      makeEvent({ httpMethod: 'POST', headers, body: JSON.stringify({ context: 'athlete' }) }),
      dummyContext
    );
    expect(resSwitch?.statusCode).toBe(403);
  });

  it('rejects password change with incorrect current password (403)', async () => {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
    const adminToken = await signAuthToken({
      userId: 'admin-0df92d06-8405-4501-801b-5ac14d70396a',
      email: 'admin@stryde.fit',
      name: 'STRYDE Admin',
      role: 'admin',
    });
    const res = await passHandler(
      makeEvent({
        httpMethod: 'POST',
        headers: { cookie: `stryde_session=${adminToken}` },
        body: JSON.stringify({
          currentPassword: 'wrong-password-123',
          newPassword: 'new-strong-password-456',
          confirmPassword: 'new-strong-password-456',
        }),
      }),
      dummyContext
    );
    expect(res?.statusCode).toBe(403);
  });
});

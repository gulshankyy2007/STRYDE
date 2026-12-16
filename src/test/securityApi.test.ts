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
import { handler as sessionsHandler } from '../../netlify/functions/sessions';
import { handler as mutateHandler } from '../../netlify/functions/mutate';
import { handler as adminUsersHandler } from '../../netlify/functions/admin-users';
import { handler as authMeHandler } from '../../netlify/functions/auth-me';

function makeEvent(overrides: Partial<Parameters<typeof sessionsHandler>[0]> = {}) {
  return {
    httpMethod: 'GET',
    headers: {},
    body: null,
    rawUrl: 'http://localhost:9999/.netlify/functions/test',
    rawQuery: '',
    path: '/.netlify/functions/test',
    isBase64Encoded: false,
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    ...overrides,
  } as Parameters<typeof sessionsHandler>[0];
}

const dummyContext = {} as Parameters<typeof sessionsHandler>[1];

describe('STRYDE Server API Authorization & Role Isolation', () => {
  it('3. Unauthenticated API calls (sessions, sync, auth-me) are rejected with 401', async () => {
    const resSessions = await sessionsHandler(makeEvent({ httpMethod: 'GET' }), dummyContext);
    expect(resSessions?.statusCode).toBe(401);

    const resSync = await mutateHandler(
      makeEvent({ httpMethod: 'POST', body: JSON.stringify({ opId: 'op-1', entityType: 'session', entityId: 's-1', operation: 'UPSERT_SESSION', payload: {} }) }),
      dummyContext
    );
    expect(resSync?.statusCode).toBe(401);

    const resMe = await authMeHandler(makeEvent({ httpMethod: 'GET' }), dummyContext);
    expect(resMe?.statusCode).toBe(401);
  });

  it('11. Athlete cannot access administrator functionality (403 Forbidden)', async () => {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
    const athRes = await getPool().query("SELECT id, email, name FROM users WHERE role = 'athlete' LIMIT 1");
    const ath = athRes.rows[0];
    const athleteToken = await signAuthToken({
      userId: ath.id,
      email: ath.email,
      name: ath.name,
      role: 'athlete',
    });
    const res = await adminUsersHandler(
      makeEvent({
        httpMethod: 'GET',
        headers: { cookie: `stryde_session=${athleteToken}` },
      }),
      dummyContext
    );
    expect(res?.statusCode).toBe(403);
  });

  it('12. Administrator token passes admin role verification', async () => {
    process.env.JWT_SECRET = 'test-vitest-jwt-secret-key-2026';
    const adminToken = await signAuthToken({
      userId: 'admin-0df92d06-8405-4501-801b-5ac14d70396a',
      email: 'admin@stryde.fit',
      name: 'STRYDE Admin',
      role: 'admin',
    });
    const res = await adminUsersHandler(
      makeEvent({
        httpMethod: 'GET',
        headers: { cookie: `stryde_session=${adminToken}` },
      }),
      dummyContext
    );
    expect(res?.statusCode).not.toBe(401);
    expect(res?.statusCode).not.toBe(403);
  });
});

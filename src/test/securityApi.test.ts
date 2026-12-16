// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { hashPassword, signAuthToken } from '../../netlify/functions/_lib/auth';
import { setupTestDatabase } from './testDb';

const TEST_ATH_ID = `test-sec-ath-${crypto.randomUUID()}`;
const TEST_ATH_EMAIL = `test-sec-ath-${Date.now()}@stryde.test`;
const TEST_ADM_ID = `test-sec-adm-${crypto.randomUUID()}`;
const TEST_ADM_EMAIL = `test-sec-adm-${Date.now()}@stryde.test`;

beforeAll(async () => {
  const pool = await setupTestDatabase();
  const pwHash = await hashPassword('test-pass-1234');
  await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
     VALUES ($1, 'Test Athlete', $2, $3, 'athlete', 'active', TRUE),
            ($4, 'Test Admin', $5, $3, 'admin', 'active', FALSE)`,
    [TEST_ATH_ID, TEST_ATH_EMAIL, pwHash, TEST_ADM_ID, TEST_ADM_EMAIL]
  );
});

afterAll(async () => {
  const pool = await setupTestDatabase();
  await pool.query('DELETE FROM users WHERE id IN ($1, $2)', [TEST_ATH_ID, TEST_ADM_ID]);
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
    const athleteToken = await signAuthToken({
      userId: TEST_ATH_ID,
      email: TEST_ATH_EMAIL,
      name: 'Test Athlete',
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
    const adminToken = await signAuthToken({
      userId: TEST_ADM_ID,
      email: TEST_ADM_EMAIL,
      name: 'Test Admin',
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

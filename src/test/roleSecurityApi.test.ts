// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { hashPassword, signAuthToken } from '../../netlify/functions/_lib/auth';
import { setupTestDatabase } from './testDb';

const TEST_ATH_ID = `test-role-ath-${crypto.randomUUID()}`;
const TEST_ATH_EMAIL = `test-role-ath-${Date.now()}@stryde.test`;
const TEST_ADM_ID = `test-role-adm-${crypto.randomUUID()}`;
const TEST_ADM_EMAIL = `test-role-adm-${Date.now()}@stryde.test`;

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
  await pool.query('DELETE FROM audit_logs WHERE actor_id IN ($1, $2)', [TEST_ATH_ID, TEST_ADM_ID]);
  await pool.query('DELETE FROM auth_rate_limits');
  await pool.query('DELETE FROM users WHERE id IN ($1, $2)', [TEST_ATH_ID, TEST_ADM_ID]);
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
    const athleteToken = await signAuthToken({
      userId: TEST_ATH_ID,
      email: TEST_ATH_EMAIL,
      name: 'Test Athlete',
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
    const adminToken = await signAuthToken({
      userId: TEST_ADM_ID,
      email: TEST_ADM_EMAIL,
      name: 'Test Admin',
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
    const adminToken = await signAuthToken({
      userId: TEST_ADM_ID,
      email: TEST_ADM_EMAIL,
      name: 'Test Admin',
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

// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { signAuthToken } from '../../netlify/functions/_lib/auth';
import { handler as mutateHandler } from '../../netlify/functions/mutate';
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

function makeEvent(overrides: Partial<Parameters<typeof mutateHandler>[0]> = {}) {
  return {
    httpMethod: 'POST',
    headers: {},
    body: null,
    rawUrl: 'http://localhost:9999/.netlify/functions/mutate',
    rawQuery: '',
    path: '/.netlify/functions/mutate',
    isBase64Encoded: false,
    multiValueHeaders: {},
    queryStringParameters: {},
    multiValueQueryStringParameters: {},
    ...overrides,
  } as Parameters<typeof mutateHandler>[0];
}

const dummyContext = {} as Parameters<typeof mutateHandler>[1];

describe('PostgreSQL Cloud Persistence, Idempotency & Optimistic Concurrency', () => {
  it('rejects unauthenticated mutation requests with 401', async () => {
    const res = await mutateHandler(
      makeEvent({
        body: JSON.stringify({
          opId: 'op-unauth',
          entityType: 'session',
          entityId: 'sess-1',
          operation: 'UPSERT_SESSION',
          payload: {},
        }),
      }),
      dummyContext
    );
    expect(res?.statusCode).toBe(401);
  });

  it('persists a set record update, enforces idempotency on replay, and detects stale session versions', async () => {
    const pool = getPool();
    const sessRes = await pool.query(
      "SELECT ws.id, ws.user_id, u.email, u.name, ws.version, ws.title, ws.status, ws.week_number, ws.day_of_week, ws.session_date FROM workout_sessions ws JOIN users u ON u.id = ws.user_id WHERE u.role = 'athlete' LIMIT 1"
    );
    expect(sessRes.rows.length).toBe(1);
    const existing = sessRes.rows[0];

    const token = await signAuthToken({
      userId: existing.user_id,
      email: existing.email,
      name: existing.name,
      role: 'athlete',
      hasAthleteAccess: true,
    });
    const headers = { cookie: `stryde_session=${token}` };

    const conflictRes = await mutateHandler(
      makeEvent({
        headers,
        body: JSON.stringify({
          opId: `op-stale-${crypto.randomUUID()}`,
          entityType: 'session',
          entityId: existing.id,
          operation: 'UPSERT_SESSION',
          expectedVersion: existing.version + 99,
          payload: {
            title: existing.title,
            status: existing.status,
            weekNumber: existing.week_number,
            dayOfWeek: existing.day_of_week,
            sessionDate: new Date(existing.session_date).toISOString().slice(0, 10),
          },
        }),
      }),
      dummyContext
    );
    expect(conflictRes?.statusCode).toBe(409);
    const conflictBody = JSON.parse(conflictRes?.body || '{}');
    expect(conflictBody.conflict).toBe(true);
    expect(conflictBody.latestRecord.version).toBe(existing.version);

    // Test idempotent mutation on a temporary library exercise, then clean up
    const tempId = `ex-lib-test-${Date.now()}`;
    const opId = `op-idem-${crypto.randomUUID()}`;
    const payload = {
      name: 'Test Cloud Press',
      category: 'Chest',
      measurementType: 'weight_reps',
      defaultSets: 3,
      defaultRepsDisplay: '10',
      defaultRestLabel: '60 sec',
    };

    const first = await mutateHandler(
      makeEvent({
        headers,
        body: JSON.stringify({
          opId,
          entityType: 'libraryExercise',
          entityId: tempId,
          operation: 'UPSERT_LIBRARY_EXERCISE',
          payload,
        }),
      }),
      dummyContext
    );
    expect(first?.statusCode).toBe(200);
    expect(JSON.parse(first?.body || '{}').idempotentReplay).toBe(false);

    const replay = await mutateHandler(
      makeEvent({
        headers,
        body: JSON.stringify({
          opId,
          entityType: 'libraryExercise',
          entityId: tempId,
          operation: 'UPSERT_LIBRARY_EXERCISE',
          payload,
        }),
      }),
      dummyContext
    );
    expect(replay?.statusCode).toBe(200);
    expect(JSON.parse(replay?.body || '{}').idempotentReplay).toBe(true);

    // Cleanup test row
    await pool.query('DELETE FROM exercise_library WHERE id = $1', [tempId]);
    await pool.query('DELETE FROM sync_operations_log WHERE op_id = $1', [opId]);
  });
});

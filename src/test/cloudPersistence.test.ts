// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { hashPassword, signAuthToken } from '../../netlify/functions/_lib/auth';
import { handler as mutateHandler } from '../../netlify/functions/mutate';
import { handler as loginHandler } from '../../netlify/functions/auth-login';
import { setupTestDatabase } from './testDb';

const TEST_USER_ID = `test-ath-${crypto.randomUUID()}`;
const TEST_USER_EMAIL = `test-ath-${Date.now()}@stryde.test`;
const TEST_SESSION_ID = `test-sess-${crypto.randomUUID()}`;
const TEST_SCHED_ID = `test-sched-${crypto.randomUUID()}`;
const TEST_PLAN_ID = `test-plan-${crypto.randomUUID()}`;
const TEST_TPL_ID = `test-tpl-${crypto.randomUUID()}`;
const TEST_IP = '198.51.100.42';

beforeAll(async () => {
  const pool = await setupTestDatabase();
  const pwHash = await hashPassword('test-pass-1234');
  await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
     VALUES ($1, 'Test Athlete', $2, $3, 'athlete', 'active', TRUE)`,
    [TEST_USER_ID, TEST_USER_EMAIL, pwHash]
  );
  await pool.query(
    `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery, rules_json, weekly_schedule_json)
     VALUES ($1, $2, 'Test Plan', 'Sub', '3-Day', 'RPE 8', 'Linear', 'Standard', 'Sleep', '[]'::jsonb, '[]'::jsonb)`,
    [TEST_PLAN_ID, TEST_USER_ID]
  );
  await pool.query(
    `INSERT INTO workout_templates (id, plan_id, user_id, code, name, short_name, subtitle, schedule_label, assigned_days)
     VALUES ($1, $2, $3, 'W1', 'Test Workout', 'W1', 'Sub', 'Mon', ARRAY[1]::integer[])`,
    [TEST_TPL_ID, TEST_PLAN_ID, TEST_USER_ID]
  );
  await pool.query(
    `INSERT INTO scheduled_workouts (id, user_id, plan_id, template_id, template_code, week_number, day_of_week, day_name, scheduled_date, title, status, session_id)
     VALUES ($1, $2, $3, $4, 'W1', 1, 1, 'Monday', '2026-01-05', 'Test Session', 'pending', $5)`,
    [TEST_SCHED_ID, TEST_USER_ID, TEST_PLAN_ID, TEST_TPL_ID, TEST_SESSION_ID]
  );
  await pool.query(
    `INSERT INTO workout_sessions (id, user_id, scheduled_workout_id, template_id, template_code, title, week_number, day_of_week, session_date, status, started_at, prescribed_snapshot, version)
     VALUES ($1, $2, $3, $4, 'W1', 'Test Session', 1, 1, '2026-01-05', 'in_progress', NOW(), '{}'::jsonb, 1)`,
    [TEST_SESSION_ID, TEST_USER_ID, TEST_SCHED_ID, TEST_TPL_ID]
  );
});

afterAll(async () => {
  const pool = await setupTestDatabase();
  await pool.query('DELETE FROM workout_sessions WHERE id = $1', [TEST_SESSION_ID]);
  await pool.query('DELETE FROM scheduled_workouts WHERE id = $1', [TEST_SCHED_ID]);
  await pool.query('DELETE FROM workout_templates WHERE id = $1', [TEST_TPL_ID]);
  await pool.query('DELETE FROM workout_plans WHERE id = $1', [TEST_PLAN_ID]);
  await pool.query('DELETE FROM audit_logs WHERE actor_email = $1 OR actor_id = $2', [
    TEST_USER_EMAIL,
    TEST_USER_ID,
  ]);
  await pool.query('DELETE FROM auth_rate_limits');
  await pool.query('DELETE FROM users WHERE id = $1', [TEST_USER_ID]);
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
    const pool = await setupTestDatabase();
    const sessRes = await pool.query(
      'SELECT ws.id, ws.user_id, u.email, u.name, ws.version, ws.title, ws.status, ws.week_number, ws.day_of_week, ws.session_date FROM workout_sessions ws JOIN users u ON u.id = ws.user_id WHERE ws.id = $1 LIMIT 1',
      [TEST_SESSION_ID]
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

  it('enforces PostgreSQL-backed rate limiting on auth-login without leaking account existence', async () => {
    const unknownEmail = `nonexistent-${Date.now()}@stryde.test`;
    const headers = { 'x-nf-client-connection-ip': TEST_IP };

    for (let i = 0; i < 5; i++) {
      const res = await loginHandler(
        makeEvent({
          headers,
          body: JSON.stringify({ email: unknownEmail, password: 'wrong-password' }),
        }),
        dummyContext
      );
      expect(res?.statusCode).toBe(401);
      expect(JSON.parse(res?.body || '{}').error).toBe('Invalid email or password');
    }

    const blocked = await loginHandler(
      makeEvent({
        headers,
        body: JSON.stringify({ email: unknownEmail, password: 'wrong-password' }),
      }),
      dummyContext
    );
    expect(blocked?.statusCode).toBe(429);
    expect(blocked?.headers?.['Retry-After']).toBeTruthy();
    expect(JSON.parse(blocked?.body || '{}').error).toMatch(/Too many sign-in attempts/);
  });
});

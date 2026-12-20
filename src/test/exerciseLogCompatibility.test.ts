// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { hashPassword, signAuthToken } from '../../netlify/functions/_lib/auth';
import { resetPool } from '../../netlify/functions/_lib/db';
import { handler as mutateHandler } from '../../netlify/functions/mutate';
import { handler as sessionsHandler } from '../../netlify/functions/sessions';
import { setupTestDatabase } from './testDb';

function makeEvent(
  httpMethod: 'GET' | 'POST',
  pathName: string,
  overrides: Partial<Parameters<typeof mutateHandler>[0]> = {}
) {
  return {
    httpMethod,
    headers: {},
    body: null,
    rawUrl: `http://localhost:9999${pathName}`,
    rawQuery: '',
    path: pathName,
    isBase64Encoded: false,
    multiValueHeaders: {},
    queryStringParameters: {},
    multiValueQueryStringParameters: {},
    ...overrides,
  } as Parameters<typeof mutateHandler>[0];
}

const dummyContext = {} as Parameters<typeof mutateHandler>[1];

function unwrapRes(res: Awaited<ReturnType<typeof mutateHandler>>) {
  if (!res) throw new Error('Expected handler response');
  return { statusCode: res.statusCode, body: res.body ?? '' };
}

async function seedFixture(
  pool: Pool,
  ids: {
    userId: string;
    email: string;
    planId: string;
    tplId: string;
    schedId: string;
    sessionId: string;
    logId: string;
  }
) {
  const pwHash = await hashPassword('test-pass-1234');
  await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
     VALUES ($1, 'Compat Athlete', $2, $3, 'athlete', 'active', TRUE)`,
    [ids.userId, ids.email, pwHash]
  );
  await pool.query(
    `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery, rules_json, weekly_schedule_json)
     VALUES ($1, $2, 'Compat Plan', 'Sub', '3-Day', 'RPE 8', 'Linear', 'Standard', 'Sleep', '[]'::jsonb, '[]'::jsonb)`,
    [ids.planId, ids.userId]
  );
  await pool.query(
    `INSERT INTO workout_templates (id, plan_id, user_id, code, name, short_name, subtitle, schedule_label, assigned_days)
     VALUES ($1, $2, $3, 'W1', 'Compat Workout', 'W1', 'Sub', 'Mon', ARRAY[1]::integer[])`,
    [ids.tplId, ids.planId, ids.userId]
  );
  await pool.query(
    `INSERT INTO scheduled_workouts (id, user_id, plan_id, template_id, template_code, week_number, day_of_week, day_name, scheduled_date, title, status, session_id)
     VALUES ($1, $2, $3, $4, 'W1', 1, 1, 'Monday', '2026-01-05', 'Compat Session', 'pending', $5)`,
    [ids.schedId, ids.userId, ids.planId, ids.tplId, ids.sessionId]
  );
  await pool.query(
    `INSERT INTO workout_sessions (id, user_id, scheduled_workout_id, template_id, template_code, title, week_number, day_of_week, session_date, status, started_at, prescribed_snapshot, version)
     VALUES ($1, $2, $3, $4, 'W1', 'Compat Session', 1, 1, '2026-01-05', 'in_progress', NOW(), '{}'::jsonb, 1)`,
    [ids.sessionId, ids.userId, ids.schedId, ids.tplId]
  );
}

describe('Exercise Log Persistence Compatibility — with migration 008', () => {
  const ids = {
    userId: `compat-008-user-${crypto.randomUUID()}`,
    email: `compat-008-${Date.now()}@stryde.test`,
    planId: `compat-008-plan-${crypto.randomUUID()}`,
    tplId: `compat-008-tpl-${crypto.randomUUID()}`,
    schedId: `compat-008-sched-${crypto.randomUUID()}`,
    sessionId: `compat-008-sess-${crypto.randomUUID()}`,
    logId: `compat-008-log-${crypto.randomUUID()}`,
  };
  let token = '';

  beforeAll(async () => {
    const pool = await setupTestDatabase();
    await seedFixture(pool, ids);
    token = await signAuthToken({
      userId: ids.userId,
      email: ids.email,
      name: 'Compat Athlete',
      role: 'athlete',
      hasAthleteAccess: true,
    });
  });

  afterAll(async () => {
    const pool = await setupTestDatabase();
    await pool.query('DELETE FROM workout_sessions WHERE id = $1', [ids.sessionId]);
    await pool.query('DELETE FROM scheduled_workouts WHERE id = $1', [ids.schedId]);
    await pool.query('DELETE FROM workout_templates WHERE id = $1', [ids.tplId]);
    await pool.query('DELETE FROM workout_plans WHERE id = $1', [ids.planId]);
    await pool.query('DELETE FROM audit_logs WHERE actor_id = $1', [ids.userId]);
    await pool.query('DELETE FROM users WHERE id = $1', [ids.userId]);
  });

  it('persists and round-trips all five structured progression types', async () => {
    const progressions = [
      { action: 'keep_same_weight', summary: 'Keep same weight (10 kg)' },
      { action: 'increase_weight', amountKg: 2.5, summary: 'Increase weight (+2.5 kg)' },
      { action: 'decrease_weight', amountKg: 1, summary: 'Decrease weight (-1 kg)' },
      { action: 'set_specific_weight', targetWeightKg: 15, summary: 'Set specific weight (15 kg)' },
      { action: 'increase_reps', additionalReps: 2, summary: 'Increase reps (+2 reps)' },
    ];

    let expectedVersion: number | undefined;

    for (const p of progressions) {
      const res = unwrapRes(
        await mutateHandler(
          makeEvent('POST', '/.netlify/functions/mutate', {
            headers: { cookie: `stryde_session=${token}` },
            body: JSON.stringify({
              opId: `op-008-${crypto.randomUUID()}`,
              entityType: 'exerciseLog',
              entityId: ids.logId,
              operation: 'UPSERT_EXERCISE_LOG',
              expectedVersion,
              payload: {
                id: ids.logId,
                sessionId: ids.sessionId,
                exerciseId: 'ex-bench',
                orderIndex: 1,
                exerciseName: 'Bench Press',
                targetSets: 3,
                targetSetsDisplay: '3',
                targetRepsDisplay: '8-10',
                restLabel: '90s',
                workingWeightKg: 10,
                completed: false,
                notes: 'Clean reps',
                nextSessionTarget: p.summary,
                nextSessionProgression: {
                  action: p.action,
                  ...(p.amountKg !== undefined ? { amountKg: p.amountKg } : {}),
                  ...(p.targetWeightKg !== undefined ? { targetWeightKg: p.targetWeightKg } : {}),
                  ...(p.additionalReps !== undefined ? { additionalReps: p.additionalReps } : {}),
                },
              },
            }),
          }),
          dummyContext
        )
      );

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.ok).toBe(true);
      expect(typeof body.newVersion).toBe('number');
      expectedVersion = body.newVersion;

      const getRes = unwrapRes(
        await sessionsHandler(
          makeEvent('GET', '/.netlify/functions/sessions', {
            headers: { cookie: `stryde_session=${token}` },
          }),
          dummyContext
        )
      );
      expect(getRes.statusCode).toBe(200);
      const getBody = JSON.parse(getRes.body);
      const log = (getBody.exerciseLogs as Array<Record<string, unknown>>).find(
        (l) => l.id === ids.logId
      );
      expect(log).toBeDefined();
      expect(log?.nextSessionTarget).toBe(p.summary);
      expect((log?.nextSessionProgression as Record<string, unknown>)?.action).toBe(p.action);
    }

    // Stale expectedVersion must be rejected with 409 Conflict
    const staleRes = unwrapRes(
      await mutateHandler(
        makeEvent('POST', '/.netlify/functions/mutate', {
          headers: { cookie: `stryde_session=${token}` },
          body: JSON.stringify({
            opId: `op-008-stale-${crypto.randomUUID()}`,
            entityType: 'exerciseLog',
            entityId: ids.logId,
            operation: 'UPSERT_EXERCISE_LOG',
            expectedVersion: (expectedVersion ?? 1) - 1,
            payload: {
              id: ids.logId,
              sessionId: ids.sessionId,
              exerciseId: 'ex-bench',
              orderIndex: 1,
              exerciseName: 'Bench Press',
              targetSets: 3,
              targetSetsDisplay: '3',
              targetRepsDisplay: '8-10',
              restLabel: '90s',
              workingWeightKg: 10,
              completed: false,
              notes: 'Stale write',
              nextSessionTarget: 'Should fail',
            },
          }),
        }),
        dummyContext
      )
    );
    expect(staleRes.statusCode).toBe(409);
    expect(JSON.parse(staleRes.body).conflict).toBe(true);
  });
});

describe('Exercise Log Persistence Compatibility — without migration 008', () => {
  const schemaName = `compat_no008_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const ids = {
    userId: `compat-no008-user-${crypto.randomUUID()}`,
    email: `compat-no008-${Date.now()}@stryde.test`,
    planId: `compat-no008-plan-${crypto.randomUUID()}`,
    tplId: `compat-no008-tpl-${crypto.randomUUID()}`,
    schedId: `compat-no008-sched-${crypto.randomUUID()}`,
    sessionId: `compat-no008-sess-${crypto.randomUUID()}`,
    logId: `compat-no008-log-${crypto.randomUUID()}`,
  };

  let originalDbUrl: string | undefined;
  let adminPool: Pool;
  let token = '';

  beforeAll(async () => {
    await setupTestDatabase();
    originalDbUrl = process.env.DATABASE_URL;
    adminPool = new Pool({ connectionString: originalDbUrl });

    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);

    const schemaUrl = new URL(originalDbUrl!);
    schemaUrl.searchParams.set('options', `-c search_path=${schemaName}`);
    const schemaPool = new Pool({ connectionString: schemaUrl.toString() });

    const migrationsDir = path.resolve('db/migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql') && !f.startsWith('008_'))
      .sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await schemaPool.query(sql);
    }

    // Confirm migration 008 column really does not exist in this schema
    const colCheck = await schemaPool.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'exercise_logs'
         AND column_name = 'next_session_progression'`
    );
    expect(colCheck.rows.length).toBe(0);

    await seedFixture(schemaPool, ids);
    await schemaPool.end();

    token = await signAuthToken({
      userId: ids.userId,
      email: ids.email,
      name: 'Compat Athlete',
      role: 'athlete',
      hasAthleteAccess: true,
    });

    await resetPool();
    process.env.DATABASE_URL = schemaUrl.toString();
  });

  afterAll(async () => {
    await resetPool();
    if (originalDbUrl) {
      process.env.DATABASE_URL = originalDbUrl;
    }
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await adminPool.end();
  });

  it('saves ordinary weight, notes, completion and legacy text targets without migration 008', async () => {
    const res = unwrapRes(
      await mutateHandler(
        makeEvent('POST', '/.netlify/functions/mutate', {
          headers: { cookie: `stryde_session=${token}` },
          body: JSON.stringify({
            opId: `op-no008-1-${crypto.randomUUID()}`,
            entityType: 'exerciseLog',
            entityId: ids.logId,
            operation: 'UPSERT_EXERCISE_LOG',
            payload: {
              id: ids.logId,
              sessionId: ids.sessionId,
              exerciseId: 'ex-squat',
              orderIndex: 1,
              exerciseName: 'Back Squat',
              targetSets: 3,
              targetSetsDisplay: '3',
              targetRepsDisplay: '5-8',
              restLabel: '120s',
              workingWeightKg: 60,
              completed: true,
              notes: 'Solid depth',
              nextSessionTarget: 'Increase to 62.5 kg',
            },
          }),
        }),
        dummyContext
      )
    );

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.ok).toBe(true);
    expect(body.newVersion).toBe(1);

    const getRes = unwrapRes(
      await sessionsHandler(
        makeEvent('GET', '/.netlify/functions/sessions', {
          headers: { cookie: `stryde_session=${token}` },
        }),
        dummyContext
      )
    );
    expect(getRes.statusCode).toBe(200);
    const getBody = JSON.parse(getRes.body);
    const log = (getBody.exerciseLogs as Array<Record<string, unknown>>).find(
      (l) => l.id === ids.logId
    );
    expect(log).toBeDefined();
    expect(log?.workingWeightKg).toBe(60);
    expect(log?.completed).toBe(true);
    expect(log?.notes).toBe('Solid depth');
    expect(log?.nextSessionTarget).toBe('Increase to 62.5 kg');
    expect(log?.nextSessionProgression).toBeNull();

    // Update again with matching expectedVersion succeeds and bumps version
    const res2 = unwrapRes(
      await mutateHandler(
        makeEvent('POST', '/.netlify/functions/mutate', {
          headers: { cookie: `stryde_session=${token}` },
          body: JSON.stringify({
            opId: `op-no008-2-${crypto.randomUUID()}`,
            entityType: 'exerciseLog',
            entityId: ids.logId,
            operation: 'UPSERT_EXERCISE_LOG',
            expectedVersion: 1,
            payload: {
              id: ids.logId,
              sessionId: ids.sessionId,
              exerciseId: 'ex-squat',
              orderIndex: 1,
              exerciseName: 'Back Squat',
              targetSets: 3,
              targetSetsDisplay: '3',
              targetRepsDisplay: '5-8',
              restLabel: '120s',
              workingWeightKg: 62.5,
              completed: true,
              notes: 'Updated weight',
              nextSessionTarget: 'Same weight',
            },
          }),
        }),
        dummyContext
      )
    );
    expect(res2.statusCode).toBe(200);
    expect(JSON.parse(res2.body).newVersion).toBe(2);

    // Stale version still fails with 409
    const staleRes = unwrapRes(
      await mutateHandler(
        makeEvent('POST', '/.netlify/functions/mutate', {
          headers: { cookie: `stryde_session=${token}` },
          body: JSON.stringify({
            opId: `op-no008-stale-${crypto.randomUUID()}`,
            entityType: 'exerciseLog',
            entityId: ids.logId,
            operation: 'UPSERT_EXERCISE_LOG',
            expectedVersion: 1,
            payload: {
              id: ids.logId,
              sessionId: ids.sessionId,
              exerciseId: 'ex-squat',
              orderIndex: 1,
              exerciseName: 'Back Squat',
              targetSets: 3,
              targetSetsDisplay: '3',
              targetRepsDisplay: '5-8',
              restLabel: '120s',
              workingWeightKg: 50,
              completed: false,
              notes: 'Stale',
              nextSessionTarget: 'Stale',
            },
          }),
        }),
        dummyContext
      )
    );
    expect(staleRes.statusCode).toBe(409);
    expect(JSON.parse(staleRes.body).conflict).toBe(true);
  });

  it('returns 409 SCHEMA_MIGRATION_REQUIRED for structured progression with empty legacy text', async () => {
    const res = unwrapRes(
      await mutateHandler(
        makeEvent('POST', '/.netlify/functions/mutate', {
          headers: { cookie: `stryde_session=${token}` },
          body: JSON.stringify({
            opId: `op-no008-empty-${crypto.randomUUID()}`,
            entityType: 'exerciseLog',
            entityId: ids.logId,
            operation: 'UPSERT_EXERCISE_LOG',
            payload: {
              id: ids.logId,
              sessionId: ids.sessionId,
              exerciseId: 'ex-squat',
              orderIndex: 1,
              exerciseName: 'Back Squat',
              targetSets: 3,
              targetSetsDisplay: '3',
              targetRepsDisplay: '5-8',
              restLabel: '120s',
              workingWeightKg: 62.5,
              completed: true,
              notes: 'No legacy summary',
              nextSessionTarget: '',
              nextSessionProgression: { action: 'increase_weight', value: 2.5 },
            },
          }),
        }),
        dummyContext
      )
    );

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('SCHEMA_MIGRATION_REQUIRED');
    expect(body.error).toContain('migration 008');
  });

  it('returns 409 SCHEMA_MIGRATION_REQUIRED for structured progression even when non-empty legacy text is provided', async () => {
    const incompleteCases = [
      {
        label: 'incomplete legacy text',
        nextSessionTarget: 'Same weight',
        nextSessionProgression: { action: 'increase_weight', value: 2.5, note: 'pause reps' },
      },
      {
        label: 'formatted summary text (still lossy without JSONB column)',
        nextSessionTarget: 'Increase by 2.5 kg — slow eccentric',
        nextSessionProgression: { action: 'increase_weight', value: 2.5, note: 'slow eccentric' },
      },
    ];

    for (const tc of incompleteCases) {
      const res = unwrapRes(
        await mutateHandler(
          makeEvent('POST', '/.netlify/functions/mutate', {
            headers: { cookie: `stryde_session=${token}` },
            body: JSON.stringify({
              opId: `op-no008-nonempty-${crypto.randomUUID()}`,
              entityType: 'exerciseLog',
              entityId: ids.logId,
              operation: 'UPSERT_EXERCISE_LOG',
              payload: {
                id: ids.logId,
                sessionId: ids.sessionId,
                exerciseId: 'ex-squat',
                orderIndex: 1,
                exerciseName: 'Back Squat',
                targetSets: 3,
                targetSetsDisplay: '3',
                targetRepsDisplay: '5-8',
                restLabel: '120s',
                workingWeightKg: 62.5,
                completed: true,
                notes: tc.label,
                nextSessionTarget: tc.nextSessionTarget,
                nextSessionProgression: tc.nextSessionProgression,
              },
            }),
          }),
          dummyContext
        )
      );

      expect(res.statusCode).toBe(409);
      const body = JSON.parse(res.body);
      expect(body.code).toBe('SCHEMA_MIGRATION_REQUIRED');
      expect(body.error).toContain('migration 008');
    }
  });
});

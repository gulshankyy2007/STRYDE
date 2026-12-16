// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { hashPassword, verifyPassword } from '../../netlify/functions/_lib/auth';
import {
  assertProductionImportTarget,
  exportAthleteBundle,
  importAthleteBundle,
  MIGRATION_TABLES,
  parseExportArgs,
  parseImportArgs,
  validateExportBundle,
  verifyDestinationIntegrity,
  writePrivateExportFile,
} from '../../scripts/productionMigrationLib.mjs';
import { setupTestDatabase } from './testDb';

const SRC_ATH_ID = `mig-ath-${crypto.randomUUID()}`;
const SRC_ATH_EMAIL = `mig-ath-${Date.now()}@stryde.test`;
const SRC_ADM_ID = `mig-adm-${crypto.randomUUID()}`;
const SRC_ADM_EMAIL = `mig-adm-${Date.now()}@stryde.test`;
const SRC_PLAN_ID = `mig-plan-${crypto.randomUUID()}`;
const SRC_TPL_ID = `mig-tpl-${crypto.randomUUID()}`;
const SRC_EX_ID = `mig-ex-${crypto.randomUUID()}`;
const SRC_WEEK_ID = `mig-week-${crypto.randomUUID()}`;
const SRC_PTPL_ID = `mig-ptpl-${crypto.randomUUID()}`;
const SRC_LIB_ID = `mig-lib-${crypto.randomUUID()}`;
const SRC_SCHED_ID = `mig-sched-${crypto.randomUUID()}`;
const SRC_SESS_ID = `mig-sess-${crypto.randomUUID()}`;
const SRC_LOG_ID = `mig-log-${crypto.randomUUID()}`;
const SRC_SET_ID = `mig-set-${crypto.randomUUID()}`;
const SRC_NOTE_ID = `mig-note-${crypto.randomUUID()}`;

async function cleanupMigrationIds(pool: Awaited<ReturnType<typeof setupTestDatabase>>) {
  await pool.query('DELETE FROM users WHERE id IN ($1, $2) OR LOWER(email) = LOWER($3)', [
    SRC_ATH_ID,
    SRC_ADM_ID,
    SRC_ATH_EMAIL,
  ]);
}

async function seedSyntheticSource(pool: Awaited<ReturnType<typeof setupTestDatabase>>) {
  const srcHash = await hashPassword('source-secret-password');
  await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
     VALUES ($1, 'Synthetic Athlete', $2, $3, 'athlete', 'active', TRUE),
            ($4, 'Synthetic Admin', $5, $3, 'admin', 'active', FALSE)`,
    [SRC_ATH_ID, SRC_ATH_EMAIL, srcHash, SRC_ADM_ID, SRC_ADM_EMAIL]
  );
  await pool.query(
    `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery, rules_json, weekly_schedule_json)
     VALUES ($1, $2, 'Plan A', 'Sub', '3-Day', 'RPE 8', 'Linear', 'Std', 'Sleep', '[]'::jsonb, '[]'::jsonb)`,
    [SRC_PLAN_ID, SRC_ATH_ID]
  );
  await pool.query(
    `INSERT INTO workout_templates (id, plan_id, user_id, code, name, short_name, subtitle, schedule_label, assigned_days)
     VALUES ($1, $2, $3, 'W1', 'Chest & Back', 'W1', 'Sub', 'Mon', ARRAY[1]::integer[])`,
    [SRC_TPL_ID, SRC_PLAN_ID, SRC_ATH_ID]
  );
  await pool.query(
    `INSERT INTO exercises (id, template_id, order_index, name, target_sets, target_sets_display, target_reps_display, target_min_reps, target_max_reps, rest_label)
     VALUES ($1, $2, 1, 'Bench Press', 3, '3', '8-10', 8, 10, '90 sec')`,
    [SRC_EX_ID, SRC_TPL_ID]
  );
  await pool.query(
    `INSERT INTO workout_weeks (id, user_id, plan_id, week_number, name, start_date, end_date, status)
     VALUES ($1, $2, $3, 1, 'Week 1', '2026-01-05', '2026-01-11', 'active')`,
    [SRC_WEEK_ID, SRC_ATH_ID, SRC_PLAN_ID]
  );
  await pool.query(
    `INSERT INTO programme_templates (id, user_id, name, description, is_default, days_json)
     VALUES ($1, $2, 'Default Split', 'Desc', TRUE, '[]'::jsonb)`,
    [SRC_PTPL_ID, SRC_ATH_ID]
  );
  await pool.query(
    `INSERT INTO exercise_library (id, user_id, name, category, measurement_type, default_sets, default_reps_display, default_rest_label, is_original)
     VALUES ($1, $2, 'Bench Press', 'Chest', 'weight_reps', 3, '8-10', '90 sec', TRUE)`,
    [SRC_LIB_ID, SRC_ATH_ID]
  );
  await pool.query(
    `INSERT INTO scheduled_workouts (id, user_id, plan_id, template_id, template_code, week_number, day_of_week, day_name, scheduled_date, title, status, session_id, week_id)
     VALUES ($1, $2, $3, $4, 'W1', 1, 1, 'Monday', '2026-01-05', 'Chest & Back', 'completed', $5, $6)`,
    [SRC_SCHED_ID, SRC_ATH_ID, SRC_PLAN_ID, SRC_TPL_ID, SRC_SESS_ID, SRC_WEEK_ID]
  );
  await pool.query(
    `INSERT INTO workout_sessions (id, user_id, scheduled_workout_id, template_id, template_code, title, week_number, day_of_week, session_date, status, prescribed_snapshot, started_at, completed_at)
     VALUES ($1, $2, $3, $4, 'W1', 'Chest & Back', 1, 1, '2026-01-05', 'completed', '{}'::jsonb, NOW(), NOW())`,
    [SRC_SESS_ID, SRC_ATH_ID, SRC_SCHED_ID, SRC_TPL_ID]
  );
  await pool.query(
    `INSERT INTO exercise_logs (id, session_id, user_id, exercise_id, order_index, exercise_name, target_sets, target_sets_display, target_reps_display, rest_label, working_weight_kg, completed)
     VALUES ($1, $2, $3, $4, 1, 'Bench Press', 3, '3', '8-10', '90 sec', 80, TRUE)`,
    [SRC_LOG_ID, SRC_SESS_ID, SRC_ATH_ID, SRC_EX_ID]
  );
  await pool.query(
    `INSERT INTO set_records (id, exercise_log_id, session_id, user_id, set_number, reps, raw_value, is_completed, weight_kg, status)
     VALUES ($1, $2, $3, $4, 1, 8, '8', TRUE, 80, 'completed')`,
    [SRC_SET_ID, SRC_LOG_ID, SRC_SESS_ID, SRC_ATH_ID]
  );
  await pool.query(
    `INSERT INTO session_notes (id, session_id, user_id, general_note, pre_match_adjusted)
     VALUES ($1, $2, $3, 'Strong session', FALSE)`,
    [SRC_NOTE_ID, SRC_SESS_ID, SRC_ATH_ID]
  );
}

describe('Production Destination & CLI Safety Guards', () => {
  it('1-3. rejects wrong production hostname, wrong database name, and localhost/private targets', () => {
    expect(() =>
      assertProductionImportTarget('postgresql://u:p@wrong-host.neon.tech/neondb?sslmode=require', {
        expectedHost: 'ep-right-host.neon.tech',
        expectedDb: 'neondb',
      })
    ).toThrow(/hostname mismatch/);

    expect(() =>
      assertProductionImportTarget('postgresql://u:p@ep-right-host.neon.tech/wrongdb?sslmode=require', {
        expectedHost: 'ep-right-host.neon.tech',
        expectedDb: 'neondb',
      })
    ).toThrow(/database mismatch/);

    expect(() =>
      assertProductionImportTarget('postgresql://u:p@127.0.0.1:5432/neondb', {
        expectedHost: '127.0.0.1',
        expectedDb: 'neondb',
      })
    ).toThrow(/local or private host/);

    expect(() =>
      assertProductionImportTarget('postgresql://u:p@192.168.1.50:5432/neondb', {
        expectedHost: '192.168.1.50',
        expectedDb: 'neondb',
      })
    ).toThrow(/local or private host/);

    expect(() =>
      assertProductionImportTarget('postgresql://u:p@ep-right-host.neon.tech/neondb?sslmode=disable', {
        expectedHost: 'ep-right-host.neon.tech',
        expectedDb: 'neondb',
      })
    ).toThrow(/Refusing to disable PostgreSQL TLS/);

    const ok = assertProductionImportTarget(
      'postgresql://u:p@ep-right-host.neon.tech/neondb?sslmode=require',
      { expectedHost: 'ep-right-host.neon.tech', expectedDb: 'neondb' }
    );
    expect(ok.hostname).toBe('ep-right-host.neon.tech');
    expect(ok.dbName).toBe('neondb');
    expect(ok.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('13. rejects unknown, incomplete, or contradictory CLI arguments', () => {
    expect(() => parseExportArgs(['--unknown-flag'])).toThrow(/Unknown or unexpected argument/);
    expect(() => parseExportArgs(['--out'])).toThrow(/Missing value for --out/);
    expect(() => parseExportArgs(['--athlete-id', '--out'])).toThrow(/Missing value for --athlete-id/);

    expect(() => parseImportArgs(['--bogus'])).toThrow(/Unknown or unexpected argument/);
    expect(() => parseImportArgs(['--in'])).toThrow(/Missing value for --in/);
    expect(() => parseImportArgs(['--dry-run', '--confirm-production-import'])).toThrow(
      /Contradictory flags/
    );
  });
});

describe('Production Data Export & Import Workflow', () => {
  let bundle: Awaited<ReturnType<typeof exportAthleteBundle>>;

  beforeAll(async () => {
    const pool = await setupTestDatabase();
    await cleanupMigrationIds(pool);
    await seedSyntheticSource(pool);
    bundle = await exportAthleteBundle(pool, SRC_ATH_ID);
    await cleanupMigrationIds(pool);
  });

  beforeEach(async () => {
    const pool = await setupTestDatabase();
    await cleanupMigrationIds(pool);
  });

  afterAll(async () => {
    const pool = await setupTestDatabase();
    await cleanupMigrationIds(pool);
  });

  it('12. exports consistently using REPEATABLE READ READ ONLY snapshot without admins or hashes', () => {
    expect(bundle.athlete.id).toBe(SRC_ATH_ID);
    expect(bundle.athlete.role).toBe('athlete');
    expect('password_hash' in bundle.athlete).toBe(false);
    for (const table of MIGRATION_TABLES) {
      expect(bundle.counts[table]).toBe(1);
    }
    expect(() => validateExportBundle(bundle)).not.toThrow();
  });

  it('4. refuses actual import without explicit confirmation flag', async () => {
    const pool = await setupTestDatabase();
    await expect(
      importAthleteBundle(pool, bundle, { dryRun: false, confirm: false })
    ).rejects.toThrow(/--confirm-production-import/);
  });

  it('5. genuine dry-run executes full inserts & checks then rolls back with zero persistent changes', async () => {
    const pool = await setupTestDatabase();
    const res = await importAthleteBundle(pool, bundle, { dryRun: true, confirm: false });
    expect(res.dryRun).toBe(true);
    expect(res.committed).toBe(false);
    expect(res.intendedCounts?.users).toBe(1);
    for (const table of MIGRATION_TABLES) {
      expect(res.intendedCounts?.[table]).toBe(1);
    }

    const userCheck = await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID]);
    expect(userCheck.rows.length).toBe(0);
    const setCheck = await pool.query('SELECT id FROM set_records WHERE id = $1', [SRC_SET_ID]);
    expect(setCheck.rows.length).toBe(0);
  });

  it('6 & 9. commits actual import with random unusable password hash and rejects case-insensitive email conflict', async () => {
    const pool = await setupTestDatabase();
    const res = await importAthleteBundle(pool, bundle, { dryRun: false, confirm: true });
    expect(res.dryRun).toBe(false);
    expect(res.committed).toBe(true);
    expect(res.insertedCounts?.users).toBe(1);
    for (const table of MIGRATION_TABLES) {
      expect(res.insertedCounts?.[table]).toBe(1);
    }

    const userRow = (
      await pool.query(
        'SELECT id, role, has_athlete_access, password_hash FROM users WHERE id = $1',
        [SRC_ATH_ID]
      )
    ).rows[0];
    expect(userRow.role).toBe('athlete');
    expect(userRow.has_athlete_access).toBe(true);
    expect(await verifyPassword('source-secret-password', userRow.password_hash)).toBe(false);

    // Case-insensitive email conflict with a different user ID must also be rejected
    const differentIdSameEmail = structuredClone(bundle);
    differentIdSameEmail.athlete.id = `mig-other-${crypto.randomUUID()}`;
    differentIdSameEmail.athlete.email = SRC_ATH_EMAIL.toUpperCase();
    for (const table of MIGRATION_TABLES) {
      for (const row of differentIdSameEmail.tables[table]) {
        if ('user_id' in row) row.user_id = differentIdSameEmail.athlete.id;
      }
    }
    await expect(
      importAthleteBundle(pool, differentIdSameEmail, { dryRun: true })
    ).rejects.toThrow(/conflicting records/);
  });

  it('7. rolls back the entire transaction if a late-stage insert fails', async () => {
    const pool = await setupTestDatabase();
    const badBundle = structuredClone(bundle);
    badBundle.tables.set_records[0].set_number = 999;

    await expect(
      importAthleteBundle(pool, badBundle, { dryRun: false, confirm: true })
    ).rejects.toThrow();

    const userCheck = await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID]);
    expect(userCheck.rows.length).toBe(0);
    const planCheck = await pool.query('SELECT id FROM workout_plans WHERE id = $1', [SRC_PLAN_ID]);
    expect(planCheck.rows.length).toBe(0);
  });

  it('8. rejects every relationship and ownership violation', () => {
    const mutateAndExpectFail = (mutator: (b: typeof bundle) => void, pattern: RegExp) => {
      const copy = structuredClone(bundle);
      mutator(copy);
      expect(() => validateExportBundle(copy)).toThrow(pattern);
    };

    mutateAndExpectFail((b) => {
      b.tables.workout_plans[0].user_id = 'other-user';
    }, /Ownership mismatch/);
    mutateAndExpectFail((b) => {
      b.tables.workout_templates[0].plan_id = 'missing-plan';
    }, /Orphan workout_template/);
    mutateAndExpectFail((b) => {
      b.tables.exercises[0].template_id = 'missing-tpl';
    }, /Orphan exercise/);
    mutateAndExpectFail((b) => {
      b.tables.workout_weeks[0].source_week_id = 'missing-week';
    }, /source_week/);
    mutateAndExpectFail((b) => {
      b.tables.workout_weeks[0].source_template_id = 'missing-prog-tpl';
    }, /source_template/);
    mutateAndExpectFail((b) => {
      b.tables.scheduled_workouts[0].week_id = 'missing-week';
    }, /Orphan scheduled_workout.*week/);
    mutateAndExpectFail((b) => {
      b.tables.scheduled_workouts[0].session_id = 'missing-sess';
    }, /Orphan scheduled_workout.*session/);
    mutateAndExpectFail((b) => {
      b.tables.scheduled_workouts[0].session_id = null;
      b.tables.workout_sessions[0].scheduled_workout_id = 'missing-sched';
    }, /Orphan workout_session/);
    mutateAndExpectFail((b) => {
      b.tables.exercise_logs[0].exercise_id = 'missing-ex';
    }, /Orphan exercise_log.*exercise/);
    mutateAndExpectFail((b) => {
      b.tables.set_records[0].exercise_log_id = 'missing-log';
    }, /Orphan set_record.*exercise_log/);
    mutateAndExpectFail((b) => {
      b.tables.session_notes[0].session_id = 'missing-sess';
    }, /Orphan session_note/);
  });

  it('10. serializes concurrent import attempts so only one succeeds and no partial/duplicate rows exist', async () => {
    const pool = await setupTestDatabase();
    const results = await Promise.allSettled([
      importAthleteBundle(pool, bundle, { dryRun: false, confirm: true }),
      importAthleteBundle(pool, bundle, { dryRun: false, confirm: true }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const userCount = (
      await pool.query('SELECT COUNT(*)::int AS c FROM users WHERE id = $1', [SRC_ATH_ID])
    ).rows[0].c;
    expect(userCount).toBe(1);
  });

  it('11. enforces 0700 dedicated export dir, 0600 file perms, rejects symlinked .local-pg/dir/dest, nested paths, and cleans temp files', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stryde-mig-test-'));
    try {
      fs.chmodSync(tmpRoot, 0o755);
      const localPgDir = path.join(tmpRoot, '.local-pg');
      fs.mkdirSync(localPgDir, { mode: 0o755 });
      const exportDir = path.join(localPgDir, 'production-export');
      const target = path.join(exportDir, 'production-export.json');

      // Pre-create exportDir with 0755 and target with 0644
      fs.mkdirSync(exportDir, { mode: 0o755 });
      fs.writeFileSync(target, '{}', { mode: 0o644 });
      fs.chmodSync(target, 0o644);

      writePrivateExportFile(target, bundle, { exportDir, rootDir: tmpRoot });

      // Unrelated parent directory permissions must remain unchanged (0755)
      expect(fs.statSync(tmpRoot).mode & 0o777).toBe(0o755);
      expect(fs.statSync(localPgDir).mode & 0o777).toBe(0o755);
      // Dedicated export directory is 0700 and export file is 0600
      expect(fs.statSync(exportDir).mode & 0o777).toBe(0o700);
      expect(fs.statSync(target).mode & 0o777).toBe(0o600);

      // Nested output paths inside exportDir must be rejected
      expect(() =>
        writePrivateExportFile(path.join(exportDir, 'nested', 'out.json'), bundle, {
          exportDir,
          rootDir: tmpRoot,
        })
      ).toThrow(/filename directly inside/);

      // Path traversal outside dedicated directory must be rejected
      expect(() =>
        writePrivateExportFile(path.join(exportDir, '..', 'outside.json'), bundle, {
          exportDir,
          rootDir: tmpRoot,
        })
      ).toThrow(/filename directly inside/);

      // Symlinked destination file must be rejected
      const linkFile = path.join(exportDir, 'symlink-export.json');
      fs.symlinkSync(target, linkFile);
      expect(() =>
        writePrivateExportFile(linkFile, bundle, { exportDir, rootDir: tmpRoot })
      ).toThrow(/symbolic link/);
      fs.unlinkSync(linkFile);

      // Symlinked export directory must be rejected
      const linkDir = path.join(localPgDir, 'symlink-export-dir');
      fs.symlinkSync(exportDir, linkDir);
      expect(() =>
        writePrivateExportFile(path.join(linkDir, 'out.json'), bundle, {
          exportDir: linkDir,
          rootDir: tmpRoot,
        })
      ).toThrow(/symbolic link/);

      // Symlinked .local-pg parent must be rejected
      const realParent = path.join(tmpRoot, 'real-parent');
      fs.mkdirSync(realParent, { mode: 0o755 });
      const symLocalPg = path.join(tmpRoot, 'sym-local-pg');
      fs.symlinkSync(realParent, symLocalPg);
      const symChildExportDir = path.join(symLocalPg, 'production-export');
      expect(() =>
        writePrivateExportFile(path.join(symChildExportDir, 'out.json'), bundle, {
          exportDir: symChildExportDir,
          rootDir: tmpRoot,
        })
      ).toThrow(/symbolic link/);

      // Temp files must be cleaned up after serialization/write failure
      const circular = { ...bundle } as Record<string, unknown>;
      circular.self = circular;
      expect(() =>
        writePrivateExportFile(path.join(exportDir, 'fail.json'), circular as unknown as typeof bundle, {
          exportDir,
          rootDir: tmpRoot,
        })
      ).toThrow();
      const leftoverTmps = fs.readdirSync(exportDir).filter((f) => f.includes('.tmp-'));
      expect(leftoverTmps).toEqual([]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('14. post-import verification rejects missing ID, extra ID, wrong owner, and mismatched exercise/template and rolls back', async () => {
    const pool = await setupTestDatabase();
    const otherUserId = `mig-other-owner-${crypto.randomUUID()}`;
    const otherEmail = `mig-other-${Date.now()}@stryde.test`;
    const otherHash = await hashPassword('other-pass-123');

    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
       VALUES ($1, 'Other', $2, $3, 'athlete', 'active', TRUE)`,
      [otherUserId, otherEmail, otherHash]
    );

    const runInRolledBackTx = async (tamper: (client: PoolClient) => Promise<void>) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Insert valid baseline rows via import logic? No, insert directly inside tx, tamper, then verifyDestinationIntegrity
        await client.query(
          `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
           VALUES ($1, $2, $3, $4, 'athlete', 'active', TRUE)`,
          [bundle.athlete.id, bundle.athlete.name, bundle.athlete.email, otherHash]
        );
        const wp = bundle.tables.workout_plans[0];
        await client.query(
          `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery)
           VALUES ($1, $2, $3, '', $4, $5, $6, $7, $8)`,
          [wp.id, wp.user_id, wp.name, wp.split_format, wp.target_intensity, wp.overload_system, wp.volume_management, wp.primary_recovery]
        );
        const wt = bundle.tables.workout_templates[0];
        await client.query(
          `INSERT INTO workout_templates (id, plan_id, user_id, code, name, short_name, schedule_label, assigned_days)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [wt.id, wt.plan_id, wt.user_id, wt.code, wt.name, wt.short_name, wt.schedule_label, wt.assigned_days]
        );
        const ex = bundle.tables.exercises[0];
        await client.query(
          `INSERT INTO exercises (id, template_id, order_index, name, target_sets, target_sets_display, target_reps_display, target_min_reps, target_max_reps, rest_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [ex.id, ex.template_id, ex.order_index, ex.name, ex.target_sets, ex.target_sets_display, ex.target_reps_display, ex.target_min_reps, ex.target_max_reps, ex.rest_label]
        );
        await tamper(client);
        await verifyDestinationIntegrity(client, bundle);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    };

    try {
      // Missing expected ID (workout_weeks not inserted)
      await expect(runInRolledBackTx(async () => {})).rejects.toThrow(/Missing expected record/);
      expect((await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID])).rows.length).toBe(0);

      // Unexpected extra ID in workout_plans
      await expect(
        runInRolledBackTx(async (client) => {
          await client.query(
            `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery)
             VALUES ('extra-plan-id', $1, 'Extra', '', '3-Day', 'RPE 8', 'Linear', 'Std', 'Sleep')`,
            [SRC_ATH_ID]
          );
        })
      ).rejects.toThrow(/Unexpected extra record in "workout_plans"/);
      expect((await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID])).rows.length).toBe(0);

      // Wrong athlete owner on workout_plans
      await expect(
        runInRolledBackTx(async (client) => {
          await client.query('UPDATE workout_plans SET user_id = $1 WHERE id = $2', [
            otherUserId,
            SRC_PLAN_ID,
          ]);
        })
      ).rejects.toThrow(/Ownership mismatch in "workout_plans"/);
      expect((await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID])).rows.length).toBe(0);

      // Mismatched exercise/template relationship
      const altTplId = `alt-tpl-${crypto.randomUUID()}`;
      const twoTplBundle = structuredClone(bundle);
      twoTplBundle.tables.workout_templates.push({
        ...twoTplBundle.tables.workout_templates[0],
        id: altTplId,
        code: 'W2',
      });
      await expect(
        (async () => {
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access)
               VALUES ($1, $2, $3, $4, 'athlete', 'active', TRUE)`,
              [bundle.athlete.id, bundle.athlete.name, bundle.athlete.email, otherHash]
            );
            const wp = bundle.tables.workout_plans[0];
            await client.query(
              `INSERT INTO workout_plans (id, user_id, name, subtitle, split_format, target_intensity, overload_system, volume_management, primary_recovery)
               VALUES ($1, $2, $3, '', $4, $5, $6, $7, $8)`,
              [wp.id, wp.user_id, wp.name, wp.split_format, wp.target_intensity, wp.overload_system, wp.volume_management, wp.primary_recovery]
            );
            const wt = bundle.tables.workout_templates[0];
            await client.query(
              `INSERT INTO workout_templates (id, plan_id, user_id, code, name, short_name, schedule_label, assigned_days)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8), ($9, $2, $3, 'W2', 'Alt', 'W2', 'Tue', ARRAY[2]::integer[])`,
              [wt.id, wt.plan_id, wt.user_id, wt.code, wt.name, wt.short_name, wt.schedule_label, wt.assigned_days, altTplId]
            );
            const ex = bundle.tables.exercises[0];
            await client.query(
              `INSERT INTO exercises (id, template_id, order_index, name, target_sets, target_sets_display, target_reps_display, target_min_reps, target_max_reps, rest_label)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
              [ex.id, altTplId, ex.order_index, ex.name, ex.target_sets, ex.target_sets_display, ex.target_reps_display, ex.target_min_reps, ex.target_max_reps, ex.rest_label]
            );
            await verifyDestinationIntegrity(client, twoTplBundle);
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
        })()
      ).rejects.toThrow(/Exercise template mismatch/);
      expect((await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID])).rows.length).toBe(0);
    } finally {
      await pool.query('DELETE FROM users WHERE id = $1', [otherUserId]);
    }
  });

  it('15. inserts programme_templates before workout_weeks and handles self-referencing source_week_id regardless of array order', async () => {
    const pool = await setupTestDatabase();
    const week2Id = `mig-week2-${crypto.randomUUID()}`;
    const depBundle = structuredClone(bundle);
    // Child week appears BEFORE parent week in bundle array, and references programme_template
    depBundle.tables.workout_weeks[0].source_template_id = SRC_PTPL_ID;
    depBundle.tables.workout_weeks[0].source_week_id = week2Id;
    depBundle.tables.workout_weeks.push({
      ...depBundle.tables.workout_weeks[0],
      id: week2Id,
      week_number: 2,
      name: 'Week 2 Source',
      source_week_id: null,
      source_template_id: SRC_PTPL_ID,
    });
    depBundle.counts.workout_weeks = 2;

    expect(MIGRATION_TABLES.indexOf('programme_templates')).toBeLessThan(
      MIGRATION_TABLES.indexOf('workout_weeks')
    );

    const res = await importAthleteBundle(pool, depBundle, { dryRun: false, confirm: true });
    expect(res.committed).toBe(true);
    expect(res.insertedCounts?.workout_weeks).toBe(2);

    const weekRow = (
      await pool.query(
        'SELECT source_week_id, source_template_id FROM workout_weeks WHERE id = $1',
        [SRC_WEEK_ID]
      )
    ).rows[0];
    expect(weekRow.source_week_id).toBe(week2Id);
    expect(weekRow.source_template_id).toBe(SRC_PTPL_ID);
  });

  it('16. importAthleteBundle() rolls back all records when post-insert integrity verification fails', async () => {
    const pool = await setupTestDatabase();
    await expect(
      importAthleteBundle(pool, bundle, {
        dryRun: false,
        confirm: true,
        _beforeVerify: async (client) => {
          await client.query('DELETE FROM session_notes WHERE id = $1', [SRC_NOTE_ID]);
        },
      })
    ).rejects.toThrow(/Missing expected record in "session_notes"/);

    expect((await pool.query('SELECT id FROM users WHERE id = $1', [SRC_ATH_ID])).rows.length).toBe(0);
    expect((await pool.query('SELECT id FROM workout_plans WHERE id = $1', [SRC_PLAN_ID])).rows.length).toBe(0);
    expect((await pool.query('SELECT id FROM workout_templates WHERE id = $1', [SRC_TPL_ID])).rows.length).toBe(0);
    expect((await pool.query('SELECT id FROM workout_sessions WHERE id = $1', [SRC_SESS_ID])).rows.length).toBe(0);
  });
});

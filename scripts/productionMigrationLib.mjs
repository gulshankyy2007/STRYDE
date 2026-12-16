import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { buildPgSslConfig } from './pgSsl.mjs';

export const MIGRATION_TABLES = Object.freeze([
  'workout_plans',
  'workout_templates',
  'exercises',
  'programme_templates',
  'workout_weeks',
  'exercise_library',
  'scheduled_workouts',
  'workout_sessions',
  'exercise_logs',
  'set_records',
  'session_notes',
]);

const ALLOWED_TABLE_SET = new Set(MIGRATION_TABLES);

const TABLE_COLUMNS = Object.freeze({
  workout_plans: [
    'id',
    'user_id',
    'name',
    'subtitle',
    'split_format',
    'target_intensity',
    'overload_system',
    'volume_management',
    'primary_recovery',
    'rules_json',
    'weekly_schedule_json',
    'created_at',
    'updated_at',
  ],
  workout_templates: [
    'id',
    'plan_id',
    'user_id',
    'code',
    'name',
    'short_name',
    'subtitle',
    'schedule_label',
    'assigned_days',
    'created_at',
    'updated_at',
  ],
  exercises: [
    'id',
    'template_id',
    'order_index',
    'name',
    'target_sets',
    'target_sets_display',
    'target_reps_display',
    'target_min_reps',
    'target_max_reps',
    'is_per_side',
    'is_bodyweight',
    'rest_label',
    'is_pre_match_reducible',
  ],
  workout_weeks: [
    'id',
    'user_id',
    'plan_id',
    'week_number',
    'name',
    'description',
    'start_date',
    'end_date',
    'status',
    'source_week_id',
    'source_template_id',
    'version',
    'created_at',
    'updated_at',
  ],
  programme_templates: [
    'id',
    'user_id',
    'name',
    'description',
    'is_default',
    'days_json',
    'created_at',
    'updated_at',
  ],
  exercise_library: [
    'id',
    'user_id',
    'name',
    'category',
    'measurement_type',
    'default_sets',
    'default_reps_display',
    'default_rest_label',
    'description',
    'notes',
    'is_original',
    'is_archived',
    'created_at',
    'updated_at',
  ],
  scheduled_workouts: [
    'id',
    'user_id',
    'plan_id',
    'template_id',
    'template_code',
    'week_number',
    'day_of_week',
    'day_name',
    'scheduled_date',
    'title',
    'focus_label',
    'is_recovery_day',
    'is_pre_match',
    'status',
    'session_id',
    'version',
    'updated_at',
    'week_id',
    'category',
    'custom_exercises',
  ],
  workout_sessions: [
    'id',
    'user_id',
    'scheduled_workout_id',
    'template_id',
    'template_code',
    'title',
    'session_subtitle',
    'week_number',
    'day_of_week',
    'session_date',
    'status',
    'is_pre_match',
    'prescribed_snapshot',
    'started_at',
    'completed_at',
    'version',
    'updated_at',
    'category',
  ],
  exercise_logs: [
    'id',
    'session_id',
    'user_id',
    'exercise_id',
    'order_index',
    'exercise_name',
    'target_sets',
    'target_sets_display',
    'target_reps_display',
    'rest_label',
    'warmup_weight_kg',
    'working_weight_kg',
    'notes',
    'next_session_target',
    'completed',
    'version',
    'updated_at',
    'category',
    'measurement_type',
    'description',
  ],
  set_records: [
    'id',
    'exercise_log_id',
    'session_id',
    'user_id',
    'set_number',
    'reps',
    'raw_value',
    'is_completed',
    'needs_review',
    'review_reason',
    'updated_at',
    'weight_kg',
    'set_type',
    'status',
    'measurement_type',
    'duration_seconds',
    'note',
  ],
  session_notes: [
    'id',
    'session_id',
    'user_id',
    'general_note',
    'pre_match_adjusted',
    'updated_at',
  ],
});

const JSONB_COLUMNS = new Set([
  'rules_json',
  'weekly_schedule_json',
  'days_json',
  'custom_exercises',
  'prescribed_snapshot',
]);

const DATE_COLUMNS = new Set([
  'start_date',
  'end_date',
  'scheduled_date',
  'session_date',
]);

function isPrivateOrLocalHost(hostname) {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function assertProductionImportTarget(
  connectionString,
  {
    expectedHost = process.env.EXPECTED_PROD_DB_HOST,
    expectedDb = process.env.EXPECTED_PROD_DB_NAME,
    env = process.env,
  } = {}
) {
  if (!connectionString || !connectionString.trim()) {
    throw new Error('DATABASE_URL is required for the target production database.');
  }
  if (!expectedHost || !expectedHost.trim()) {
    throw new Error(
      'EXPECTED_PROD_DB_HOST (or --expected-host) is required to verify the production destination.'
    );
  }
  if (!expectedDb || !expectedDb.trim()) {
    throw new Error(
      'EXPECTED_PROD_DB_NAME (or --expected-db) is required to verify the production destination.'
    );
  }

  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL URL.');
  }

  const hostname = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, '');

  if (isPrivateOrLocalHost(hostname)) {
    throw new Error(
      `Refusing production import target: "${hostname}" is a local or private host.`
    );
  }
  if (hostname !== expectedHost.trim().toLowerCase()) {
    throw new Error(
      `Production destination hostname mismatch: got "${hostname}", expected "${expectedHost.trim().toLowerCase()}".`
    );
  }
  if (dbName !== expectedDb.trim()) {
    throw new Error(
      `Production destination database mismatch: got "${dbName || '(empty)'}", expected "${expectedDb.trim()}".`
    );
  }

  const ssl = buildPgSslConfig(connectionString, {
    ...env,
    CONTEXT: 'production',
    DATABASE_SSL: env.DATABASE_SSL ?? 'true',
  });
  if (!ssl || ssl.rejectUnauthorized !== true) {
    throw new Error('Production PostgreSQL connection must enforce TLS certificate verification.');
  }

  return { hostname, dbName, ssl };
}

export const DEFAULT_EXPORT_DIR = '.local-pg/production-export';
export const DEFAULT_EXPORT_FILE = '.local-pg/production-export/production-export.json';

export function parseExportArgs(argv) {
  const args = {
    athleteId: 'user-ramanujan',
    out: DEFAULT_EXPORT_FILE,
    allowRemoteSource: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--athlete-id') {
      const val = argv[++i];
      if (!val || val.startsWith('-')) {
        throw new Error('Missing value for --athlete-id.');
      }
      args.athleteId = val;
    } else if (a === '--out') {
      const val = argv[++i];
      if (!val || val.startsWith('-')) {
        throw new Error('Missing value for --out.');
      }
      args.out = val;
    } else if (a === '--allow-remote-source') {
      args.allowRemoteSource = true;
    } else {
      throw new Error(`Unknown or unexpected argument: ${a}`);
    }
  }
  return args;
}

export function parseImportArgs(argv) {
  const args = {
    inPath: DEFAULT_EXPORT_FILE,
    confirm: false,
    dryRun: true,
    sawDryRun: false,
    sawConfirm: false,
    expectedHost: undefined,
    expectedDb: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--in') {
      const val = argv[++i];
      if (!val || val.startsWith('-')) {
        throw new Error('Missing value for --in.');
      }
      args.inPath = val;
    } else if (a === '--expected-host') {
      const val = argv[++i];
      if (!val || val.startsWith('-')) {
        throw new Error('Missing value for --expected-host.');
      }
      args.expectedHost = val;
    } else if (a === '--expected-db') {
      const val = argv[++i];
      if (!val || val.startsWith('-')) {
        throw new Error('Missing value for --expected-db.');
      }
      args.expectedDb = val;
    } else if (a === '--confirm-production-import') {
      args.sawConfirm = true;
      args.confirm = true;
      args.dryRun = false;
    } else if (a === '--dry-run') {
      args.sawDryRun = true;
      args.dryRun = true;
    } else {
      throw new Error(`Unknown or unexpected argument: ${a}`);
    }
  }

  if (args.sawDryRun && args.sawConfirm) {
    throw new Error('Contradictory flags: cannot combine --dry-run and --confirm-production-import.');
  }

  return args;
}

function assertNoSymlinkComponents(rootDir, targetDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetDir);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(
      `Export directory "${resolvedTarget}" must be inside trusted root "${resolvedRoot}".`
    );
  }

  let current = resolvedRoot;
  const parts = rel.split(path.sep).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    let stat = null;
    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
        throw err;
      }
    }
    if (stat) {
      if (stat.isSymbolicLink()) {
        throw new Error(`Refusing export path "${current}": component is a symbolic link.`);
      }
      if (!stat.isDirectory()) {
        throw new Error(`Refusing export path "${current}": component is not a directory.`);
      }
    }
  }
  return resolvedTarget;
}

function ensurePrivateExportDir(exportDir, rootDir = process.cwd()) {
  const resolvedDir = assertNoSymlinkComponents(rootDir, exportDir);
  const parentDir = path.dirname(resolvedDir);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  if (!fs.existsSync(resolvedDir)) {
    fs.mkdirSync(resolvedDir, { mode: 0o700 });
  }
  fs.chmodSync(resolvedDir, 0o700);
  return resolvedDir;
}

export function writePrivateExportFile(
  outPath,
  bundle,
  { exportDir = DEFAULT_EXPORT_DIR, rootDir = process.cwd() } = {}
) {
  const resolvedExportDir = ensurePrivateExportDir(exportDir, rootDir);
  const resolvedTarget = path.resolve(outPath);
  const rel = path.relative(resolvedExportDir, resolvedTarget);
  if (
    !rel ||
    rel === '.' ||
    rel === '..' ||
    rel.startsWith('..') ||
    path.isAbsolute(rel) ||
    rel.includes('/') ||
    rel.includes('\\')
  ) {
    throw new Error(
      `Refusing to write export: output must be a filename directly inside "${resolvedExportDir}".`
    );
  }

  let targetStat = null;
  try {
    targetStat = fs.lstatSync(resolvedTarget);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
      throw err;
    }
  }
  if (targetStat) {
    if (targetStat.isSymbolicLink()) {
      throw new Error(`Refusing to write export: destination "${resolvedTarget}" is a symbolic link.`);
    }
    if (targetStat.isDirectory()) {
      throw new Error(`Refusing to write export: destination "${resolvedTarget}" is a directory.`);
    }
  }

  const tmpPath = path.join(
    resolvedExportDir,
    `.${path.basename(resolvedTarget)}.tmp-${process.pid}-${crypto.randomUUID()}`
  );
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(bundle, null, 2), { mode: 0o600, flag: 'wx' });
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, resolvedTarget);
    fs.chmodSync(resolvedTarget, 0o600);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp cleanup error
    }
    throw err;
  }
  return resolvedTarget;
}

function assertAllowedTable(tableName) {
  if (!ALLOWED_TABLE_SET.has(tableName)) {
    throw new Error(`Table "${tableName}" is not in the migration allowlist.`);
  }
}

function serializeRowForExport(tableName, row) {
  const cols = TABLE_COLUMNS[tableName];
  const out = {};
  for (const col of cols) {
    const val = row[col];
    if (val instanceof Date) {
      out[col] = DATE_COLUMNS.has(col) ? val.toISOString().slice(0, 10) : val.toISOString();
    } else {
      out[col] = val ?? null;
    }
  }
  return out;
}

function formatParamValue(col, val) {
  if (val === undefined || val === null) return null;
  if (JSONB_COLUMNS.has(col)) {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

export async function exportAthleteBundle(pool, athleteId = 'user-ramanujan') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const userRes = await client.query(
      `SELECT id, name, email, role, status, has_athlete_access, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [athleteId]
    );

    if (userRes.rows.length === 0) {
      throw new Error(`Source athlete "${athleteId}" was not found.`);
    }

    const rawUser = userRes.rows[0];
    if (rawUser.role !== 'athlete') {
      throw new Error(`Refusing to export non-athlete account "${athleteId}" (role: ${rawUser.role}).`);
    }

    const athlete = {
      id: rawUser.id,
      name: rawUser.name,
      email: rawUser.email,
      role: 'athlete',
      status: rawUser.status || 'active',
      has_athlete_access: Boolean(rawUser.has_athlete_access ?? true),
      created_at:
        rawUser.created_at instanceof Date
          ? rawUser.created_at.toISOString()
          : String(rawUser.created_at),
    };

    const tables = {};
    const counts = {};

    for (const table of MIGRATION_TABLES) {
      assertAllowedTable(table);
      const cols = TABLE_COLUMNS[table].join(', ');
      let res;
      if (table === 'exercises') {
        res = await client.query(
          `SELECT ${cols.split(', ').map((c) => `e.${c}`).join(', ')}
           FROM exercises e
           JOIN workout_templates wt ON wt.id = e.template_id
           WHERE wt.user_id = $1
           ORDER BY e.template_id ASC, e.order_index ASC, e.id ASC`,
          [athlete.id]
        );
      } else {
        res = await client.query(
          `SELECT ${cols}
           FROM ${table}
           WHERE user_id = $1
           ORDER BY id ASC`,
          [athlete.id]
        );
      }
      tables[table] = res.rows.map((r) => serializeRowForExport(table, r));
      counts[table] = tables[table].length;
    }

    const bundle = {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      athlete,
      counts,
      tables,
    };

    validateExportBundle(bundle);
    await client.query('COMMIT');
    return bundle;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve original error
    }
    throw err;
  } finally {
    client.release();
  }
}

export function validateExportBundle(bundle) {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Migration bundle must be a valid JSON object.');
  }
  if (bundle.formatVersion !== 1) {
    throw new Error(`Unsupported migration bundle formatVersion: ${bundle.formatVersion}`);
  }
  const athlete = bundle.athlete;
  if (!athlete || !athlete.id || !athlete.email || !athlete.name) {
    throw new Error('Migration bundle is missing required athlete identity fields.');
  }
  if (athlete.role !== 'athlete') {
    throw new Error(`Refusing non-athlete role "${athlete.role}" in migration bundle.`);
  }
  if ('password_hash' in athlete || 'passwordHash' in athlete) {
    throw new Error('Security violation: migration bundle must never contain password hashes.');
  }

  for (const table of MIGRATION_TABLES) {
    assertAllowedTable(table);
    const rows = bundle.tables?.[table];
    if (!Array.isArray(rows)) {
      throw new Error(`Migration bundle missing array for table "${table}".`);
    }
    if (bundle.counts && bundle.counts[table] !== rows.length) {
      throw new Error(
        `Bundle count mismatch for "${table}": counts=${bundle.counts[table]}, actual=${rows.length}`
      );
    }
    for (const row of rows) {
      if ('user_id' in row && row.user_id !== athlete.id) {
        throw new Error(
          `Ownership mismatch in "${table}" row "${row.id}": expected user_id="${athlete.id}", got "${row.user_id}"`
        );
      }
    }
  }

  const planIds = new Set(bundle.tables.workout_plans.map((r) => r.id));
  const tplIds = new Set(bundle.tables.workout_templates.map((r) => r.id));
  const exIds = new Set(bundle.tables.exercises.map((r) => r.id));
  const libIds = new Set(bundle.tables.exercise_library.map((r) => r.id));
  const weekIds = new Set(bundle.tables.workout_weeks.map((r) => r.id));
  const progTplIds = new Set(bundle.tables.programme_templates.map((r) => r.id));
  const schedById = new Map(bundle.tables.scheduled_workouts.map((r) => [r.id, r]));
  const sessById = new Map(bundle.tables.workout_sessions.map((r) => [r.id, r]));
  const logById = new Map(bundle.tables.exercise_logs.map((r) => [r.id, r]));

  for (const r of bundle.tables.workout_templates) {
    if (!planIds.has(r.plan_id)) throw new Error(`Orphan workout_template "${r.id}" -> plan "${r.plan_id}"`);
  }
  for (const r of bundle.tables.exercises) {
    if (!tplIds.has(r.template_id)) throw new Error(`Orphan exercise "${r.id}" -> template "${r.template_id}"`);
  }
  for (const r of bundle.tables.workout_weeks) {
    if (!planIds.has(r.plan_id)) throw new Error(`Orphan workout_week "${r.id}" -> plan "${r.plan_id}"`);
    if (r.source_week_id && !weekIds.has(r.source_week_id)) {
      throw new Error(`Orphan workout_week "${r.id}" -> source_week "${r.source_week_id}"`);
    }
    if (r.source_template_id && !progTplIds.has(r.source_template_id)) {
      throw new Error(`Orphan workout_week "${r.id}" -> source_template "${r.source_template_id}"`);
    }
  }
  for (const r of bundle.tables.scheduled_workouts) {
    if (!planIds.has(r.plan_id)) throw new Error(`Orphan scheduled_workout "${r.id}" -> plan "${r.plan_id}"`);
    if (r.template_id && !tplIds.has(r.template_id)) {
      throw new Error(`Orphan scheduled_workout "${r.id}" -> template "${r.template_id}"`);
    }
    if (r.week_id && !weekIds.has(r.week_id)) {
      throw new Error(`Orphan scheduled_workout "${r.id}" -> week "${r.week_id}"`);
    }
    if (r.session_id) {
      const linkedSess = sessById.get(r.session_id);
      if (!linkedSess) {
        throw new Error(`Orphan scheduled_workout "${r.id}" -> session "${r.session_id}"`);
      }
      if (linkedSess.scheduled_workout_id !== r.id) {
        throw new Error(
          `Mismatched scheduled_workout/session link: "${r.id}" <-> "${linkedSess.id}"`
        );
      }
    }
  }
  for (const r of bundle.tables.workout_sessions) {
    const sched = schedById.get(r.scheduled_workout_id);
    if (!sched) {
      throw new Error(`Orphan workout_session "${r.id}" -> scheduled_workout "${r.scheduled_workout_id}"`);
    }
    if (sched.session_id && sched.session_id !== r.id) {
      throw new Error(`Mismatched session/scheduled_workout link: "${r.id}" <-> "${sched.id}"`);
    }
    if (!tplIds.has(r.template_id)) {
      throw new Error(`Orphan workout_session "${r.id}" -> template "${r.template_id}"`);
    }
  }
  for (const r of bundle.tables.exercise_logs) {
    if (!sessById.has(r.session_id)) {
      throw new Error(`Orphan exercise_log "${r.id}" -> session "${r.session_id}"`);
    }
    if (!exIds.has(r.exercise_id) && !libIds.has(r.exercise_id)) {
      throw new Error(`Orphan exercise_log "${r.id}" -> exercise "${r.exercise_id}"`);
    }
  }
  for (const r of bundle.tables.set_records) {
    const log = logById.get(r.exercise_log_id);
    if (!log) {
      throw new Error(`Orphan set_record "${r.id}" -> exercise_log "${r.exercise_log_id}"`);
    }
    if (!sessById.has(r.session_id)) {
      throw new Error(`Orphan set_record "${r.id}" -> session "${r.session_id}"`);
    }
    if (log.session_id !== r.session_id) {
      throw new Error(
        `Mismatched set_record "${r.id}" session_id="${r.session_id}" vs exercise_log.session_id="${log.session_id}"`
      );
    }
  }
  for (const r of bundle.tables.session_notes) {
    if (!sessById.has(r.session_id)) {
      throw new Error(`Orphan session_note "${r.id}" -> session "${r.session_id}"`);
    }
  }
}

async function detectConflicts(client, bundle) {
  const conflicts = [];

  const userConflict = await client.query(
    `SELECT id, email FROM users WHERE id = $1 OR LOWER(email) = LOWER($2)`,
    [bundle.athlete.id, bundle.athlete.email]
  );
  if (userConflict.rows.length > 0) {
    conflicts.push({
      table: 'users',
      ids: userConflict.rows.map((r) => `${r.id} (${r.email})`),
    });
  }

  for (const table of MIGRATION_TABLES) {
    assertAllowedTable(table);
    const ids = bundle.tables[table].map((r) => r.id);
    if (ids.length === 0) continue;
    const res = await client.query(
      `SELECT id FROM ${table} WHERE id = ANY($1::text[])`,
      [ids]
    );
    if (res.rows.length > 0) {
      conflicts.push({
        table,
        ids: res.rows.map((r) => r.id),
      });
    }
  }

  return conflicts;
}

export async function verifyDestinationIntegrity(client, bundle) {
  const athleteId = bundle.athlete.id;

  const userRes = await client.query(
    `SELECT id, email, role, has_athlete_access
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [athleteId]
  );
  if (userRes.rows.length !== 1) {
    throw new Error(`Destination user verification failed: expected "${athleteId}".`);
  }
  const u = userRes.rows[0];
  if (
    u.role !== 'athlete' ||
    Boolean(u.has_athlete_access) !== true ||
    String(u.email).toLowerCase() !== bundle.athlete.email.toLowerCase()
  ) {
    throw new Error(`Destination user attributes mismatch for "${athleteId}".`);
  }

  const destinationCounts = {};

  for (const table of MIGRATION_TABLES) {
    assertAllowedTable(table);
    const expectedRows = bundle.tables[table];
    const expectedIds = new Set(expectedRows.map((r) => r.id));
    const expectedIdList = [...expectedIds];

    if (table === 'exercises') {
      const expectedById = new Map(expectedRows.map((r) => [r.id, r]));
      const res = await client.query(
        `SELECT e.id, e.template_id, wt.user_id
         FROM exercises e
         JOIN workout_templates wt ON wt.id = e.template_id
         WHERE e.id = ANY($1::text[]) OR wt.user_id = $2`,
        [expectedIdList, athleteId]
      );
      const actualIds = new Set();
      for (const row of res.rows) {
        if (row.user_id !== athleteId) {
          throw new Error(
            `Exercise ownership mismatch for "${row.id}": expected "${athleteId}", got "${row.user_id}".`
          );
        }
        const expectedRow = expectedById.get(row.id);
        if (!expectedRow) {
          throw new Error(`Unexpected extra record in "exercises": "${row.id}".`);
        }
        if (row.template_id !== expectedRow.template_id) {
          throw new Error(
            `Exercise template mismatch for "${row.id}": expected "${expectedRow.template_id}", got "${row.template_id}".`
          );
        }
        actualIds.add(row.id);
      }
      for (const expectedId of expectedIds) {
        if (!actualIds.has(expectedId)) {
          throw new Error(`Missing expected record in "exercises": "${expectedId}".`);
        }
      }
      destinationCounts[table] = actualIds.size;
    } else {
      const res = await client.query(
        `SELECT id, user_id
         FROM ${table}
         WHERE id = ANY($1::text[]) OR user_id = $2`,
        [expectedIdList, athleteId]
      );
      const actualIds = new Set();
      for (const row of res.rows) {
        if (row.user_id !== athleteId) {
          throw new Error(
            `Ownership mismatch in "${table}" for "${row.id}": expected "${athleteId}", got "${row.user_id}".`
          );
        }
        if (!expectedIds.has(row.id)) {
          throw new Error(`Unexpected extra record in "${table}": "${row.id}".`);
        }
        actualIds.add(row.id);
      }
      for (const expectedId of expectedIds) {
        if (!actualIds.has(expectedId)) {
          throw new Error(`Missing expected record in "${table}": "${expectedId}".`);
        }
      }
      destinationCounts[table] = actualIds.size;
    }
  }

  const crossChecks = [
    [
      'workout_templates',
      `SELECT wt.id FROM workout_templates wt JOIN workout_plans wp ON wp.id = wt.plan_id WHERE wt.user_id = $1 AND wp.user_id <> $1`,
    ],
    [
      'workout_weeks',
      `SELECT ww.id FROM workout_weeks ww JOIN workout_plans wp ON wp.id = ww.plan_id WHERE ww.user_id = $1 AND wp.user_id <> $1`,
    ],
    [
      'scheduled_workouts',
      `SELECT sw.id FROM scheduled_workouts sw JOIN workout_plans wp ON wp.id = sw.plan_id WHERE sw.user_id = $1 AND wp.user_id <> $1`,
    ],
    [
      'workout_sessions',
      `SELECT ws.id FROM workout_sessions ws JOIN scheduled_workouts sw ON sw.id = ws.scheduled_workout_id WHERE ws.user_id = $1 AND sw.user_id <> $1`,
    ],
    [
      'exercise_logs',
      `SELECT el.id FROM exercise_logs el JOIN workout_sessions ws ON ws.id = el.session_id WHERE el.user_id = $1 AND ws.user_id <> $1`,
    ],
    [
      'set_records',
      `SELECT sr.id FROM set_records sr JOIN exercise_logs el ON el.id = sr.exercise_log_id WHERE sr.user_id = $1 AND (el.user_id <> $1 OR el.session_id <> sr.session_id)`,
    ],
    [
      'session_notes',
      `SELECT sn.id FROM session_notes sn JOIN workout_sessions ws ON ws.id = sn.session_id WHERE sn.user_id = $1 AND ws.user_id <> $1`,
    ],
  ];

  for (const [label, sql] of crossChecks) {
    const res = await client.query(sql, [athleteId]);
    if (res.rows.length > 0) {
      throw new Error(`Cross-table ownership or relationship mismatch detected in ${label}.`);
    }
  }

  return destinationCounts;
}

function orderWorkoutWeeksTopologically(weeks) {
  const byId = new Map(weeks.map((w) => [w.id, w]));
  const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = visited
  const ordered = [];

  function visit(week) {
    const s = state.get(week.id) ?? 0;
    if (s === 2) return;
    if (s === 1) {
      throw new Error(`Cyclic source_week_id reference detected at workout_week "${week.id}".`);
    }
    state.set(week.id, 1);
    if (week.source_week_id && week.source_week_id !== week.id) {
      const parent = byId.get(week.source_week_id);
      if (parent) visit(parent);
    }
    state.set(week.id, 2);
    ordered.push(week);
  }

  for (const w of weeks) {
    visit(w);
  }
  return ordered;
}

function advisoryLockKeyForAthlete(athleteId) {
  const hash = crypto.createHash('sha256').update(`stryde_prod_import:${athleteId}`).digest();
  // Signed 32-bit integer pair for pg_advisory_xact_lock(int, int)
  return [hash.readInt32BE(0), hash.readInt32BE(4)];
}

export async function importAthleteBundle(
  pool,
  bundle,
  { dryRun = true, confirm = false, _beforeVerify } = {}
) {
  validateExportBundle(bundle);

  if (!dryRun && !confirm) {
    throw new Error(
      'Actual production import requires explicit confirmation (--confirm-production-import).'
    );
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialize concurrent import attempts targeting the same athlete
    const [lockHi, lockLo] = advisoryLockKeyForAthlete(bundle.athlete.id);
    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [lockHi, lockLo]);

    const conflicts = await detectConflicts(client, bundle);
    if (conflicts.length > 0) {
      const summary = conflicts
        .map((c) => `${c.table}: [${c.ids.slice(0, 5).join(', ')}${c.ids.length > 5 ? ', ...' : ''}]`)
        .join('; ');
      throw new Error(`Import aborted due to conflicting records in destination: ${summary}`);
    }

    // Generate a cryptographically random, unusable initial password hash
    const randomUnusableSecret = crypto.randomBytes(48).toString('base64url');
    const unusableHash = await bcrypt.hash(randomUnusableSecret, 12);

    await client.query(
      `INSERT INTO users (id, name, email, password_hash, role, status, has_athlete_access, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'athlete', $5, $6, $7, NOW())`,
      [
        bundle.athlete.id,
        bundle.athlete.name,
        bundle.athlete.email.toLowerCase(),
        unusableHash,
        bundle.athlete.status || 'active',
        Boolean(bundle.athlete.has_athlete_access ?? true),
        bundle.athlete.created_at,
      ]
    );

    for (const table of MIGRATION_TABLES) {
      assertAllowedTable(table);
      const cols = TABLE_COLUMNS[table];
      const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      const rows =
        table === 'workout_weeks'
          ? orderWorkoutWeeksTopologically(bundle.tables[table])
          : bundle.tables[table];

      for (const row of rows) {
        const values = cols.map((col) => formatParamValue(col, row[col]));
        await client.query(sql, values);
      }
    }

    if (typeof _beforeVerify === 'function') {
      await _beforeVerify(client);
    }

    const verifiedCounts = await verifyDestinationIntegrity(client, bundle);

    if (dryRun) {
      await client.query('ROLLBACK');
      return {
        dryRun: true,
        committed: false,
        athleteId: bundle.athlete.id,
        intendedCounts: {
          users: 1,
          ...verifiedCounts,
        },
        conflicts: [],
      };
    }

    await client.query('COMMIT');
    return {
      dryRun: false,
      committed: true,
      athleteId: bundle.athlete.id,
      insertedCounts: {
        users: 1,
        ...verifiedCounts,
      },
      conflicts: [],
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve original error
    }
    throw err;
  } finally {
    client.release();
  }
}

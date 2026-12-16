import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import {
  assertProductionImportTarget,
  importAthleteBundle,
  MIGRATION_TABLES,
  parseImportArgs,
} from './productionMigrationLib.mjs';

async function main() {
  const args = parseImportArgs(process.argv.slice(2));
  const prodUrl = process.env.DATABASE_URL;

  const target = assertProductionImportTarget(prodUrl, {
    expectedHost: args.expectedHost ?? process.env.EXPECTED_PROD_DB_HOST,
    expectedDb: args.expectedDb ?? process.env.EXPECTED_PROD_DB_NAME,
    env: process.env,
  });

  const inPath = path.resolve(args.inPath);
  if (!fs.existsSync(inPath)) {
    console.error(`Migration export file not found: ${inPath}`);
    process.exit(1);
  }

  const bundle = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  const pool = new Pool({ connectionString: prodUrl, ssl: target.ssl });

  try {
    const result = await importAthleteBundle(pool, bundle, {
      dryRun: args.dryRun,
      confirm: args.confirm,
    });

    if (result.dryRun) {
      console.log(
        `[DRY-RUN] Verified full transactional simulation for "${result.athleteId}" on ${target.hostname}/${target.dbName} (rolled back, 0 changes persisted).`
      );
      console.log('Intended inserts:');
      console.log(`  - users: ${result.intendedCounts?.users ?? 0}`);
      for (const table of MIGRATION_TABLES) {
        console.log(`  - ${table}: ${result.intendedCounts?.[table] ?? 0}`);
      }
      console.log('Re-run with --confirm-production-import to commit.');
    } else {
      console.log(
        `[COMMITTED] Successfully imported "${result.athleteId}" into ${target.hostname}/${target.dbName}.`
      );
      console.log(`  - users: ${result.insertedCounts?.users ?? 0}`);
      for (const table of MIGRATION_TABLES) {
        console.log(`  - ${table}: ${result.insertedCounts?.[table] ?? 0}`);
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Import failed (transaction rolled back):', err instanceof Error ? err.message : err);
  process.exit(1);
});

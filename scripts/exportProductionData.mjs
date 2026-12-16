import { Pool } from 'pg';
import { buildPgSslConfig } from './pgSsl.mjs';
import {
  exportAthleteBundle,
  MIGRATION_TABLES,
  parseExportArgs,
  writePrivateExportFile,
} from './productionMigrationLib.mjs';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

async function main() {
  const args = parseExportArgs(process.argv.slice(2));
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  if (!sourceUrl) {
    console.error(
      'SOURCE_DATABASE_URL is required (e.g. postgresql://USER:PASSWORD@127.0.0.1:5432/stryde_dev). DATABASE_URL is reserved strictly for production.'
    );
    process.exit(1);
  }

  let hostname = '';
  try {
    hostname = new URL(sourceUrl).hostname.toLowerCase();
  } catch {
    console.error('SOURCE_DATABASE_URL is not a valid PostgreSQL URL.');
    process.exit(1);
  }

  if (!LOCAL_HOSTS.has(hostname) && !args.allowRemoteSource) {
    console.error(
      `Refusing to export from non-local host "${hostname}" without --allow-remote-source.`
    );
    process.exit(1);
  }

  const ssl = buildPgSslConfig(sourceUrl, {
    ...process.env,
    DATABASE_SSL: process.env.SOURCE_DATABASE_SSL ?? (LOCAL_HOSTS.has(hostname) ? 'false' : 'true'),
  });

  const pool = new Pool({ connectionString: sourceUrl, ssl });
  try {
    const bundle = await exportAthleteBundle(pool, args.athleteId);
    const outPath = writePrivateExportFile(args.out, bundle);

    console.log(`Exported athlete "${bundle.athlete.id}" to ${outPath} (mode 0600)`);
    for (const table of MIGRATION_TABLES) {
      console.log(`  - ${table}: ${bundle.counts[table]}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Export failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});

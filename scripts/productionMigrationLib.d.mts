import type { Pool, PoolClient } from 'pg';
import type { PgSslConfig } from '../netlify/functions/_lib/db';

export const DEFAULT_EXPORT_DIR: string;
export const DEFAULT_EXPORT_FILE: string;
export const MIGRATION_TABLES: readonly string[];

export interface MigrationAthlete {
  id: string;
  name: string;
  email: string;
  role: 'athlete';
  status: string;
  has_athlete_access: boolean;
  created_at: string;
}

export interface MigrationBundle {
  formatVersion: 1;
  exportedAt: string;
  athlete: MigrationAthlete;
  counts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
}

export function assertProductionImportTarget(
  connectionString: string | undefined,
  options?: {
    expectedHost?: string;
    expectedDb?: string;
    env?: Record<string, string | undefined>;
  }
): { hostname: string; dbName: string; ssl: PgSslConfig };

export function parseExportArgs(argv: string[]): {
  athleteId: string;
  out: string;
  allowRemoteSource: boolean;
};

export function parseImportArgs(argv: string[]): {
  inPath: string;
  confirm: boolean;
  dryRun: boolean;
  sawDryRun: boolean;
  sawConfirm: boolean;
  expectedHost?: string;
  expectedDb?: string;
};

export function writePrivateExportFile(
  outPath: string,
  bundle: MigrationBundle,
  options?: { exportDir?: string; rootDir?: string }
): string;
export function verifyDestinationIntegrity(
  client: Pool | PoolClient,
  bundle: MigrationBundle
): Promise<Record<string, number>>;
export function exportAthleteBundle(pool: Pool, athleteId?: string): Promise<MigrationBundle>;
export function validateExportBundle(bundle: MigrationBundle): void;
export function importAthleteBundle(
  pool: Pool,
  bundle: MigrationBundle,
  options?: {
    dryRun?: boolean;
    confirm?: boolean;
    _beforeVerify?: (client: PoolClient) => Promise<void>;
  }
): Promise<{
  dryRun: boolean;
  committed: boolean;
  athleteId: string;
  intendedCounts?: Record<string, number>;
  insertedCounts?: Record<string, number>;
  conflicts: unknown[];
}>;

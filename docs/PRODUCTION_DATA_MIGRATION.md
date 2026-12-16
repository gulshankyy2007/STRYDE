# STRYDE — Production Data Migration Guide

This document describes how to safely export verified athlete programme and historical workout data from a local PostgreSQL database (`stryde_dev`) and import it into the migrated Neon production PostgreSQL database (`neondb`).

---

## 1. Safety & Architecture Guarantees

- **Strict Connection Separation & Destination Pinning:**
  - `scripts/exportProductionData.mjs` reads **only** `SOURCE_DATABASE_URL` (local source) inside a `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY` snapshot.
  - `scripts/importProductionData.mjs` reads **only** `DATABASE_URL` (Neon production) and requires `EXPECTED_PROD_DB_HOST` and `EXPECTED_PROD_DB_NAME` (or `--expected-host` / `--expected-db`). It rejects localhost, private IP ranges, unexpected hostnames, mismatched database names, and any non-TLS configuration (`rejectUnauthorized: true` is mandatory).
- **Private Atomic Export File:**
  - Export output is restricted to the dedicated directory `.local-pg/production-export/` (default file: `.local-pg/production-export/production-export.json`).
  - Creates `.local-pg/production-export/` with `0700` permissions without altering unrelated parent directory permissions, rejects symbolic links (for both the directory and destination file) and path-traversal attempts, writes through an exclusive (`wx`) `0600` temporary file, atomically renames into place, enforces `0600` on the final file, and cleans up temporary files on failure.
- **Explicit Allowlist & Dependency Order:**
  - Only athlete-owned records across the 11 workout/programme tables (`workout_plans`, `workout_templates`, `exercises`, `workout_weeks`, `programme_templates`, `exercise_library`, `scheduled_workouts`, `workout_sessions`, `exercise_logs`, `set_records`, `session_notes`) plus the single target athlete identity (`users`) are exported and imported in foreign-key dependency order (`scheduled_workouts` before `workout_sessions`).
- **Excluded Data:**
  - Administrator accounts, source password hashes, `user_sessions`, `user_invitations`, `auth_rate_limits`, `audit_logs`, `sync_operations_log`, `sync_device_status`, `sync_operation_failures`, and `system_backups` are never exported or imported.
- **Genuine Transactional Dry-Run & Concurrency Protection:**
  - Both `--dry-run` and `--confirm-production-import` acquire a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`), check for user ID / case-insensitive email / record ID conflicts, execute all inserts in dependency order, and run all post-import count and cross-table ownership checks.
  - `--dry-run` rolls back after full verification (`0` persistent changes); `--confirm-production-import` commits only after every check passes.

---

## 2. Prerequisites

1. Neon production database (`neondb`) has migrations `001` through `006` applied.
2. Local PostgreSQL (`127.0.0.1:5432`, `stryde_dev`) is running and contains the verified source records.
3. No conflicting athlete account (`user-ramanujan` or `ramanujan@stryde.fit`) or workout record IDs exist in Neon.

---

## 3. Secure Credential Handling

Do **not** pass database connection strings inline on the command line (inline `DATABASE_URL="..."` exposes credentials in shell history and process listings). Instead, prompt securely into environment variables without echoing:

```bash
read -rsp "Source PostgreSQL URL (stryde_dev): " SOURCE_DATABASE_URL && echo
export SOURCE_DATABASE_URL
```

And for the Neon destination:

```bash
read -rsp "Neon Production DATABASE_URL: " DATABASE_URL && echo
export DATABASE_URL
export EXPECTED_PROD_DB_HOST="<your-neon-endpoint-host>"
export EXPECTED_PROD_DB_NAME="neondb"
```

---

## 4. Step-by-Step Execution

### Step 1: Export from Local Source (`stryde_dev`)

```bash
node scripts/exportProductionData.mjs
```

Verify the printed per-table counts match:
- `workout_plans`: `1`
- `workout_templates`: `3`
- `exercises`: `21`
- `workout_weeks`: `3`
- `programme_templates`: `1`
- `exercise_library`: `21`
- `scheduled_workouts`: `21`
- `workout_sessions`: `12`
- `exercise_logs`: `84`
- `set_records`: `280`
- `session_notes`: `12`

### Step 2: Genuine Dry-Run Against Neon Production

Run the importer in `--dry-run` mode. This executes the full transactional insert and integrity verification on Neon and then rolls back (`0` persistent changes):

```bash
node scripts/importProductionData.mjs --dry-run
```

Review the `[DRY-RUN]` output and confirm `intendedCounts` and zero conflicts before proceeding.

### Step 3: Confirmed Production Import

Only after reviewing and approving the dry-run output, execute the confirmed transactional import:

```bash
node scripts/importProductionData.mjs --confirm-production-import
```

### Step 4: Post-Import Credential Onboarding & Cleanup

1. Unset sensitive environment variables from your shell and remove the temporary export file:
   ```bash
   unset SOURCE_DATABASE_URL DATABASE_URL EXPECTED_PROD_DB_HOST EXPECTED_PROD_DB_NAME
   rm -f .local-pg/production-export/production-export.json
   ```
2. If the production administrator account has not yet been provisioned, run `scripts/bootstrapAdmin.mjs` with `DATABASE_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` set securely without shell-history exposure.
3. Sign in to `/admin` as the administrator, open **Athlete Accounts**, and click **Reset Password** for the imported athlete to generate a single-use 24-hour `/invite?token=...` onboarding link.

---

## 5. Verification & Recovery

### Verification Queries (Read-Only)

Run against Neon to verify final counts and ownership:

```sql
SELECT id, role, status, has_athlete_access FROM users WHERE id = 'user-ramanujan';

SELECT
  (SELECT COUNT(*) FROM workout_plans WHERE user_id = 'user-ramanujan') AS workout_plans,
  (SELECT COUNT(*) FROM workout_templates WHERE user_id = 'user-ramanujan') AS workout_templates,
  (SELECT COUNT(*) FROM exercises e JOIN workout_templates wt ON wt.id = e.template_id WHERE wt.user_id = 'user-ramanujan') AS exercises,
  (SELECT COUNT(*) FROM workout_weeks WHERE user_id = 'user-ramanujan') AS workout_weeks,
  (SELECT COUNT(*) FROM programme_templates WHERE user_id = 'user-ramanujan') AS programme_templates,
  (SELECT COUNT(*) FROM exercise_library WHERE user_id = 'user-ramanujan') AS exercise_library,
  (SELECT COUNT(*) FROM scheduled_workouts WHERE user_id = 'user-ramanujan') AS scheduled_workouts,
  (SELECT COUNT(*) FROM workout_sessions WHERE user_id = 'user-ramanujan') AS workout_sessions,
  (SELECT COUNT(*) FROM exercise_logs WHERE user_id = 'user-ramanujan') AS exercise_logs,
  (SELECT COUNT(*) FROM set_records WHERE user_id = 'user-ramanujan') AS set_records,
  (SELECT COUNT(*) FROM session_notes WHERE user_id = 'user-ramanujan') AS session_notes;
```

### Recovery

- If any error occurs during Step 3, PostgreSQL automatically rolls back the entire transaction; no partial rows are left in Neon.

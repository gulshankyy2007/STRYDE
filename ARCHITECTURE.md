# STRYDE Architecture

## 1. Cloud-Only Data Flow

STRYDE uses **PostgreSQL** as the single authoritative database. The browser holds only an in-memory reactive snapshot (`src/services/cloudStore.tsx`) hydrated after server-side authentication:

1. **Authentication:** `POST /.netlify/functions/auth-login` verifies credentials against `users.password_hash`, creates a tracked `user_sessions` row, and sets an `HttpOnly` `stryde_session` cookie.
2. **Hydration:** `GET /.netlify/functions/sessions` verifies the active session and `has_athlete_access`, returning all user-owned plans, templates, weeks, scheduled workouts, sessions, exercise logs, set records, notes, and library exercises.
3. **Direct Transactional Mutations:** `POST /.netlify/functions/mutate` processes mutations inside PostgreSQL transactions with:
   - `opId` idempotency via `sync_operations_log`
   - Optimistic concurrency control (`expectedVersion` -> `409 Conflict` with `latestRecord`)
   - Row-level ownership checks (`WHERE user_id = $userId`)
   - Failure telemetry in `sync_operation_failures` and `audit_logs`

## 2. PWA & Cache Policy

- `vite-plugin-pwa` caches only static build assets (`js`, `css`, `html`, `svg`, `png`, `ico`, `woff2`) and Google Fonts.
- `navigateFallbackDenylist: [/^\/\.netlify\//]` ensures API endpoints are never served from the Service Worker cache.
- Logout (`POST /.netlify/functions/auth-logout`) revokes the server session, clears `stryde_session`, wipes non-precache browser caches, and resets `cloudStore`.

## 3. Role Separation

- **Athletes:** Access training routes (`/`, `/programme`, `/session`, `/library`, `/history`, `/profile`). Blocked (`403`) from `/admin/*` APIs and redirected from `/admin`.
- **Administrators:** Land on `/admin` (`AdminShell`) with Overview, Athlete Accounts, Activity & Audit Logs, Operations Monitor, System Health, Maintenance & Settings, and My Account. Dual-role switching (`POST /.netlify/functions/auth-switch-context`) is permitted only when `users.has_athlete_access = TRUE`.

## 4. Database Migrations

Located in `db/migrations/`:
- `001_initial_schema.sql` — Core user, plan, template, session, exercise log, set record, and note tables
- `002_evolution_schema.sql` — Workout weeks, programme templates, exercise library, dynamic sets
- `003_sync_idempotency.sql` — `sync_operations_log` idempotency table
- `004_admin_provisioning.sql` — Account status and `user_invitations`
- `005_role_audit_sessions_maintenance.sql` — Dual-role flags, `user_sessions`, `audit_logs`, `sync_device_status`, `sync_operation_failures`, `system_backups`

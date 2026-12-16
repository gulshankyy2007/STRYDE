# STRYDE Architecture

## 1. Cloud-First, Online-Only Data Flow

STRYDE is a **cloud-first, online-only** application using **PostgreSQL** as the single authoritative source of truth. The browser holds only an in-memory reactive snapshot (`src/services/cloudStore.tsx`) hydrated after server-side authentication:

1. **Authentication & Rate Limiting:** `POST /.netlify/functions/auth-login` verifies credentials against `users.password_hash`, enforces PostgreSQL-backed rate limiting (`auth_rate_limits`) across serverless instances without leaking account existence, creates a tracked `user_sessions` row, and sets an `HttpOnly` `stryde_session` cookie. `POST /.netlify/functions/auth-accept-invite` and `POST /.netlify/functions/account-password` also enforce shared PostgreSQL-backed rate limiting.
2. **Hydration:** `GET /.netlify/functions/sessions` verifies the active session and `has_athlete_access`, returning all user-owned plans, templates, weeks, scheduled workouts, sessions, exercise logs, set records, notes, and library exercises.
3. **Direct Transactional Mutations:** `POST /.netlify/functions/mutate` processes mutations inside PostgreSQL transactions (`netlify/functions/_lib/db.ts`) with:
   - `opId` idempotency via `sync_operations_log`
   - Optimistic concurrency control (`expectedVersion` -> `409 Conflict` with `latestRecord`)
   - Row-level ownership checks (`WHERE user_id = $userId`)
   - Failure telemetry in `sync_operation_failures` and `audit_logs`
4. **PostgreSQL TLS Enforcement:** `netlify/functions/_lib/db.ts` enforces TLS certificate verification (`rejectUnauthorized: true`) by default and supports provider root CAs via `DATABASE_SSL_CA`. Plaintext connections (`DATABASE_SSL=false` or `sslmode=disable`) are rejected in production (`CONTEXT=production` / `NODE_ENV=production`) and for all non-local hosts.

## 2. PWA & Cache Policy

- `vite-plugin-pwa` caches only static build assets (`js`, `css`, `html`, `svg`, `png`, `ico`, `woff2`) and Google Fonts.
- `navigateFallbackDenylist: [/^\/\.netlify\//]` ensures API endpoints and private athlete data are never served from or cached by the Service Worker.
- Logout (`POST /.netlify/functions/auth-logout`) revokes the server session, clears `stryde_session`, wipes non-precache browser caches, and resets `cloudStore`.

## 3. Role Separation

- **Athletes:** Access training routes (`/`, `/programme`, `/session`, `/library`, `/history`, `/profile`). Blocked (`403`) from `/admin/*` APIs and redirected from `/admin`.
- **Administrators:** Land on `/admin` (`AdminShell`) with exactly four navigation sections: **Overview**, **Athlete Accounts**, **System Health**, and **My Account**. Dual-role switching (`POST /.netlify/functions/auth-switch-context`) is permitted only when `users.has_athlete_access = TRUE`.

## 4. Database Migrations

Located in `db/migrations/`:
- `001_initial_schema.sql` — Core user, plan, template, session, exercise log, set record, and note tables
- `002_evolution_schema.sql` — Workout weeks, programme templates, exercise library, dynamic sets
- `003_sync_idempotency.sql` — `sync_operations_log` idempotency table
- `004_admin_provisioning.sql` — Account status and `user_invitations`
- `005_role_audit_sessions_maintenance.sql` — Dual-role flags, `user_sessions`, `audit_logs`, `sync_device_status`, `sync_operation_failures`, `system_backups`
- `006_auth_rate_limits.sql` — `auth_rate_limits` table for shared serverless rate limiting

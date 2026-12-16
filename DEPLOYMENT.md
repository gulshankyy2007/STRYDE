# STRYDE Deployment Guide (Netlify + PostgreSQL)

## 1. Environment Variables

Configure these in **Netlify Site Settings -> Environment Variables** (and `.env` locally; never commit `.env` or `.env.test`):

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (e.g. `postgresql://USER:PASSWORD@HOST:5432/stryde?sslmode=require`) |
| `DATABASE_SSL` | Production: `true` | Defaults to TLS with `rejectUnauthorized: true`. May be set to `false` **only** for local development (`127.0.0.1` / `localhost`); rejected in production or on remote hosts. |
| `DATABASE_SSL_CA` | Provider-dependent | Optional PEM CA certificate for PostgreSQL providers using a custom root CA (escape newlines as `\n` in single-line env vars). |
| `JWT_SECRET` | Yes | Cryptographically strong secret (minimum 16 characters, recommended 64+ random characters). |
| `ADMIN_EMAIL` | Bootstrap only | Initial administrator email used by `scripts/bootstrapAdmin.mjs` (defaults to `admin@stryde.fit`). |
| `ADMIN_PASSWORD` | Bootstrap only | Initial administrator password used by `scripts/bootstrapAdmin.mjs` (minimum 8 characters). |
| `ADMIN_NAME` | Optional | Administrator display name used by `scripts/bootstrapAdmin.mjs` (defaults to `STRYDE Admin`). |
| `TEST_DATABASE_URL` | Integration tests | Explicit isolated test database URL required by PostgreSQL integration tests (database name must contain `test`, e.g. `stryde_test`). |
| `ALLOW_REMOTE_TEST_DB` | Optional (`false`) | Set to `true` only if running integration tests against a dedicated remote `*_test` database. |
| `FUNCTIONS_PORT` | Local dev only | Port for `scripts/localFunctionsServer.mjs` (defaults to `9999`). |

## 2. PostgreSQL TLS Configuration

`netlify/functions/_lib/db.ts` and `scripts/pgSsl.mjs` enforce `rejectUnauthorized: true` for all production and remote PostgreSQL connections:

- **Neon / Supabase / Railway (standard public CA):** Set `DATABASE_URL` with `?sslmode=require` and `DATABASE_SSL=true` (or omit `DATABASE_SSL`).
- **Managed PostgreSQL with custom root CA (e.g. DigitalOcean / RDS custom bundle):** Set `DATABASE_SSL_CA` to the provider's PEM certificate (with `\n` escapes if single-line).
- **Local PostgreSQL (`127.0.0.1` / `localhost`):** Set `DATABASE_SSL=false` in `.env` when running a local non-TLS Postgres instance. Production builds (`CONTEXT=production` or `NODE_ENV=production`) refuse to downgrade to plaintext.

## 3. Database Setup & Migrations

Apply all SQL migrations in order (`db/migrations/001_*.sql` through `006_*.sql`) against your PostgreSQL database.

If initializing a local or controlled environment with a private seed module (`scripts/serverWorkbookSeed.ts`, excluded from Git), run the seed script in that controlled environment and then provision the initial administrator:

```bash
node scripts/seedLocalDb.mjs
ADMIN_EMAIL="admin@stryde.fit" ADMIN_PASSWORD="<strong-password>" node scripts/bootstrapAdmin.mjs
```

## 4. Netlify Configuration & Admin Console

`netlify.toml` builds the Vite frontend (`npm run build` -> `dist/`), bundles TypeScript Netlify Functions (`netlify/functions/*.ts`), and configures SPA fallback routing.

After deployment, sign in at `/auth` with the bootstrapped administrator credentials to access `/admin` (**Overview**, **Athlete Accounts**, **System Health**, **My Account**).

## 5. Backup & Recovery

- Full database backups and point-in-time restores should be executed server-side using `pg_dump` and `psql` (or your managed PostgreSQL provider's automated snapshot/PITR tools) against `DATABASE_URL`.

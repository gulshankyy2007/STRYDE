# STRYDE Deployment Guide (Netlify + PostgreSQL)

## 1. Environment Variables

Configure these in Netlify Site Settings -> Environment Variables (and `.env` locally; never commit `.env`):

- `DATABASE_URL` — PostgreSQL connection string
- `DATABASE_SSL` — `true` (default in production) or `false` for local PostgreSQL
- `JWT_SECRET` — Cryptographically strong secret (min 16 characters)
- `ADMIN_EMAIL` — Initial administrator email (for `scripts/bootstrapAdmin.mjs`)
- `ADMIN_PASSWORD` — Initial administrator password (for `scripts/bootstrapAdmin.mjs`)
- `ADMIN_NAME` — Optional display name (defaults to `STRYDE Admin`)

## 2. Database Setup & Migrations

Apply all SQL migrations in order (`db/migrations/001_*.sql` through `005_*.sql`) against your PostgreSQL database.

If initializing with a private workbook seed (`scripts/serverWorkbookSeed.ts`, excluded from Git), run the local seed script in your controlled environment, then provision the initial administrator:

```bash
node scripts/seedLocalDb.mjs
ADMIN_EMAIL="admin@stryde.fit" ADMIN_PASSWORD="<strong-password>" node scripts/bootstrapAdmin.mjs
```

## 3. Netlify Configuration

`netlify.toml` builds the Vite frontend (`npm run build` -> `dist/`), bundles TypeScript Netlify Functions (`netlify/functions/*.ts`), and configures SPA fallback routing.

## 4. Backup & Recovery

- Verified JSON snapshots can be triggered from **Admin Console -> Maintenance & Settings -> Create Verified Snapshot** (recorded in `system_backups` with SHA-256 checksum).
- Full database backups and restores should be executed server-side using `pg_dump` and `psql` against `DATABASE_URL`.

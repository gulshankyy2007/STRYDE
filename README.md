# STRYDE — Workout & Weight Tracker

**TRAIN. TRACK. TRANSCEND.**  
*Your training. Your progress. Your journey.*

STRYDE is a cloud-first, responsive, installable Progressive Web Application (PWA) built from the `6-Day Gym Workout & Weight Tracker.xlsx` programme, backed authoritatively by **PostgreSQL** via authenticated **Netlify Functions**.

## Architecture Overview

- **Authoritative Persistence:** PostgreSQL (`stryde_dev` locally, managed PostgreSQL in production) is the single source of truth for all athlete workouts, programme schedules, exercise library definitions, analytics, audit logs, and accounts.
- **Connectivity Requirement:** STRYDE is an **online-only** application. An active internet connection is required to sign in, load records, log workouts, edit programmes, and perform administrative operations. When connectivity is lost, STRYDE displays a connection-lost banner and blocks unconfirmed mutations.
- **PWA Installability:** Uses `vite-plugin-pwa` + Workbox for app installability, manifest, icons, and static asset caching. Private API endpoints (`/.netlify/functions/*`) are never cached for offline use.
- **Role-Based Experiences:**
  - **Athlete App (`/`, `/programme`, `/session`, `/library`, `/history`, `/profile`):** Dashboard, Weekly Programme Builder, Workout Logger, Exercise Library, Analytics & History, and Profile/Password Management.
  - **Admin Console (`/admin/*`):** Dedicated administrator shell for Overview, Athlete Accounts, Activity & Audit Logs, Operations & Failure Monitor, System Health, Maintenance & Backups, and My Account.
- **Security:** `HttpOnly; SameSite=Lax` (and `Secure` in production) JWT session cookies backed by `user_sessions` revocation tracking, server-side ownership checks, optimistic concurrency control (`409 Conflict`), idempotent `opId` mutation logging, and append-only `audit_logs`.

## Local Development

```bash
npm install
node scripts/localFunctionsServer.mjs   # Starts Netlify Functions on http://127.0.0.1:9999
npm run dev                              # Starts Vite frontend on http://127.0.0.1:5173
```

## Verification

```bash
npm test       # Vitest suite
npm run build  # TypeScript check + Vite production build + PWA SW
```

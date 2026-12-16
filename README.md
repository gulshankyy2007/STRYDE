<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/branding/stryde-banner.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/branding/stryde-banner.svg" />
  <img alt="STRYDE — TRAIN. TRACK. TRANSCEND." src="./docs/assets/branding/stryde-banner.svg" width="100%" />
</picture>

<br />

<h3>Cloud-First Athletic Workout Tracking, Programme Planning &amp; Performance Analytics</h3>

<p>
  <strong>STRYDE</strong> is an installable, responsive Progressive Web Application built for structured strength training, fast session logging, and measurable long-term progression — backed authoritatively by PostgreSQL.
</p>

<p>
  <img src="https://img.shields.io/badge/React-19-15171B?style=flat-square&logo=react&logoColor=C4F82A" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-15171B?style=flat-square&logo=typescript&logoColor=C4F82A" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8.4-15171B?style=flat-square&logo=vite&logoColor=C4F82A" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-15171B?style=flat-square&logo=tailwindcss&logoColor=C4F82A" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/PostgreSQL-Authoritative-15171B?style=flat-square&logo=postgresql&logoColor=C4F82A" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Netlify_Functions-Serverless-15171B?style=flat-square&logo=netlify&logoColor=C4F82A" alt="Netlify Functions" />
  <img src="https://img.shields.io/badge/PWA-Installable-15171B?style=flat-square&logo=pwa&logoColor=C4F82A" alt="Installable PWA" />
  <img src="https://img.shields.io/badge/Vitest-45_Passing-15171B?style=flat-square&logo=vitest&logoColor=22C55E" alt="Vitest Passing" />
</p>

<p>
  <a href="#product-overview">Overview</a> •
  <a href="#core-features">Features</a> •
  <a href="#application-screenshots">Screenshots</a> •
  <a href="#administrator-console">Admin Console</a> •
  <a href="#architecture--security-principles">Architecture</a> •
  <a href="#getting-started">Getting Started</a>
</p>

</div>

---

## Product Overview

STRYDE is built around one principle: **consistency through measurable effort.** Rather than turning training into a cluttered social feed, STRYDE focuses on fast workout execution, clean historical comparison, and strict data integrity.

- **Organize training:** Structure multi-week splits, manage reusable programme templates, and schedule recovery or pre-match sessions.
- **Follow workout programmes:** Inspect 7-day weekly schedules, distinguish completed, in-progress, pending, skipped, and recovery days, and start sessions in one click.
- **Record performance:** Log warm-up weights, working weights, individual set repetitions, unilateral reps, timed holds, notes, and next-session targets on desktop or mobile.
- **Preserve training history:** Completed sessions snapshot their prescribed targets so updating future templates never alters past records.
- **Understand progression:** Track working-weight progression, weighted volume, muscle-group balance, personal records, and weekly consistency.

---

## Core Features

### Athlete Experience

| Module | Capabilities |
|---|---|
| **Dashboard** | Active training week, weekly completion progress, next scheduled workout, upcoming days, recent sessions, and one-click session launch. |
| **Workout Programme** | Multi-week navigation, active/archived week tabs, blank week &amp; template creation, week duplication with preview, session CRUD, and destructive-action confirmations. |
| **Workout Logger** | Dual responsive layout (dense desktop table + mobile exercise cards), dynamic set add/remove/skip, **Last Time** comparison, rest timer, double-progression hints, and reversible session completion. |
| **Exercise Library** | Searchable movement catalog filtered by muscle group and measurement type (`Weight & Reps`, `Reps Only`, `Unilateral`, `Timed Hold`), plus custom exercise creation and safe archiving. |
| **Training Analytics** | Dedicated subviews for **Overview**, **Exercise Progression**, **Muscle Groups**, **Calendar**, and **Session Archive**, with date/category filters and CSV export. |
| **Profile & Account** | Identity and cloud save status, training preferences, server-verified password change, active session inspection, **Revoke Other Sessions**, and sign out. |

### Save & Connectivity Guarantees
STRYDE is a **cloud-first, online-only** application:
- Displays real-time save state: **Connected**, **Unsaved**, **Saving…**, **Saved** (only after PostgreSQL confirmation), **Save Failed · Retry**, or **Offline**.
- Blocks unconfirmed mutations when connectivity is lost and warns before closing or refreshing with unsaved edits.

---

## Application Screenshots

> *All screenshots below are captured from the running STRYDE application using synthetic demonstration data.*

### Athlete Dashboard & Programme Builder

<table>
  <tr>
    <td width="50%">
      <strong>Athlete Dashboard</strong><br />
      <sub>Weekly completion, next scheduled workout, volume summary, and recent sessions.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/athlete-dashboard.png" alt="STRYDE Athlete Dashboard" width="100%" />
    </td>
    <td width="50%">
      <strong>Programme Builder</strong><br />
      <sub>Active/archived weeks, 7-day schedule cards, templates, and safe week duplication.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/athlete-programme.png" alt="STRYDE Programme Builder" width="100%" />
    </td>
  </tr>
</table>

### Workout Logger (Desktop & Mobile)

<table>
  <tr>
    <td width="68%">
      <strong>Desktop Workout Logger</strong><br />
      <sub>Tabular logging with warm-up/working weights, dynamic sets, Last Time context, and rest timer.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/athlete-workout-logger.png" alt="STRYDE Desktop Workout Logger" width="100%" />
    </td>
    <td width="32%">
      <strong>Mobile Workout Logger (390px)</strong><br />
      <sub>Touch-friendly exercise cards, steppers, and single-row bottom navigation.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/mobile-workout-logger.png" alt="STRYDE Mobile Workout Logger" width="100%" />
    </td>
  </tr>
</table>

### Exercise Library & Training Analytics

<table>
  <tr>
    <td width="50%">
      <strong>Exercise Library</strong><br />
      <sub>Filterable movement catalog with measurement types and custom exercise management.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/athlete-library.png" alt="STRYDE Exercise Library" width="100%" />
    </td>
    <td width="50%">
      <strong>Analytics &amp; History</strong><br />
      <sub>Weighted volume, muscle-group distribution, exercise progression, and session archive.</sub>
      <br /><br />
      <img src="./docs/assets/screenshots/athlete-analytics.png" alt="STRYDE Training Analytics" width="100%" />
    </td>
  </tr>
</table>

---

## Administrator Console

Administrators sign in to a dedicated, role-separated console containing **four primary sections**:

1. **Overview:** Summary metrics for total athlete accounts, active athletes, pending invitations, overall system health, API/database availability, and recent administrative/account audit activity.
2. **Athlete Accounts:** Provision athletes via single-use invitation links, search and filter by status, edit profile details, activate/deactivate accounts (without deleting workout history), generate password-reset links, revoke active sessions, and inspect creation/last-login timestamps.
3. **System Health:** Live diagnostics for PostgreSQL connectivity and latency, API availability, authentication service status, applied database migrations, database size, application/PWA versions, and last verified health check timestamp.
4. **My Account:** Administrator identity details, server-verified password change, active session inspection, **Revoke Other Sessions**, and sign out.

*(Accounts explicitly granted dual-role permissions on the server can switch between the Admin Console and Athlete View.)*

<table>
  <tr>
    <td width="50%">
      <strong>Admin Overview</strong><br />
      <img src="./docs/assets/screenshots/admin-overview.png" alt="STRYDE Admin Overview" width="100%" />
    </td>
    <td width="50%">
      <strong>Athlete Accounts</strong><br />
      <img src="./docs/assets/screenshots/admin-accounts.png" alt="STRYDE Admin Athlete Accounts" width="100%" />
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/assets/screenshots/admin-health.png" alt="STRYDE System Health Diagnostics" width="70%" />
</p>

---

## Typical Athlete Workflow

1. **Sign In:** Authenticate on `/auth` using an administrator-provisioned account (`HttpOnly` session cookie).
2. **Review Dashboard:** Check the active training week, weekly completion, and today's scheduled session.
3. **Inspect Programme:** Open **Plan** to review the weekly schedule, adjust upcoming sessions, or copy a week forward.
4. **Log a Workout:** Start today's session, inspect **Last Time** performance, enter warm-up/working weights and set reps, and run the rest timer.
5. **Complete Session:** Mark the session complete once finished (with confirmation-protected reopening if edits are needed later).
6. **Review Analytics:** Open **Stats** to track exercise progression, muscle-group balance, personal records, and historical sessions.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, React Router 7 |
| **UI & Styling** | Tailwind CSS 4, Lucide React, Recharts 3, Space Grotesk &amp; Inter |
| **Backend & API** | Netlify Functions (TypeScript), Zod 4 validation |
| **Database** | PostgreSQL (`pg`), SQL migrations (`db/migrations/`) |
| **Auth & Security** | `HttpOnly` JWT cookies (`jose`), `bcryptjs`, DB-backed `user_sessions`, append-only `audit_logs` |
| **PWA & Hosting** | `vite-plugin-pwa`, Workbox (`generateSW`), Netlify (`netlify.toml`) |
| **Testing & Lint** | Vitest 5, React Testing Library, jsdom, `oxlint` |

---

## Architecture & Security Principles

- **Cloud-first, online-only:** An active internet connection is required for authentication, data hydration, workout logging, programme edits, and administration.
- **PostgreSQL as single source of truth:** The browser holds only an in-memory reactive snapshot (`cloudStore`) hydrated after authentication; no workout records are persisted locally in IndexedDB or `LocalStorage`.
- **Server-side auth & RBAC:** Every protected endpoint validates the `HttpOnly` session cookie against `users` and `user_sessions` in PostgreSQL, enforcing athlete ownership and administrator role checks on the server.
- **Transactional mutations & concurrency control:** Multi-record writes execute inside PostgreSQL transactions with `opId` idempotency and optimistic concurrency checks (`expectedVersion` -> `409 Conflict` with the latest server record).
- **PWA static caching only:** The Service Worker caches static build assets and fonts for installability while excluding `/.netlify/*` API routes so private athlete data is never cached for offline use.

---

## Brand Identity

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/branding/stryde-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/branding/stryde-logo-light.svg" />
    <img alt="STRYDE Logo" src="./docs/assets/branding/stryde-logo-dark.svg" height="56" />
  </picture>
</p>

- **Palette:** Charcoal (`#0D0E10`), Dark Graphite (`#15171B`), Soft White (`#F4F5F7`), Muted Grey (`#9CA3AF`), Electric Lime (`#C4F82A`).
- **Assets:** [`docs/assets/branding/`](./docs/assets/branding/) includes dark, light, symbol-only, and banner SVG variants.

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm
- PostgreSQL 15+ (local or managed)

### 1. Clone & Install
```bash
git clone https://github.com/gulshankyy2007/STRYDE.git
cd STRYDE
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` and populate your PostgreSQL and JWT settings (never commit `.env`):
```bash
cp .env.example .env
```

Required variables:
- `DATABASE_URL` — PostgreSQL connection string
- `DATABASE_SSL` — `false` for local non-SSL PostgreSQL, `true` in production
- `JWT_SECRET` — Random secret string (minimum 16 characters)

### 3. Apply Migrations & Bootstrap Admin
Run the SQL migrations in `db/migrations/` (`001_initial_schema.sql` through `005_role_audit_sessions_maintenance.sql`) against PostgreSQL, then provision the initial administrator:

```bash
ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="your-strong-password" node scripts/bootstrapAdmin.mjs
```

### 4. Start Local Development
Run the local Netlify Functions server and the Vite dev server in separate terminals:

```bash
node scripts/localFunctionsServer.mjs
```

```bash
npm run dev
```

Open `http://127.0.0.1:5173` in your browser.

### 5. Testing, Linting & Production Build
```bash
npm test       # Vitest suite (requires DATABASE_URL in .env for API integration tests)
npm run lint   # oxlint static checks
npm run build  # TypeScript check (tsc -b) + Vite production build + PWA service worker
```

---

## Project Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Cloud-only data flow, PWA cache policy, role separation, and database migrations.
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Netlify configuration, environment variables, database setup, and backup/recovery procedures.
- [ADMIN_SETUP.md](./ADMIN_SETUP.md) — Administrator bootstrapping, `/admin` access, athlete invitation/reset workflow, and credential rotation.

---

## Implementation Status

### Implemented
- Cloud-only React + TypeScript PWA with responsive desktop and mobile interfaces.
- `HttpOnly` cookie authentication, DB-tracked sessions, server-side role guards, and password change/reset workflows.
- Complete athlete experience: Dashboard, Programme Builder, Workout Logger (desktop table + mobile cards, dynamic sets, Last Time comparison, rest timer), Exercise Library, Analytics, and Profile.
- Four-section Admin Console (`Overview`, `Athlete Accounts`, `System Health`, `My Account`) with append-only audit event recording.
- Transactional PostgreSQL mutations with `opId` idempotency and optimistic concurrency control.

### Known Limitations
- **Connectivity required:** STRYDE is online-only; edits cannot be saved when offline, and unconfirmed edits trigger a browser navigation warning until confirmed by PostgreSQL.
- **Rate limiting scope:** Password-change rate limiting uses an in-memory per-instance sliding window, which resets across serverless cold starts.
- **Admin UI scope:** Detailed audit log filtering/CSV export and snapshot creation exist as backend endpoints but are intentionally omitted from the streamlined four-section Admin Console UI.

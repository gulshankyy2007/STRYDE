# STRYDE

**TRAIN. TRACK. TRANSCEND.**  
*Your training. Your progress. Your journey.*

STRYDE is a cloud-first, installable Progressive Web Application (PWA) for structured strength training, workout logging, programme planning, and performance analytics. It is designed for individual athletes who want fast, reliable session tracking across desktop and mobile, paired with a dedicated, role-separated console for platform administration.

---

## Product Overview

STRYDE separates everyday workout execution from programme planning and administrative operations:

- **Organize training:** Structure multi-week training splits, manage reusable programme templates, and schedule recovery or pre-match sessions.
- **Follow workout programmes:** View weekly schedules at a glance, distinguish completed, in-progress, pending, skipped, and recovery days, and start scheduled workouts in one click.
- **Record exercise performance:** Log warm-up weights, working weights, individual set repetitions, unilateral reps, timed holds, notes, and next-session targets on a dense desktop table or touch-friendly mobile exercise cards.
- **Track training history:** Inspect completed and in-progress sessions with preserved prescribed targets so future template edits never alter past records.
- **Understand progress over time:** Review working-weight progression, training volume, muscle-group balance, personal records, and weekly consistency.

---

## Core Features

### Athlete Dashboard
- Displays the active training week, weekly completion percentage, today's target workout, upcoming schedule, and recent sessions.
- Provides one-click quick launch into active or next pending workouts.

### Workout Programme
- Browse and switch between active and archived training weeks.
- Create blank weeks, instantiate weeks from saved programme templates, or duplicate existing weeks with a preview (structure only, targets, previous weights as suggestions, or selected sessions).
- Add, edit, duplicate, skip, restore, or safely delete scheduled sessions with confirmation dialogs on destructive actions.
- View progression and recovery guidance alongside the weekly schedule.

### Workout Logger
- **Responsive dual layout:** Dense data table on desktop and compact, touch-friendly exercise cards on mobile.
- **Dynamic set management:** Add or remove working sets per session, mark sets completed or skipped, log numeric reps, unilateral reps, or timed holds, and flag unusual entries for review.
- **Last Time context:** Inspect previous recorded performance for any movement directly inside the logger without leaving the session.
- **Rest timer & progression hints:** Built-in rest timer and double-progression hints when all working sets reach the top of the prescribed rep range.
- **Explicit save feedback:** Shows **Saving…**, **Saved** (only after PostgreSQL confirmation), **Save Failed · Retry**, **Unsaved**, or **Offline** connection-lost warnings.
- **Reversible session lifecycle:** Complete sessions or reopen completed sessions (`In Progress` or `Pending`) with confirmation and undo support, preserving all logged sets and notes.

### Exercise Library
- Search and filter reusable movements by muscle group and measurement type (`Weight & Reps`, `Repetitions Only`, `Unilateral Reps`, `Timed Hold`).
- Create, edit, and archive custom exercises without affecting historical workout logs.

### Training Analytics
- Dedicated subviews for **Overview**, **Exercise Progression**, **Muscle Groups**, **Calendar**, and **Session Archive**.
- Includes chronological progression charts, muscle-group volume distribution with percentages, personal records, date/category filters, and CSV export.

### Profile & Account
- Displays athlete identity, authentication status, cloud persistence status, and training preferences (double-progression hints, rest timer defaults).
- Provides secure password change (verifying the current password server-side), active session visibility, **Revoke Other Sessions**, and sign out.

---

## Administrator Console

Administrators sign in to a dedicated console separate from the athlete training interface, containing four primary sections:

1. **Overview:** Summary cards for total athlete accounts, active athletes, pending invitations, overall system health, API/database availability, and recent administrative/account activity.
2. **Athlete Accounts:** Provision new athletes via single-use invitation links, search and filter by status, edit profile details, activate/deactivate accounts (preserving historical workout records), generate password-reset links, revoke active sessions, and inspect creation/last-login timestamps and active session counts.
3. **System Health:** Live diagnostics for PostgreSQL connectivity and latency, API availability, authentication service status, database migration status, application/PWA versions, and last verified health check timestamp.
4. **My Account:** Administrator profile details, server-verified password change, active session list, **Revoke Other Sessions**, and sign out.

*(Accounts granted dual-role access on the server can explicitly switch between the Admin Console and Athlete View.)*

---

## Typical Athlete Workflow

1. **Sign In:** Authenticate on `/auth` with an administrator-provisioned account (`HttpOnly` session cookie).
2. **Review Dashboard:** Check the current training week, weekly completion, and today's scheduled session.
3. **Inspect Programme:** Open **Plan** to review the 7-day schedule, adjust upcoming sessions, or copy a week forward.
4. **Log a Workout:** Start today's session, review **Last Time** reference values, record warm-up/working weights and set reps, use the rest timer, and add notes or next-session targets.
5. **Complete Session:** Mark the session complete once finished (with the ability to reopen later if corrections are needed).
6. **Review Analytics:** Open **Stats** to inspect exercise progression, muscle-group volume, personal records, and session history.

---

## Screenshots & Visual Preview

Genuine application screenshots are not yet committed to the repository. Visual previews of the desktop and mobile athlete views and the four-section Admin Console are still needed and will be added once captured from a live local or staging session.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, React Router 7 |
| **UI & Styling** | Tailwind CSS 4, Lucide React, Recharts 3, Space Grotesk & Inter typography |
| **Backend & API** | Netlify Functions (TypeScript), Zod 4 request validation |
| **Database** | PostgreSQL (`pg`), SQL schema migrations (`db/migrations/`) |
| **Authentication & Security** | `HttpOnly` JWT session cookies (`jose`), `bcryptjs` password hashing, DB-backed session revocation, append-only audit logging |
| **PWA & Deployment** | `vite-plugin-pwa`, Workbox (`generateSW`), Netlify (`netlify.toml`) |
| **Testing & Tooling** | Vitest 5, React Testing Library, jsdom, `oxlint` |

---

## Architecture & Engineering Principles

- **Cloud-first, online-only operation:** STRYDE requires an active internet connection for authentication, data loading, workout logging, programme edits, and administration.
- **PostgreSQL as the single source of truth:** The browser holds only an in-memory reactive snapshot (`cloudStore`) hydrated after authentication; no workout data is persisted in IndexedDB or `LocalStorage`.
- **Server-side authentication & RBAC:** Every protected API endpoint validates the `HttpOnly` session cookie against `users` and `user_sessions` in PostgreSQL, enforcing athlete ownership and administrator role checks server-side.
- **Transactional writes & concurrency control:** Multi-record operations run inside PostgreSQL transactions with `opId` idempotency and optimistic concurrency checks (`expectedVersion`), returning `409 Conflict` with the latest server record rather than silently overwriting newer edits.
- **Installable PWA without offline data caching:** The Service Worker caches static build assets and fonts for fast loading and installability while explicitly excluding `/.netlify/*` API routes so private athlete data is never cached for offline access.

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm
- PostgreSQL 15+ (local instance or managed PostgreSQL)

### 1. Clone and Install
```bash
git clone https://github.com/gulshankyy2007/STRYDE.git
cd STRYDE
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` and fill in your local PostgreSQL and JWT settings (never commit `.env`):
```bash
cp .env.example .env
```

Required variables:
- `DATABASE_URL` — PostgreSQL connection string
- `DATABASE_SSL` — `false` for local non-SSL PostgreSQL, `true` in production
- `JWT_SECRET` — Random secret string (minimum 16 characters)

### 3. Apply Database Migrations & Bootstrap Admin
Apply the SQL migrations in `db/migrations/` (`001_initial_schema.sql` through `005_role_audit_sessions_maintenance.sql`) against your PostgreSQL database, then create the initial administrator account:

```bash
ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="your-strong-password" node scripts/bootstrapAdmin.mjs
```

### 4. Run Locally
Start the local Netlify Functions server and the Vite development server in separate terminals:

```bash
node scripts/localFunctionsServer.mjs
```

```bash
npm run dev
```

Open `http://127.0.0.1:5173` in your browser.

### 5. Run Tests, Linter & Production Build
```bash
npm test       # Runs the Vitest suite (requires DATABASE_URL in .env for API integration tests)
npm run lint   # Runs oxlint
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
- Cloud-only React + TypeScript PWA with responsive desktop and mobile layouts.
- `HttpOnly` cookie authentication, DB-tracked sessions, server-side role guards, and password change/reset workflows.
- Complete athlete training experience: Dashboard, Weekly Programme Builder, Workout Logger (desktop table + mobile cards, dynamic sets, Last Time comparison, rest timer), Exercise Library, Analytics, and Profile.
- Four-section Admin Console (`Overview`, `Athlete Accounts`, `System Health`, `My Account`) with append-only audit event recording.
- Transactional PostgreSQL mutations with `opId` idempotency and optimistic concurrency control.

### Known Limitations
- **Connectivity required:** Because STRYDE is online-only, edits cannot be saved when the network is unavailable; unconfirmed edits trigger a browser navigation warning until saved.
- **Rate limiting scope:** Password-change rate limiting currently uses an in-memory per-instance sliding window, which resets across serverless cold starts.
- **Admin UI scope:** Detailed audit log search/CSV export and backup snapshot triggers exist as backend endpoints but are intentionally omitted from the streamlined four-section Admin Console UI.

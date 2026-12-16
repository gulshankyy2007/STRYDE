# STRYDE Administrator Setup & Account Recovery Guide

## 1. Provisioning the First Administrator

Administrator accounts are provisioned strictly server-side using [scripts/bootstrapAdmin.mjs](./scripts/bootstrapAdmin.mjs). Public administrator registration does not exist.

Required environment variables (in `.env` locally, or Netlify Environment Variables in production):

- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — Secret key for signing JWT tokens (minimum 16 characters)
- `ADMIN_EMAIL` — Administrator email address
- `ADMIN_PASSWORD` — Initial administrator password (minimum 8 characters; never commit to Git)
- `ADMIN_NAME` — Optional display name (defaults to `STRYDE Admin`)

Run the bootstrap script:

```bash
ADMIN_EMAIL="admin@stryde.fit" ADMIN_PASSWORD="your-strong-password" node scripts/bootstrapAdmin.mjs
```

## 2. Accessing `/admin`

1. Navigate to `/auth`.
2. Sign in with your administrator email and password.
3. Administrators are automatically routed to `/admin` (also accessible via **Admin** in the desktop sidebar or **Admin Console** on `/profile`).
4. Backend endpoints (`/.netlify/functions/admin-users`) validate `role === 'admin'` from the signed JWT on every request (`401` if unauthenticated, `403` for athlete accounts).

## 3. Athlete Account Provisioning & Password Recovery

- In `/admin`, click **Provision Athlete** to create an athlete account (`active` or `deactivated`) and generate a **single-use, 7-day expiring onboarding link** (`/invite?token=...`).
- For existing athletes, click **Reset Password** in `/admin` to generate a **single-use, 24-hour expiring password reset link** (`/invite?token=...`).
- Tokens are stored as SHA-256 hashes in `user_invitations` and invalidated immediately upon use.

## 4. Rotating Administrator Credentials

Run `bootstrapAdmin.mjs` with the existing `ADMIN_EMAIL` and the new `ADMIN_PASSWORD` to rotate the administrator's password hash in PostgreSQL:

```bash
ADMIN_EMAIL="admin@stryde.fit" ADMIN_PASSWORD="new-rotated-password" node scripts/bootstrapAdmin.mjs
```

## 5. Recovering Administrator Access

If all administrator credentials are lost, access the server/database environment with `DATABASE_URL` and run `bootstrapAdmin.mjs` to re-establish a valid administrator password hash without affecting any athlete workout records.

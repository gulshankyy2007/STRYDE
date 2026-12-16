import type { Handler } from '@netlify/functions';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { getPool } from './_lib/db';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const pool = getPool();
    const session = await verifyActiveSession(
      pool,
      event.headers.authorization || event.headers.Authorization,
      event.headers.cookie || event.headers.Cookie
    );
    if (!session) {
      return jsonResponse(401, { authenticated: false, error: 'Unauthorized or session revoked' });
    }

    const res = await pool.query(
      `SELECT id, name, email, role, status, has_athlete_access, created_at, last_login_at, password_changed_at
       FROM users WHERE id = $1 LIMIT 1`,
      [session.userId]
    );
    if (res.rows.length === 0 || res.rows[0].status === 'deactivated') {
      return jsonResponse(401, { authenticated: false, error: 'Session revoked or account deactivated' });
    }
    const u = res.rows[0];
    return jsonResponse(200, {
      authenticated: true,
      sessionId: session.sessionId ?? null,
      roleContext: session.roleContext,
      user: {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        hasAthleteAccess: Boolean(u.has_athlete_access || u.role === 'athlete'),
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
        passwordChangedAt: u.password_changed_at,
      },
    });
  } catch (err) {
    return jsonResponse(500, { error: err instanceof Error ? err.message : 'Session check failed' });
  }
};

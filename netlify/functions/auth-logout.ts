import type { Handler } from '@netlify/functions';
import {
  buildClearSessionCookie,
  isHttpsRequest,
  jsonResponse,
  revokeSessionById,
  verifyAuthToken,
} from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const tokenPayload = await verifyAuthToken(
      event.headers.authorization || event.headers.Authorization,
      event.headers.cookie || event.headers.Cookie
    );
    if (tokenPayload) {
      const pool = getPool();
      if (tokenPayload.sessionId) {
        await revokeSessionById(pool, tokenPayload.sessionId, tokenPayload.userId, 'user_logout');
      }
      await recordAuditEvent(pool, {
        actorId: tokenPayload.userId,
        actorEmail: tokenPayload.email,
        actorRole: tokenPayload.role,
        actionType: 'LOGOUT',
        targetEntity: 'user_session',
        targetId: tokenPayload.sessionId ?? null,
        outcome: 'success',
      });
    }
  } catch {
    // Clearing cookie must still succeed even if DB is unreachable
  }

  const secure = isHttpsRequest(event.headers);
  return jsonResponse(
    200,
    { ok: true },
    { 'Set-Cookie': buildClearSessionCookie(secure) }
  );
};

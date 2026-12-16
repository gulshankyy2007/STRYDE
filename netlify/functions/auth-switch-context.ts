import type { Handler } from '@netlify/functions';
import { z } from 'zod';
import { jsonResponse, verifyActiveSession } from './_lib/auth';
import { recordAuditEvent } from './_lib/audit';
import { getPool } from './_lib/db';

const switchSchema = z.object({
  context: z.enum(['admin', 'athlete']),
});

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const pool = getPool();
  const session = await verifyActiveSession(
    pool,
    event.headers.authorization || event.headers.Authorization,
    event.headers.cookie || event.headers.Cookie
  );
  if (!session) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  const parsed = switchSchema.safeParse(JSON.parse(event.body || '{}'));
  if (!parsed.success) {
    return jsonResponse(400, { error: 'Invalid context' });
  }

  const targetContext = parsed.data.context;
  if (targetContext === 'admin' && session.role !== 'admin') {
    await recordAuditEvent(pool, {
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      actionType: 'CONTEXT_SWITCH',
      targetEntity: 'user_session',
      targetId: session.sessionId ?? null,
      outcome: 'denied',
      metadata: { requestedContext: 'admin' },
    });
    return jsonResponse(403, { error: 'Administrator privileges required' });
  }

  if (targetContext === 'athlete' && !session.hasAthleteAccess) {
    await recordAuditEvent(pool, {
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      actionType: 'CONTEXT_SWITCH',
      targetEntity: 'user_session',
      targetId: session.sessionId ?? null,
      outcome: 'denied',
      metadata: { requestedContext: 'athlete' },
    });
    return jsonResponse(403, { error: 'This account does not have athlete context privileges.' });
  }

  if (session.sessionId) {
    await pool.query(
      'UPDATE user_sessions SET role_context = $1, last_seen_at = NOW() WHERE id = $2',
      [targetContext, session.sessionId]
    );
  }

  await recordAuditEvent(pool, {
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    actionType: 'CONTEXT_SWITCH',
    targetEntity: 'user_session',
    targetId: session.sessionId ?? null,
    outcome: 'success',
    metadata: { roleContext: targetContext },
  });

  return jsonResponse(200, { ok: true, roleContext: targetContext });
};

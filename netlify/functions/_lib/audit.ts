import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export interface AuditEventInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole: 'admin' | 'athlete' | 'system' | 'anonymous';
  actionType: string;
  targetEntity?: string | null;
  targetId?: string | null;
  outcome: 'success' | 'failure' | 'denied';
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_RE = /password|pass|token|cookie|secret|hash|authorization|jwt|credential/i;

export function sanitizeAuditMetadata(input?: Record<string, unknown>): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {};
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(key)) continue;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeAuditMetadata(val as Record<string, unknown>);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export async function recordAuditEvent(
  db: Pool | PoolClient,
  event: AuditEventInput
): Promise<string> {
  const id = `evt-${crypto.randomUUID()}`;
  const safeMeta = sanitizeAuditMetadata(event.metadata);
  try {
    await db.query(
      `INSERT INTO audit_logs (id, actor_id, actor_email, actor_role, action_type, target_entity, target_id, outcome, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        id,
        event.actorId ?? null,
        event.actorEmail ?? null,
        event.actorRole,
        event.actionType,
        event.targetEntity ?? null,
        event.targetId ?? null,
        event.outcome,
        JSON.stringify(safeMeta),
      ]
    );
  } catch (err) {
    console.error('Audit log write failed:', err instanceof Error ? err.message : 'unknown');
  }
  return id;
}

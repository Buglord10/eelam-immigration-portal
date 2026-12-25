import type { Env } from './env';
import { nowIso } from './http';

export interface AuditInput {
  actorUserId?: string | null;
  actorDiscordId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
}

/** Append an entry to the audit log. Never throws into the caller's main flow. */
export async function audit(env: Env, input: AuditInput): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_discord_id, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        input.actorUserId ?? null,
        input.actorDiscordId ?? null,
        input.action,
        input.entityType ?? null,
        input.entityId ?? null,
        input.details ? JSON.stringify(input.details) : null,
        nowIso(),
      )
      .run();
  } catch (error) {
    console.error('Failed to write audit log', error);
  }
}

import type { Env } from './env';
import { nowIso } from './http';
import { queueAndRunDm } from './sync';

export interface NotifyInput {
  userId: string;
  applicationId?: string | null;
  kind: string;
  title: string;
  body: string;
  /** When set, the notification is created at most once for this key (idempotent jobs). */
  dedupeKey?: string;
  /** Also try to send the text as a Discord direct message. */
  dm?: boolean;
  dmContent?: string;
}

/**
 * Create a website notification. Returns `created: false` when the dedupe key
 * already exists, so callers can skip duplicate side effects.
 */
export async function notify(env: Env, input: NotifyInput): Promise<{ id: string; created: boolean }> {
  const id = crypto.randomUUID();
  const now = nowIso();
  let changes = 0;
  if (input.dedupeKey) {
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, application_id, kind, title, body, dedupe_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, input.userId, input.applicationId ?? null, input.kind, input.title, input.body, input.dedupeKey, now)
      .run();
    changes = result.meta.changes ?? 0;
  } else {
    await env.DB.prepare(
      `INSERT INTO notifications (id, user_id, application_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, input.userId, input.applicationId ?? null, input.kind, input.title, input.body, now)
      .run();
    changes = 1;
  }
  const created = changes > 0;
  if (created && input.dm) {
    await queueAndRunDm(env, {
      userId: input.userId,
      applicationId: input.applicationId ?? null,
      content: input.dmContent ?? `${input.title}\n\n${input.body}\n\nKingdom of Eelam Immigration and Citizenship Portal`,
      dedupeKey: input.dedupeKey,
    });
  }
  return { id, created };
}

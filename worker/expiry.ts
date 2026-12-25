import type { Env } from './env';
import { audit } from './audit';
import { ensureDefaults, getExpirySettings, getService } from './config';
import { addDaysIso } from './http';
import { notify } from './notifications';
import { processDueJobs, queueAndRunReconcile } from './sync';
import type { RecordRow, UserRow, VisaRow } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ScheduledResult {
  expired: number;
  reminders: number;
  jobs: number;
  sessions_cleaned: number;
}

async function serviceNameForVisa(env: Env, visa: VisaRow): Promise<string> {
  const service = await getService(env, visa.visa_type);
  if (service) return service.name;
  return visa.visa_type
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Expire one active visa: update D1, expire related permit/document records,
 * notify the holder and reconcile Discord roles. Idempotent: the guarded UPDATE
 * only succeeds once, and notifications use a unique dedupe key.
 */
async function expireVisa(env: Env, visa: VisaRow, now: Date): Promise<boolean> {
  const nowIsoStr = now.toISOString();
  const updated = await env.DB.prepare(
    `UPDATE visas SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'active'`,
  )
    .bind(nowIsoStr, visa.id)
    .run();
  if ((updated.meta.changes ?? 0) === 0) return false;

  const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(visa.user_id).first<UserRow>();
  const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(visa.user_id).first<RecordRow>();
  if (!record) return true;

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`UPDATE permits SET status = 'expired', updated_at = ? WHERE visa_id = ? AND status = 'active'`).bind(nowIsoStr, visa.id),
    env.DB.prepare(`UPDATE documents SET status = 'expired', updated_at = ? WHERE visa_id = ? AND status = 'valid'`).bind(nowIsoStr, visa.id),
  ];
  if (record.current_visa_id === visa.id) {
    const next = await env.DB.prepare(
      `SELECT id FROM visas WHERE user_id = ? AND status = 'active' AND expires_at > ? ORDER BY issued_at DESC LIMIT 1`,
    )
      .bind(visa.user_id, nowIsoStr)
      .first<{ id: string }>();
    statements.push(
      env.DB.prepare(`UPDATE immigration_records SET current_visa_id = ?, updated_at = ? WHERE user_id = ?`).bind(next?.id ?? null, nowIsoStr, visa.user_id),
    );
  }
  // Citizenship and residency are never changed by visa expiry.
  await env.DB.batch(statements);

  const serviceName = await serviceNameForVisa(env, visa);
  await audit(env, {
    action: 'visa.expired',
    entityType: 'visa',
    entityId: visa.id,
    details: { visa_number: visa.visa_number, user_id: visa.user_id, visa_type: visa.visa_type, expires_at: visa.expires_at },
  });
  await notify(env, {
    userId: visa.user_id,
    applicationId: visa.application_id,
    kind: 'visa_expired',
    title: `${serviceName} expired — ${visa.visa_number}`,
    body: `Your ${serviceName} (${visa.visa_number}) expired on ${visa.expires_at.slice(0, 10)}. The temporary Discord role for this visa was removed.\n\nIf you are still in the Kingdom, apply for a new visa or a renewal from your dashboard.`,
    dedupeKey: `visa-expired:${visa.id}`,
    dm: true,
  });

  // Remove the temporary Discord role (citizenship and residency roles are never affected).
  await queueAndRunReconcile(env, {
    userId: visa.user_id,
    applicationId: visa.application_id,
    actorUserId: null,
    actorDiscordId: null,
    source: 'visa_expiry',
  });
  if (!user) console.warn(`Expired visa ${visa.id} belongs to a missing user ${visa.user_id}`);
  return true;
}

/**
 * Scheduled maintenance, run by the cron trigger and callable from tests:
 *  1. Send expiry reminders at the configured intervals (never duplicates).
 *  2. Expire visas whose expiry time has passed and remove temporary Discord roles.
 *  3. Retry due Discord sync jobs.
 *  4. Delete expired sessions and old rate-limit rows.
 */
export async function runScheduled(env: Env, now: Date = new Date()): Promise<ScheduledResult> {
  await ensureDefaults(env);
  const expiry = await getExpirySettings(env);
  const nowMs = now.getTime();
  const nowIsoStr = now.toISOString();
  const reminderDays = [...expiry.reminder_days].sort((a, b) => a - b);
  const horizon = addDaysIso(now, Math.max(...reminderDays));
  const result: ScheduledResult = { expired: 0, reminders: 0, jobs: 0, sessions_cleaned: 0 };

  const dueVisas = (
    await env.DB.prepare(`SELECT * FROM visas WHERE status = 'active' AND expires_at <= ? ORDER BY expires_at ASC`).bind(horizon).all<VisaRow>()
  ).results ?? [];

  for (const visa of dueVisas) {
    const expiresMs = new Date(visa.expires_at).getTime();
    if (expiresMs <= nowMs) {
      if (await expireVisa(env, visa, now)) result.expired += 1;
      continue;
    }
    // Pick the most urgent reminder that applies (smallest configured interval first).
    const applicable = reminderDays.find((days) => nowMs >= expiresMs - days * DAY_MS);
    if (applicable === undefined) continue;
    const serviceName = await serviceNameForVisa(env, visa);
    const { created } = await notify(env, {
      userId: visa.user_id,
      applicationId: visa.application_id,
      kind: 'visa_expiring',
      title: `${serviceName} expires in ${applicable} day${applicable === 1 ? '' : 's'} — ${visa.visa_number}`,
      body: `Your ${serviceName} (${visa.visa_number}) expires on ${visa.expires_at.slice(0, 10)}.\n\nWhen it expires, your temporary Discord role will be removed. Open your dashboard to apply for a renewal if you wish to stay.`,
      dedupeKey: `visa-reminder-${applicable}:${visa.id}`,
      dm: true,
    });
    if (created) result.reminders += 1;
  }

  const jobs = await processDueJobs(env, now);
  result.jobs = jobs.processed;

  const sessions = await env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).bind(nowIsoStr).run();
  result.sessions_cleaned = sessions.meta.changes ?? 0;
  const nowSec = Math.floor(nowMs / 1000);
  await env.DB.prepare(`DELETE FROM rate_limits WHERE window_start < ?`).bind(nowSec - 7200).run();

  return result;
}

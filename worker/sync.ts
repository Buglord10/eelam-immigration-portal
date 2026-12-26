import type { Env } from './env';
import { audit } from './audit';
import { getExpirySettings } from './config';
import {
  DiscordError,
  addSecondsIso,
  friendlyDiscordError,
  isRetryableDiscordError,
  reconcileUserRoles,
  sendDirectMessage,
} from './discord';
import { nowIso, randomToken } from './http';
import type { SyncJobRow, UserRow } from './types';

interface ReconcilePayload {
  source?: string;
  actorUserId?: string | null;
  actorDiscordId?: string | null;
  applicationId?: string | null;
  obsoleteRoleIds?: string[];
}

interface DmPayload {
  content: string;
  applicationId?: string | null;
}

/** Queue a role reconciliation for a user, or reuse an existing pending one. */
export async function enqueueReconcileJob(
  env: Env,
  input: { userId: string; applicationId?: string | null; actorUserId?: string | null; actorDiscordId?: string | null; source?: string; obsoleteRoleIds?: string[] },
): Promise<string> {
  const existing = await env.DB.prepare(
    `SELECT id FROM discord_sync_jobs WHERE user_id = ? AND kind = 'reconcile_roles' AND status IN ('pending', 'processing') ORDER BY created_at ASC LIMIT 1`,
  )
    .bind(input.userId)
    .first<{ id: string }>();
  const now = nowIso();
  if (existing) {
    await env.DB.prepare(`UPDATE immigration_records SET discord_sync_status = 'pending', updated_at = ? WHERE user_id = ? AND discord_sync_status != 'synced'`)
      .bind(now, input.userId)
      .run();
    return existing.id;
  }
  const settings = await getExpirySettings(env);
  const id = crypto.randomUUID();
  const payload: ReconcilePayload = {
    source: input.source ?? 'manual',
    actorUserId: input.actorUserId ?? null,
    actorDiscordId: input.actorDiscordId ?? null,
    applicationId: input.applicationId ?? null,
    obsoleteRoleIds: input.obsoleteRoleIds && input.obsoleteRoleIds.length > 0 ? input.obsoleteRoleIds : undefined,
  };
  await env.DB.prepare(
    `INSERT INTO discord_sync_jobs (id, user_id, application_id, kind, payload, status, max_attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'reconcile_roles', ?, 'pending', ?, ?, ?, ?)`,
  )
    .bind(id, input.userId, input.applicationId ?? null, JSON.stringify(payload), settings.sync_max_attempts, now, now, now)
    .run();
  await env.DB.prepare(`UPDATE immigration_records SET discord_sync_status = 'pending', updated_at = ? WHERE user_id = ?`)
    .bind(now, input.userId)
    .run();
  return id;
}

/** Queue a direct message. When `dedupeKey` is given the message is queued at most once. */
export async function enqueueDmJob(
  env: Env,
  input: { userId: string; content: string; applicationId?: string | null; dedupeKey?: string },
): Promise<string | null> {
  const settings = await getExpirySettings(env);
  const now = nowIso();
  const id = crypto.randomUUID();
  const jobDedupeKey = input.dedupeKey ? `dm:${input.dedupeKey}` : null;
  const payload: DmPayload = { content: input.content, applicationId: input.applicationId ?? null };
  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO discord_sync_jobs (id, user_id, application_id, kind, dedupe_key, payload, status, max_attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'send_dm', ?, ?, 'pending', ?, ?, ?, ?)`,
  )
    .bind(id, input.userId, input.applicationId ?? null, jobDedupeKey, JSON.stringify(payload), settings.dm_max_attempts, now, now, now)
    .run();
  if ((result.meta.changes ?? 0) === 0 && jobDedupeKey) {
    const existing = await env.DB.prepare(`SELECT id FROM discord_sync_jobs WHERE dedupe_key = ?`).bind(jobDedupeKey).first<{ id: string }>();
    return existing?.id ?? null;
  }
  return id;
}

/**
 * Run one queued job. Role sync failures are recorded on the job and on the
 * immigration record; D1 stays the source of truth and the application stays approved.
 */
export async function processJob(env: Env, jobId: string): Promise<SyncJobRow | null> {
  const job = await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE id = ?`).bind(jobId).first<SyncJobRow>();
  if (!job || job.status === 'done' || job.status === 'failed') return job ?? null;
  const now = nowIso();
  await env.DB.prepare(`UPDATE discord_sync_jobs SET status = 'processing', updated_at = ? WHERE id = ?`).bind(now, jobId).run();
  if (env.DEMO_MODE === 'true') {
    // Demo mode: there is no Discord server. Complete the job without calling Discord.
    const done = nowIso();
    await env.DB.prepare(`UPDATE discord_sync_jobs SET status = 'done', last_error = NULL, completed_at = ?, updated_at = ? WHERE id = ?`)
      .bind(done, done, jobId)
      .run();
    if (job.kind === 'reconcile_roles') {
      await env.DB.prepare(
        `UPDATE immigration_records SET discord_sync_status = 'not_required', discord_sync_error = NULL, updated_at = ? WHERE user_id = ?`,
      )
        .bind(done, job.user_id)
        .run();
    }
    return env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE id = ?`).bind(jobId).first<SyncJobRow>();
  }
  const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(job.user_id).first<UserRow>();
  const payload = job.payload ? (JSON.parse(job.payload) as Record<string, unknown>) : {};

  try {
    if (!user) throw new DiscordError('User no longer exists.', 0);
    if (job.kind === 'reconcile_roles') {
      const p = payload as ReconcilePayload;
      await reconcileUserRoles(env, user, {
        actorUserId: p.actorUserId ?? null,
        actorDiscordId: p.actorDiscordId ?? null,
        applicationId: job.application_id,
        obsoleteRoleIds: p.obsoleteRoleIds,
      });
      const done = nowIso();
      await env.DB.prepare(`UPDATE immigration_records SET discord_sync_status = 'synced', discord_sync_error = NULL, discord_synced_at = ?, updated_at = ? WHERE user_id = ?`)
        .bind(done, done, job.user_id)
        .run();
    } else {
      const p = payload as unknown as DmPayload;
      await sendDirectMessage(env, user.discord_user_id, p.content ?? '');
    }
    await env.DB.prepare(`UPDATE discord_sync_jobs SET status = 'done', last_error = NULL, completed_at = ?, updated_at = ? WHERE id = ?`)
      .bind(nowIso(), nowIso(), jobId)
      .run();
  } catch (error) {
    const message = friendlyDiscordError(error);
    const attempts = job.attempts + 1;
    const retryable = isRetryableDiscordError(error);
    const finalFailure = !retryable || attempts >= job.max_attempts;
    const finished = nowIso();
    const settings = await getExpirySettings(env);
    const nextAttempt = finalFailure ? job.next_attempt_at : addSecondsIso(finished, settings.sync_retry_seconds * attempts);
    await env.DB.prepare(
      `UPDATE discord_sync_jobs SET status = ?, attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(finalFailure ? 'failed' : 'pending', attempts, message, nextAttempt, finished, jobId)
      .run();
    if (job.kind === 'reconcile_roles') {
      await env.DB.prepare(`UPDATE immigration_records SET discord_sync_status = ?, discord_sync_error = ?, updated_at = ? WHERE user_id = ?`)
        .bind(finalFailure ? 'failed' : 'pending', message, finished, job.user_id)
        .run();
    }
    await audit(env, {
      actorUserId: (payload.actorUserId as string | undefined) ?? null,
      action: 'discord.sync.failed',
      entityType: 'user',
      entityId: job.user_id,
      details: { job_id: jobId, kind: job.kind, error: message, attempts, final: finalFailure },
    });
  }
  return env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE id = ?`).bind(jobId).first<SyncJobRow>();
}

/** Queue a reconcile job and try to run it right away. Never throws. */
export async function queueAndRunReconcile(
  env: Env,
  input: { userId: string; applicationId?: string | null; actorUserId?: string | null; actorDiscordId?: string | null; source?: string; obsoleteRoleIds?: string[] },
): Promise<{ jobId: string; status: SyncJobRow['status'] | 'error'; error: string | null }> {
  try {
    const jobId = await enqueueReconcileJob(env, input);
    const job = await processJob(env, jobId);
    return { jobId, status: job?.status ?? 'pending', error: job?.last_error ?? null };
  } catch (error) {
    console.error('Failed to queue role sync', error);
    return { jobId: '', status: 'error', error: friendlyDiscordError(error) };
  }
}

/** Queue a direct message and try to send it right away. Never throws. */
export async function queueAndRunDm(
  env: Env,
  input: { userId: string; content: string; applicationId?: string | null; dedupeKey?: string },
): Promise<void> {
  try {
    const jobId = await enqueueDmJob(env, input);
    if (jobId) await processJob(env, jobId);
  } catch (error) {
    console.error('Failed to queue Discord direct message', error);
  }
}

/** Reset failed/pending role sync jobs for a user and run them again (officer action). */
export async function retryUserSync(
  env: Env,
  userId: string,
  actor: { userId: string; discordUserId: string },
): Promise<{ jobId: string; status: string; error: string | null }> {
  let jobs = (
    await env.DB.prepare(
      `SELECT * FROM discord_sync_jobs WHERE user_id = ? AND kind = 'reconcile_roles' AND status IN ('failed', 'pending') ORDER BY created_at DESC LIMIT 5`,
    )
      .bind(userId)
      .all<SyncJobRow>()
  ).results ?? [];
  if (jobs.length === 0) {
    const jobId = await enqueueReconcileJob(env, {
      userId,
      actorUserId: actor.userId,
      actorDiscordId: actor.discordUserId,
      source: 'retry',
    });
    jobs = [];
    const job = await processJob(env, jobId);
    return { jobId, status: job?.status ?? 'pending', error: job?.last_error ?? null };
  }
  const now = nowIso();
  for (const job of jobs) {
    await env.DB.prepare(`UPDATE discord_sync_jobs SET status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, job.id)
      .run();
  }
  await env.DB.prepare(`UPDATE immigration_records SET discord_sync_status = 'pending', updated_at = ? WHERE user_id = ?`).bind(now, userId).run();
  let last: SyncJobRow | null = null;
  for (const job of jobs) {
    last = await processJob(env, job.id);
  }
  await audit(env, {
    actorUserId: actor.userId,
    actorDiscordId: actor.discordUserId,
    action: 'discord.sync.retried',
    entityType: 'user',
    entityId: userId,
    details: { jobs: jobs.map((j) => j.id), result: last?.status ?? null, error: last?.last_error ?? null },
  });
  return { jobId: last?.id ?? '', status: last?.status ?? 'pending', error: last?.last_error ?? null };
}

/** Process due DM jobs and retry pending role sync jobs. Called by the cron trigger. */
export async function processDueJobs(env: Env, now: Date = new Date()): Promise<{ processed: number }> {
  const iso = now.toISOString();
  // Jobs stuck in "processing" (for example after an isolate restart) become pending again.
  const stuckBefore = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  await env.DB.prepare(`UPDATE discord_sync_jobs SET status = 'pending', updated_at = ? WHERE status = 'processing' AND updated_at < ?`)
    .bind(iso, stuckBefore)
    .run();
  const due = (
    await env.DB.prepare(
      `SELECT id FROM discord_sync_jobs WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY next_attempt_at ASC, created_at ASC LIMIT 25`,
    )
      .bind(iso)
      .all<{ id: string }>()
  ).results ?? [];
  for (const row of due) {
    await processJob(env, row.id);
  }
  return { processed: due.length };
}

export function newJobId(): string {
  return `${randomToken(8)}-${Date.now()}`;
}

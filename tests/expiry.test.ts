import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { runScheduled } from '../worker/expiry';
import {
  type Client,
  KING_DISCORD_ID,
  ROLE_IDS,
  adminConfigure,
  adminReset,
  adminState,
  applyFor,
  configureRoleMappings,
  createOfficer,
  decide,
  login,
  loginAndOnboard,
  loginKing,
  notificationCount,
} from './helpers';

const DAY = 24 * 60 * 60 * 1000;
let king: Client;
let officer: Client;
let senior: Client;
let counter = 0;

beforeAll(async () => {
  await adminReset();
  king = await loginKing();
  await configureRoleMappings(king);
  officer = await createOfficer(king, 2, '220000000000000001', 'expiry_officer', 'ExpiryOfficer');
});

beforeEach(async () => {
  await adminConfigure({ failRoleChanges: null, failRoleChangesCode: 50013, rateLimitRoleChanges: 0, dmClosed: [], roleChangeDelayMs: 0, dropMembers: [] });
  // Simulated future times in these tests also expire sessions (correct behaviour).
  // Sign the staff in again for every test.
  king = await login(KING_DISCORD_ID, 'king_eelam');
  officer = await login('220000000000000001', 'expiry_officer');
});

function nextApplicant(): Promise<Client> {
  counter += 1;
  return loginAndOnboard(`5000000000000000${String(counter).padStart(2, '0')}`, `expiry_user_${counter}`, `ExpiryUser${counter}`, `Expiry Person ${counter}`);
}

async function issueVisa(applicant: Client, service: string, validityDays: number) {
  const id = await applyFor(applicant, service);
  const res = await decide(officer, id, 'approve', 'Approved for expiry tests.', { validity_days: validityDays });
  if (res.status !== 200) throw new Error(`Approval failed: ${res.status} ${JSON.stringify(res.data)}`);
  return env.DB.prepare(`SELECT * FROM visas WHERE user_id = ? AND status = 'active'`).bind(applicant.user.id).first<any>();
}

describe('scheduled expiry jobs, reminders and idempotency', () => {
  it('sends 7-day and 2-day reminders, expires the visa, removes the temporary role, and never duplicates', async () => {
    const applicant = await nextApplicant();
    const visa = await issueVisa(applicant, 'visa_visitor', 7);
    const expiresMs = new Date(visa.expires_at).getTime();
    const issuedMs = new Date(visa.starts_at).getTime();

    // 7-day reminder.
    let run = await runScheduled(env, new Date(issuedMs + 60_000));
    expect(run.expired).toBe(0);
    expect(run.reminders).toBe(1);
    let notes = (await env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? AND kind = 'visa_expiring' ORDER BY created_at`).bind(applicant.user.id).all<any>()).results ?? [];
    expect(notes.length).toBe(1);
    expect(notes[0].dedupe_key).toBe(`visa-reminder-7:${visa.id}`);
    expect(notes[0].title).toContain('7 days');
    expect((await adminState()).dms.some((d) => d.recipient_id === applicant.user.discord_user_id && d.content.includes('expires in 7 days'))).toBe(true);
    expect((await adminState()).members[applicant.user.discord_user_id]).toContain(ROLE_IDS.visitor);

    // Running again must not duplicate the reminder or send another DM.
    const dmCountBefore = (await adminState()).dms.length;
    run = await runScheduled(env, new Date(issuedMs + 120_000));
    expect(run.reminders).toBe(0);
    expect(run.expired).toBe(0);
    expect(await notificationCount(applicant.user.id, 'visa_expiring')).toBe(1);
    expect((await adminState()).dms.length).toBe(dmCountBefore);

    // 2-day reminder (checked 1.5 days before expiry).
    run = await runScheduled(env, new Date(expiresMs - 1.5 * DAY));
    expect(run.reminders).toBe(1);
    notes = (await env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? AND kind = 'visa_expiring' ORDER BY created_at`).bind(applicant.user.id).all<any>()).results ?? [];
    expect(notes.length).toBe(2);
    expect(notes[1].dedupe_key).toBe(`visa-reminder-2:${visa.id}`);
    expect(notes[1].title).toContain('2 days');
    run = await runScheduled(env, new Date(expiresMs - 1.4 * DAY));
    expect(run.reminders).toBe(0);

    // No expiry before the expiry time.
    run = await runScheduled(env, new Date(expiresMs - 60_000));
    expect(run.expired).toBe(0);
    expect((await env.DB.prepare(`SELECT status FROM visas WHERE id = ?`).bind(visa.id).first<{ status: string }>())?.status).toBe('active');

    // On the expiry date the visa is expired and the temporary role is removed.
    run = await runScheduled(env, new Date(expiresMs + 60_000));
    expect(run.expired).toBe(1);
    expect(run.reminders).toBe(0);
    expect((await env.DB.prepare(`SELECT status FROM visas WHERE id = ?`).bind(visa.id).first<{ status: string }>())?.status).toBe('expired');
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.current_visa_id).toBeNull();
    expect(record.discord_sync_status).toBe('synced');
    expect(record.citizenship_status).toBe('none');
    const state = await adminState();
    expect(state.members[applicant.user.discord_user_id]).not.toContain(ROLE_IDS.visitor);
    expect(state.roleChanges.some((c) => c.method === 'DELETE' && c.role_id === ROLE_IDS.visitor && c.status === 204)).toBe(true);
    expect(await notificationCount(applicant.user.id, 'visa_expired')).toBe(1);
    expect(state.dms.some((d) => d.recipient_id === applicant.user.discord_user_id && d.content.includes('expired'))).toBe(true);
    const doc = await env.DB.prepare(`SELECT status FROM documents WHERE visa_id = ?`).bind(visa.id).first<{ status: string }>();
    expect(doc?.status).toBe('expired');
    const auditRow = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'visa.expired' AND entity_id = ?`).bind(visa.id).first<{ c: number }>();
    expect(auditRow?.c).toBe(1);

    // Repeated runs after expiry change nothing and add no notifications.
    run = await runScheduled(env, new Date(expiresMs + 3 * 60 * 60 * 1000));
    expect(run.expired).toBe(0);
    expect(run.reminders).toBe(0);
    expect(await notificationCount(applicant.user.id, 'visa_expired')).toBe(1);
    expect(await notificationCount(applicant.user.id, 'visa_expiring')).toBe(2);
    const expiredAudits = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'visa.expired' AND entity_id = ?`).bind(visa.id).first<{ c: number }>();
    expect(expiredAudits?.c).toBe(1);
  });

  it('never removes citizenship when a visa expires, and removes only the temporary role', async () => {
    senior = senior ?? (await createOfficer(king, 3, '220000000000000002', 'expiry_senior', 'ExpirySenior'));
    const applicant = await nextApplicant();
    await issueVisa(applicant, 'visa_visitor', 5);
    const citizenshipId = await applyFor(applicant, 'citizenship_standard');
    const approved = await decide(senior, citizenshipId, 'approve', 'Citizenship granted.');
    expect(approved.status).toBe(200);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.citizen]);

    // Simulate a stray active visa record and a stale temporary role on a citizen.
    const now = Date.now();
    const strayVisaId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO visas (id, user_id, application_id, visa_number, visa_type, status, starts_at, expires_at, issued_at, created_at, updated_at)
       VALUES (?, ?, ?, 'VISA-STRAY-1', 'visa_visitor', 'active', ?, ?, ?, ?, ?)`,
    )
      .bind(strayVisaId, applicant.user.id, citizenshipId, new Date(now - 1000).toISOString(), new Date(now + 60_000).toISOString(), new Date(now - 1000).toISOString(), new Date(now - 1000).toISOString(), new Date(now - 1000).toISOString())
      .run();
    await env.DB.prepare(`UPDATE immigration_records SET current_visa_id = ? WHERE user_id = ?`).bind(strayVisaId, applicant.user.id).run();
    await adminConfigure({ members: { [applicant.user.discord_user_id]: [ROLE_IDS.citizen, ROLE_IDS.visitor] } });

    const run = await runScheduled(env, new Date(now + 120_000));
    expect(run.expired).toBe(1);

    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.citizenship_status).toBe('citizen');
    expect(record.citizenship_route).toBe('citizenship_standard');
    expect(record.current_visa_id).toBeNull();
    expect((await env.DB.prepare(`SELECT status FROM visas WHERE id = ?`).bind(strayVisaId).first<{ status: string }>())?.status).toBe('expired');

    const state = await adminState();
    expect(state.members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.citizen]);
    expect(state.roleChanges.some((c) => c.method === 'DELETE' && c.role_id === ROLE_IDS.citizen)).toBe(false);
  });

  it('expires work permits with their permit records and keeps notifications when DMs fail', async () => {
    const applicant = await nextApplicant();
    const visa = await issueVisa(applicant, 'work_permit', 60);
    const expiresMs = new Date(visa.expires_at).getTime();
    await adminConfigure({ dmClosed: [applicant.user.discord_user_id] });

    let run = await runScheduled(env, new Date(expiresMs - 1 * DAY));
    expect(run.reminders).toBe(1);
    expect(await notificationCount(applicant.user.id, 'visa_expiring')).toBe(1);

    run = await runScheduled(env, new Date(expiresMs + 60_000));
    expect(run.expired).toBe(1);
    expect((await env.DB.prepare(`SELECT status FROM permits WHERE visa_id = ?`).bind(visa.id).first<{ status: string }>())?.status).toBe('expired');
    expect((await env.DB.prepare(`SELECT status FROM documents WHERE visa_id = ?`).bind(visa.id).first<{ status: string }>())?.status).toBe('expired');
    expect(await notificationCount(applicant.user.id, 'visa_expired')).toBe(1);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([]);
    const dmJobs = (await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? AND kind = 'send_dm'`).bind(applicant.user.id).all<any>()).results ?? [];
    expect(dmJobs.length).toBeGreaterThan(0);
    expect(dmJobs.some((j) => j.status === 'failed' && String(j.last_error).includes('cannot receive direct messages'))).toBe(true);
    // The simulated expiry time is 60 days ahead, so the applicant signs in again to view the dashboard.
    const viewer = await login(applicant.user.discord_user_id, 'expiry_user_again');
    const dashboard = await viewer.get('/api/me/dashboard');
    expect(dashboard.data.notifications.some((n: any) => n.kind === 'visa_expired')).toBe(true);
    expect(dashboard.data.current_visa).toBeNull();
  });

  it('retries temporarily failed role syncs on later scheduled runs', async () => {
    const applicant = await nextApplicant();
    const id = await applyFor(applicant, 'visa_visitor');
    await adminConfigure({ failRoleChanges: 500, failRoleChangesCode: 0 });
    const approved = await decide(officer, id, 'approve', 'Approved while Discord has a server error.');
    expect(approved.data.decision_result.discord_sync.status).toBe('pending');

    let record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.discord_sync_status).toBe('pending');
    const job = await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? AND kind = 'reconcile_roles'`).bind(applicant.user.id).first<any>();
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(1);
    expect(new Date(job.next_attempt_at).getTime()).toBeGreaterThan(Date.now());

    // Not due yet: the cron run leaves it pending.
    await adminConfigure({ failRoleChanges: null });
    let run = await runScheduled(env, new Date());
    expect(run.jobs).toBe(0);
    record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.discord_sync_status).toBe('pending');
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([]);

    // Once the retry time arrives, the scheduled run completes the sync.
    run = await runScheduled(env, new Date(new Date(job.next_attempt_at).getTime() + 1000));
    expect(run.jobs).toBe(1);
    record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.discord_sync_status).toBe('synced');
    expect(record.discord_sync_error).toBeNull();
    const updatedJob = await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE id = ?`).bind(job.id).first<any>();
    expect(updatedJob.status).toBe('done');
    expect(updatedJob.attempts).toBe(1);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);
  });

  it('runs through the Worker scheduled handler', async () => {
    const applicant = await nextApplicant();
    const visa = await issueVisa(applicant, 'visa_visitor', 7);
    const issuedMs = new Date(visa.starts_at).getTime();
    const controller = createScheduledController({ scheduledTime: new Date(issuedMs + 90_000) });
    const ctx = createExecutionContext();
    await worker.scheduled(controller, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(await notificationCount(applicant.user.id, 'visa_expiring')).toBe(1);
  });

  it('cleans up expired sessions during scheduled runs', async () => {
    const applicant = await nextApplicant();
    await env.DB.prepare(`UPDATE sessions SET expires_at = ? WHERE user_id = ?`).bind('2021-01-01T00:00:00.000Z', applicant.user.id).run();
    const run = await runScheduled(env, new Date());
    expect(run.sessions_cleaned).toBeGreaterThanOrEqual(1);
    const left = await env.DB.prepare(`SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?`).bind(applicant.user.id).first<{ c: number }>();
    expect(left?.c).toBe(0);
  });
});

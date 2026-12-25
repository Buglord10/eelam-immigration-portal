import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type Client,
  ROLE_IDS,
  adminConfigure,
  adminReset,
  adminState,
  applyFor,
  configureRoleMappings,
  createOfficer,
  decide,
  loginAndOnboard,
  loginKing,
  notificationCount,
} from './helpers';

let king: Client;
let officer: Client;

beforeAll(async () => {
  await adminReset();
  king = await loginKing();
  await configureRoleMappings(king);
  officer = await createOfficer(king, 2, '210000000000000001', 'discord_officer', 'DiscordOfficer');
});

beforeEach(async () => {
  await adminConfigure({ failRoleChanges: null, failRoleChangesCode: 50013, rateLimitRoleChanges: 0, dmClosed: [], roleChangeDelayMs: 0, dropMembers: [] });
});

async function syncJob(userId: string, kind: 'reconcile_roles' | 'send_dm') {
  const rows = await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? AND kind = ? ORDER BY created_at DESC`).bind(userId, kind).all<any>();
  return rows.results ?? [];
}

describe('Discord role integration and notification delivery', () => {
  it('assigns the mapped role on approval, sends DMs and records the sync', async () => {
    const applicant = await loginAndOnboard('400000000000000001', 'role_user', 'RolePlayer');
    const id = await applyFor(applicant, 'visa_visitor');
    const result = await decide(officer, id, 'approve', 'Approved.', {});
    expect(result.status).toBe(200);
    expect(result.data.application.status).toBe('approved');
    expect(result.data.decision_result.discord_sync.status).toBe('done');

    const state = await adminState();
    expect(state.members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);
    expect(state.roleChanges.some((c) => c.method === 'PUT' && c.role_id === ROLE_IDS.visitor && c.status === 204)).toBe(true);

    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.discord_sync_status).toBe('synced');
    expect(record.discord_sync_error).toBeNull();
    expect(record.discord_synced_at).toBeTruthy();

    // DMs: submission confirmation and approval confirmation reached the applicant.
    const dms = (await adminState()).dms.filter((d) => d.recipient_id === applicant.user.discord_user_id);
    expect(dms.some((d) => d.content.includes('Application submitted'))).toBe(true);
    expect(dms.some((d) => d.content.includes('Application approved'))).toBe(true);

    // Role change is in the audit log.
    const added = await env.DB.prepare(`SELECT * FROM audit_logs WHERE action = 'discord.role.added' AND entity_id = ?`).bind(applicant.user.id).all<any>();
    expect(added.results?.length).toBe(1);
    expect(JSON.parse(added.results![0].details).role_key).toBe('visitor');
  });

  it('removes incompatible managed roles, never touches unmanaged roles, and avoids duplicates', async () => {
    const applicant = await loginAndOnboard('400000000000000002', 'conflict_user', 'ConflictPlayer');
    // The member already has an unrelated role that the bot must not touch.
    await adminConfigure({ members: { [applicant.user.discord_user_id]: ['999-unmanaged-role'] } });

    const visitorId = await applyFor(applicant, 'visa_visitor');
    expect((await decide(officer, visitorId, 'approve', 'Visitor approved.')).status).toBe(200);
    expect((await adminState()).members[applicant.user.discord_user_id].sort()).toEqual(['999-unmanaged-role', ROLE_IDS.visitor].sort());

    // A Business Visa is approved: the Visitor Visa is superseded, so the Visitor role goes away.
    const businessId = await applyFor(applicant, 'visa_business');
    expect((await decide(officer, businessId, 'approve', 'Business approved.')).status).toBe(200);
    const roles = (await adminState()).members[applicant.user.discord_user_id].sort();
    expect(roles).toEqual(['999-unmanaged-role', ROLE_IDS.business_visitor].sort());
    expect(roles).not.toContain(ROLE_IDS.visitor);

    const removed = await env.DB.prepare(`SELECT * FROM audit_logs WHERE action = 'discord.role.removed' AND entity_id = ?`).bind(applicant.user.id).all<any>();
    expect(removed.results?.length).toBe(1);
    expect(JSON.parse(removed.results![0].details).role_key).toBe('visitor');

    // No duplicate role entries in the fake server.
    const finalRoles = (await adminState()).members[applicant.user.discord_user_id];
    expect(new Set(finalRoles).size).toBe(finalRoles.length);
  });

  it('replaces temporary roles with the Citizen role after naturalisation', async () => {
    const applicant = await loginAndOnboard('400000000000000003', 'citizen_role_user', 'CitizenRole');
    const visitorId = await applyFor(applicant, 'visa_visitor');
    expect((await decide(officer, visitorId, 'approve', 'Visitor approved.')).status).toBe(200);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);

    const senior = await createOfficer(king, 3, '210000000000000003', 'senior_roles', 'SeniorRoles');
    const citizenshipId = await applyFor(applicant, 'citizenship_standard');
    const approved = await decide(senior, citizenshipId, 'approve', 'Citizenship granted.');
    expect(approved.status).toBe(200);

    const roles = (await adminState()).members[applicant.user.discord_user_id];
    expect(roles).toEqual([ROLE_IDS.citizen]);
    expect(roles).not.toContain(ROLE_IDS.visitor);
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.citizenship_status).toBe('citizen');
  });

  it('keeps the approval when Discord refuses the role change and lets an officer retry', async () => {
    const applicant = await loginAndOnboard('400000000000000004', 'failed_sync_user', 'FailedSync');
    const id = await applyFor(applicant, 'visa_visitor');
    await adminConfigure({ failRoleChanges: 403, failRoleChangesCode: 50013 });

    const result = await decide(officer, id, 'approve', 'Approved while Discord is failing.');
    expect(result.status).toBe(200);
    expect(result.data.application.status).toBe('approved');
    expect(result.data.decision_result.discord_sync.status).toBe('failed');
    expect(result.data.decision_result.discord_sync.error).toContain('403');

    // D1 is the source of truth: the visa exists and the record is marked failed with a reason.
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.discord_sync_status).toBe('failed');
    expect(record.discord_sync_error).toContain('Manage Roles');
    const visa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(visa.status).toBe('active');
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([]);
    const failedJobs = (await syncJob(applicant.user.id, 'reconcile_roles')).filter((j) => j.status === 'failed');
    expect(failedJobs.length).toBe(1);

    // The officer sees the failed sync on the application and retries it.
    const detail = await officer.get(`/api/admin/applications/${id}`);
    expect(detail.data.sync_state.discord_sync_status).toBe('failed');
    expect(detail.data.sync_jobs.some((j: any) => j.status === 'failed')).toBe(true);

    await adminConfigure({ failRoleChanges: null });
    const retry = await officer.post(`/api/admin/users/${applicant.user.id}/retry-sync`);
    expect(retry.status).toBe(200);
    expect(retry.data.result.status).toBe('done');
    expect(retry.data.sync_state.discord_sync_status).toBe('synced');
    expect(retry.data.sync_state.discord_sync_error).toBeNull();
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);

    const retried = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'discord.sync.retried' AND entity_id = ?`).bind(applicant.user.id).first<{ c: number }>();
    expect(retried?.c).toBe(1);
  });

  it('reports a missing server membership clearly and succeeds after the member joins', async () => {
    const applicant = await loginAndOnboard('400000000000000005', 'not_member_user', 'NotMember');
    const id = await applyFor(applicant, 'visa_visitor');
    await adminConfigure({ dropMembers: [applicant.user.discord_user_id] });

    const result = await decide(officer, id, 'approve', 'Approved.');
    expect(result.status).toBe(200);
    expect(result.data.decision_result.discord_sync.status).toBe('failed');
    expect(result.data.decision_result.discord_sync.error).toContain('not a member of the Discord server');

    await adminConfigure({ members: { [applicant.user.discord_user_id]: [] } });
    const retry = await officer.post(`/api/admin/users/${applicant.user.id}/retry-sync`);
    expect(retry.data.result.status).toBe('done');
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);
  });

  it('reports an unconfigured role mapping instead of guessing', async () => {
    const applicant = await loginAndOnboard('400000000000000006', 'no_mapping_user', 'NoMapping');
    const id = await applyFor(applicant, 'visa_diplomatic');
    const senior = await createOfficer(king, 3, '210000000000000006', 'senior_diplomat', 'SeniorDiplomat');
    await configureRoleMappings(king, { diplomat: null });

    const result = await decide(senior, id, 'approve', 'Diplomatic visa approved.');
    expect(result.status).toBe(200);
    expect(result.data.decision_result.discord_sync.status).toBe('failed');
    expect(result.data.decision_result.discord_sync.error).toContain('diplomat');

    await configureRoleMappings(king);
    const retry = await senior.post(`/api/admin/users/${applicant.user.id}/retry-sync`);
    expect(retry.data.result.status).toBe('done');
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.diplomat]);
  });

  it('handles Discord rate limits (429 Retry-After) without failing the sync', async () => {
    const applicant = await loginAndOnboard('400000000000000007', 'ratelimit_user', 'RateLimitPlayer');
    const id = await applyFor(applicant, 'work_permit');
    await adminConfigure({ rateLimitRoleChanges: 1 });

    const result = await decide(officer, id, 'approve', 'Work permit approved.');
    expect(result.status).toBe(200);
    expect(result.data.decision_result.discord_sync.status).toBe('done');
    const changes = (await adminState()).roleChanges.filter((c) => c.user_id === applicant.user.discord_user_id);
    expect(changes.some((c) => c.status === 429)).toBe(true);
    expect(changes.some((c) => c.status === 204 && c.method === 'PUT')).toBe(true);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.authorised_worker]);
  });

  it('records a failed DM without losing the website notification or the approval', async () => {
    const applicant = await loginAndOnboard('400000000000000008', 'dm_closed_user', 'DmClosed');
    const id = await applyFor(applicant, 'visa_visitor');
    await adminConfigure({ dmClosed: [applicant.user.discord_user_id] });

    const result = await decide(officer, id, 'approve', 'Approved with DMs closed.');
    expect(result.status).toBe(200);
    expect(result.data.decision_result.discord_sync.status).toBe('done');
    expect(await notificationCount(applicant.user.id, 'approved')).toBe(1);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);

    const dmJobs = await syncJob(applicant.user.id, 'send_dm');
    expect(dmJobs.length).toBeGreaterThan(0);
    expect(dmJobs.some((j) => j.status === 'failed' && String(j.last_error).length > 0)).toBe(true);
    const dashboard = await applicant.get('/api/me/dashboard');
    expect(dashboard.data.notifications.some((n: any) => n.kind === 'approved')).toBe(true);
  });

  it('gives officers the Immigration Officer role on promotion and removes it on demotion', async () => {
    const staff = await loginAndOnboard('400000000000000009', 'promoted_staff', 'PromotedStaff');
    expect((await adminState()).members[staff.user.discord_user_id]).toEqual([]);
    const promote = await king.post('/api/admin/officers', { user_id: staff.user.id, level: 2, title: 'Immigration Officer' });
    expect(promote.status).toBe(200);
    expect((await adminState()).members[staff.user.discord_user_id]).toEqual([ROLE_IDS.immigration_officer]);

    const demote = await king.post('/api/admin/officers', { user_id: staff.user.id, level: 1 });
    expect(demote.status).toBe(200);
    expect((await adminState()).members[staff.user.discord_user_id]).toEqual([]);
    const officerRow = await env.DB.prepare(`SELECT active FROM officers WHERE user_id = ?`).bind(staff.user.id).first<{ active: number }>();
    expect(officerRow?.active).toBe(0);
  });
});

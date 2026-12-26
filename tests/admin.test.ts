import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  APP,
  type Client,
  ROLE_IDS,
  adminReset,
  adminState,
  applyFor,
  configureRoleMappings,
  createOfficer,
  decide,
  loginAndOnboard,
  loginKing,
} from './helpers';

let king: Client;
let officer: Client;
let senior: Client;
let originalServices: any[];
let originalExpiry: any;

beforeAll(async () => {
  await adminReset();
  king = await loginKing();
  await configureRoleMappings(king);
  officer = await createOfficer(king, 2, '240000000000000001', 'admin_officer', 'AdminOfficer');
  senior = await createOfficer(king, 3, '240000000000000002', 'admin_senior', 'AdminSenior');
});

describe('permission enforcement', () => {
  it('blocks unauthenticated users, applicants and officers from areas above their level', async () => {
    const applicant = await loginAndOnboard('310000000000000000', 'perm_applicant', 'PermApplicant');

    // Unauthenticated.
    expect((await SELF.fetch(`${APP}/api/admin/applications`)).status).toBe(401);
    expect((await SELF.fetch(`${APP}/api/admin/stats`)).status).toBe(401);

    // Applicant: no admin endpoints at all.
    for (const path of ['/api/admin/applications', '/api/admin/stats', '/api/admin/register', '/api/admin/officers', '/api/admin/settings', '/api/admin/audit']) {
      const res = await applicant.get(path);
      expect(res.status, `${path} must be forbidden for applicants`).toBe(403);
    }
    expect((await applicant.put('/api/admin/settings/expiry', { reminder_days: [1] })).status).toBe(403);
    expect((await applicant.post('/api/admin/officers', { user_id: applicant.user.id, level: 4 })).status).toBe(403);

    // Officer (level 2): can review, statistics and register; cannot manage staff, settings or audit.
    expect((await officer.get('/api/admin/applications')).status).toBe(200);
    expect((await officer.get('/api/admin/stats')).status).toBe(200);
    expect((await officer.get('/api/admin/register')).status).toBe(200);
    expect((await officer.get('/api/admin/officers')).status).toBe(403);
    expect((await officer.post('/api/admin/officers', { user_id: applicant.user.id, level: 2 })).status).toBe(403);
    expect((await officer.get('/api/admin/settings')).status).toBe(403);
    expect((await officer.put('/api/admin/settings/services', { services: [] })).status).toBe(403);
    expect((await officer.put('/api/admin/settings/expiry', { reminder_days: [1] })).status).toBe(403);
    expect((await officer.put('/api/admin/settings/role-mappings', { mappings: [] })).status).toBe(403);
    expect((await officer.get('/api/admin/audit')).status).toBe(403);

    // Senior officer (level 3): can manage officers and read the audit log; still no settings.
    expect((await senior.get('/api/admin/officers')).status).toBe(200);
    expect((await senior.get('/api/admin/audit')).status).toBe(200);
    expect((await senior.get('/api/admin/settings')).status).toBe(403);
    expect((await senior.put('/api/admin/settings/services', { services: originalServices ?? [] })).status).toBe(403);
    expect((await senior.put('/api/admin/settings/expiry', { reminder_days: [1] })).status).toBe(403);
    expect((await senior.put('/api/admin/settings/role-mappings', { mappings: [] })).status).toBe(403);
  });

  it('does not accept a request that changes state without a CSRF token', async () => {
    const officerNoCsrf = await officer.request('POST', '/api/admin/applications/whatever/review', undefined, { csrf: false });
    expect(officerNoCsrf.status).toBe(403);
    expect(officerNoCsrf.data.error.code).toBe('csrf_failed');
    const kingNoCsrf = await king.request('PUT', '/api/admin/settings/expiry', { reminder_days: [1] }, { csrf: false });
    expect(kingNoCsrf.status).toBe(403);
  });
});

describe('admin settings and configurable policy', () => {
  it('reads defaults and rejects invalid service definitions', async () => {
    const settings = await king.get('/api/admin/settings');
    expect(settings.status).toBe(200);
    originalServices = settings.data.services;
    originalExpiry = settings.data.expiry;
    expect(originalServices.length).toBe(21);
    expect(originalExpiry.reminder_days).toEqual([7, 2]);
    expect(settings.data.role_mappings.length).toBe(7);
    expect(settings.data.role_mappings.find((m: any) => m.key === 'citizen').role_id).toBe(ROLE_IDS.citizen);

    const duplicate = await king.put('/api/admin/settings/services', { services: [originalServices[0], originalServices[0]] });
    expect(duplicate.status).toBe(400);
    expect(duplicate.data.error.code).toBe('validation_failed');

    const badSelect = await king.put('/api/admin/settings/services', {
      services: originalServices.map((s) => (s.code === 'visa_visitor' ? { ...s, questions: [...s.questions, { key: 'choice_q', label: 'Choice', type: 'select', required: false }] } : s)),
    });
    expect(badSelect.status).toBe(400);

    const badVisa = await king.put('/api/admin/settings/services', {
      services: originalServices.map((s) => (s.code === 'visa_visitor' ? { ...s, validity_days: null } : s)),
    });
    expect(badVisa.status).toBe(400);

    const badExpiry = await king.put('/api/admin/settings/expiry', { ...originalExpiry, reminder_days: [] });
    expect(badExpiry.status).toBe(400);
    const badRole = await king.put('/api/admin/settings/role-mappings', { mappings: [{ key: 'citizen', role_id: 'not-a-number' }] });
    expect(badRole.status).toBe(400);
  });

  it('applies admin-configured validity, questions and categories; submitted applications keep their snapshot', async () => {
    // Applicant A submits with the default 14-day Visitor Visa.
    const early = await loginAndOnboard('310000000000000001', 'policy_early', 'PolicyEarly');
    const earlyId = await applyFor(early, 'visa_visitor');

    // The King changes policy: Visitor Visa becomes 21 days, a new question is added, the Diplomatic Visa is closed.
    const updatedServices = originalServices.map((s: any) => {
      if (s.code === 'visa_visitor') {
        return {
          ...s,
          validity_days: 21,
          summary: 'Short stay (policy updated)',
          eligibility: ['You plan a short visit to the Kingdom.', 'You have a confirmed place to stay.'],
          questions: [...s.questions, { key: 'travel_notes', label: 'Travel notes', type: 'text', required: false, max_length: 200 }],
        };
      }
      if (s.code === 'visa_diplomatic') return { ...s, active: false };
      return s;
    });
    const save = await king.put('/api/admin/settings/services', { services: updatedServices });
    expect(save.status).toBe(200);
    expect(save.data.services.find((s: any) => s.code === 'visa_visitor').validity_days).toBe(21);

    // Public catalogue reflects the change and hides the closed service.
    const publicConfig = (await (await SELF.fetch(`${APP}/api/public/config`)).json()) as any;
    expect(publicConfig.services.find((s: any) => s.code === 'visa_visitor').validity_days).toBe(21);
    expect(publicConfig.services.some((s: any) => s.code === 'visa_diplomatic')).toBe(false);
    expect(publicConfig.services.find((s: any) => s.code === 'visa_visitor').questions.some((q: any) => q.key === 'travel_notes')).toBe(true);
    const closed = await early.post('/api/me/applications', { service_type: 'visa_diplomatic' });
    expect(closed.status).toBe(400);

    // The earlier submitted application was frozen with the old questions; its detail still shows the snapshot.
    const earlyDetail = await officer.get(`/api/admin/applications/${earlyId}`);
    expect(earlyDetail.data.service.validity_days).toBe(14);
    expect(earlyDetail.data.service.questions.some((q: any) => q.key === 'travel_notes')).toBe(false);

    // Approval of the old application uses its snapshot: 14 days.
    const earlyApproval = await decide(officer, earlyId, 'approve', 'Approved under the old policy.');
    expect(earlyApproval.status).toBe(200);
    const earlyVisa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(early.user.id).first<any>();
    expect(Math.round((new Date(earlyVisa.expires_at).getTime() - new Date(earlyVisa.starts_at).getTime()) / 86400000)).toBe(14);

    // A new application uses the new definition: 21 days by default, and asks the new question.
    const late = await loginAndOnboard('310000000000000002', 'policy_late', 'PolicyLate');
    const created = await late.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(created.status).toBe(200);
    expect(created.data.service.summary).toBe('Short stay (policy updated)');
    expect(created.data.service.questions.some((q: any) => q.key === 'travel_notes')).toBe(true);
    // Withdraw the probe draft and submit a fresh application under the new policy.
    expect((await late.post(`/api/applications/${created.data.application.id}/withdraw`)).status).toBe(200);
    const lateId = await applyFor(late, 'visa_visitor', { travel_notes: 'Arriving by sea' });
    const lateApproval = await decide(officer, lateId, 'approve', 'Approved under the new policy.');
    expect(lateApproval.status).toBe(200);
    const lateVisa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(late.user.id).first<any>();
    expect(Math.round((new Date(lateVisa.expires_at).getTime() - new Date(lateVisa.starts_at).getTime()) / 86400000)).toBe(21);

    // Restore the original configuration.
    const restore = await king.put('/api/admin/settings/services', { services: originalServices });
    expect(restore.status).toBe(200);

    const audit = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'settings.services_updated'`).first<{ c: number }>();
    expect(audit?.c).toBeGreaterThanOrEqual(1);
  });

  it('stores configurable expiry settings', async () => {
    const expiry = { reminder_days: [10, 3, 1], sync_max_attempts: 4, sync_retry_seconds: 120, dm_max_attempts: 2, info_request_days: 5 };
    const saved = await king.put('/api/admin/settings/expiry', expiry);
    expect(saved.status).toBe(200);
    expect(saved.data.expiry).toEqual(expiry);
    const settings = await king.get('/api/admin/settings');
    expect(settings.data.expiry).toEqual(expiry);
    const restore = await king.put('/api/admin/settings/expiry', originalExpiry);
    expect(restore.status).toBe(200);
    const audit = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'settings.expiry_updated'`).first<{ c: number }>();
    expect(audit?.c).toBe(2);
  });

  it('stores Discord integration settings in the app without exposing secret values', async () => {
    const initial = await king.get('/api/admin/settings');
    expect(initial.status).toBe(200);
    // Environment values are the fallback while nothing is saved in the app.
    expect(initial.data.integrations.discord_ready).toBe(true);
    expect(initial.data.integrations.fields.discord_client_id.source).toBe('environment');
    expect(initial.data.integrations.fields.discord_client_secret.source).toBe('environment');
    expect(JSON.stringify(initial.data.integrations)).not.toContain('test-client-secret');
    expect(JSON.stringify(initial.data.integrations)).not.toContain('test-bot-token');

    // Only the King can change integration settings.
    expect((await officer.put('/api/admin/settings/integrations', { discord_guild_id: '222222222222222222' })).status).toBe(403);
    expect((await senior.put('/api/admin/settings/integrations', { discord_guild_id: '222222222222222222' })).status).toBe(403);

    // Values saved in the app take priority over environment values.
    const saved = await king.put('/api/admin/settings/integrations', {
      discord_guild_id: '222222222222222222',
      discord_client_secret: 'secret-from-settings-123',
    });
    expect(saved.status).toBe(200);
    expect(saved.data.integrations.fields.discord_guild_id.source).toBe('settings');
    expect(saved.data.integrations.fields.discord_guild_id.value).toBe('222222222222222222');
    expect(saved.data.integrations.fields.discord_client_secret.stored).toBe(true);
    expect(saved.data.integrations.fields.discord_client_secret.source).toBe('settings');
    const savedText = JSON.stringify(saved.data);
    expect(savedText).not.toContain('secret-from-settings-123');
    expect(savedText).not.toContain('test-client-secret');

    // An invalid server ID is rejected.
    const invalid = await king.put('/api/admin/settings/integrations', { discord_guild_id: 'not-a-number' });
    expect(invalid.status).toBe(400);

    // Clearing saved values restores the environment fallback.
    const cleared = await king.put('/api/admin/settings/integrations', { discord_guild_id: '', discord_client_secret: null });
    expect(cleared.status).toBe(200);
    expect(cleared.data.integrations.fields.discord_guild_id.source).toBe('environment');
    expect(cleared.data.integrations.fields.discord_guild_id.value).toBe('111111111111111111');
    expect(cleared.data.integrations.fields.discord_client_secret.stored).toBe(false);
    expect(cleared.data.integrations.fields.discord_client_secret.source).toBe('environment');

    // The audit log records the change, but never a secret value.
    const audit = await env.DB.prepare(`SELECT * FROM audit_logs WHERE action = 'settings.integrations_updated' ORDER BY created_at ASC`).all<any>();
    expect(audit.results?.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(audit.results)).not.toContain('secret-from-settings-123');
  });
});

describe('officer management and permission levels', () => {
  it('lets senior officers promote applicants to level 2/3 and the King manage level 4', async () => {
    const staff = await loginAndOnboard('310000000000000010', 'staff_user', 'StaffUser');

    const promote = await senior.post('/api/admin/officers', { user_id: staff.user.id, level: 2, title: 'Immigration Officer' });
    expect(promote.status).toBe(200);
    expect(promote.data.user.role_level).toBe(2);
    expect(promote.data.discord_sync.status).toBe('done');
    expect((await adminState()).members[staff.user.discord_user_id]).toEqual([ROLE_IDS.immigration_officer]);
    const officerRow = await env.DB.prepare(`SELECT * FROM officers WHERE user_id = ?`).bind(staff.user.id).first<any>();
    expect(officerRow.active).toBe(1);
    expect(officerRow.title).toBe('Immigration Officer');

    // Senior officers cannot grant level 4 or touch a level 4 account.
    expect((await senior.post('/api/admin/officers', { user_id: staff.user.id, level: 4 })).status).toBe(403);
    expect((await senior.post('/api/admin/officers', { user_id: king.user.id, level: 1 })).status).toBe(403);
    // Level 2 officers cannot manage staff at all.
    expect((await officer.post('/api/admin/officers', { user_id: staff.user.id, level: 3 })).status).toBe(403);
    // Nobody can change their own level (prevents lock-out).
    expect((await king.post('/api/admin/officers', { user_id: king.user.id, level: 1 })).status).toBe(403);
    expect((await senior.post('/api/admin/officers', { user_id: senior.user.id, level: 2 })).status).toBe(403);
    // Same level is a no-op error, not a silent success.
    expect((await senior.post('/api/admin/officers', { user_id: staff.user.id, level: 2 })).status).toBe(400);

    // Senior officers can move staff between levels 2 and 3.
    const raise = await senior.post('/api/admin/officers', { user_id: staff.user.id, level: 3 });
    expect(raise.status).toBe(200);
    expect(raise.data.user.role_level).toBe(3);

    // Only the King can create (and demote) another level 4 account.
    const second = await loginAndOnboard('310000000000000011', 'second_king', 'SecondKing');
    expect((await senior.post('/api/admin/officers', { user_id: second.user.id, level: 4 })).status).toBe(403);
    const makeKing = await king.post('/api/admin/officers', { user_id: second.user.id, level: 4 });
    expect(makeKing.status).toBe(200);
    expect(makeKing.data.user.role_level).toBe(4);
    expect((await adminState()).members[second.user.discord_user_id]).toContain(ROLE_IDS.immigration_officer);
    expect((await senior.post('/api/admin/officers', { user_id: second.user.id, level: 1 })).status).toBe(403);
    const demoteSecond = await king.post('/api/admin/officers', { user_id: second.user.id, level: 1 });
    expect(demoteSecond.status).toBe(200);
    expect((await adminState()).members[second.user.discord_user_id]).not.toContain(ROLE_IDS.immigration_officer);

    const changes = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'officer.level_changed' AND entity_id = ?`).bind(staff.user.id).first<{ c: number }>();
    expect(changes?.c).toBe(2);
  });
});

describe('application management, register, statistics and audit', () => {
  const alphaDiscord = '310000000000000021';
  const betaDiscord = '310000000000000022';
  let alphaAppId: string;
  let betaAppId: string;
  let gammaAppId: string;
  let gammaUser: Client;
  let historyUser: Client;

  it('searches, filters, sorts and paginates applications, and marks who may decide', async () => {
    const alpha = await loginAndOnboard(alphaDiscord, 'search_alpha_user', 'SearchAlpha', 'Alpha Person');
    const beta = await loginAndOnboard(betaDiscord, 'search_beta_user', 'SearchBeta', 'Beta Person');
    gammaUser = await loginAndOnboard('310000000000000023', 'search_gamma_user', 'SearchGamma', 'Gamma Person');
    alphaAppId = await applyFor(alpha, 'visa_visitor');
    betaAppId = await applyFor(beta, 'visa_business');
    gammaAppId = await applyFor(gammaUser, 'citizenship_naturalisation');
    expect((await decide(officer, betaAppId, 'reject', 'Business purpose not documented.')).status).toBe(200);

    const byMinecraft = await officer.get('/api/admin/applications?search=SearchAlpha');
    expect(byMinecraft.data.items.length).toBe(1);
    expect(byMinecraft.data.items[0].id).toBe(alphaAppId);
    expect(byMinecraft.data.items[0].applicant.minecraft_username).toBe('SearchAlpha');
    expect(byMinecraft.data.items[0].applicant.discord_user_id).toBe(alphaDiscord);

    const byDiscordId = await officer.get(`/api/admin/applications?search=${alphaDiscord}`);
    expect(byDiscordId.data.items.map((i: any) => i.id)).toEqual([alphaAppId]);
    const byDiscordName = await officer.get('/api/admin/applications?search=search_beta_user');
    expect(byDiscordName.data.items.map((i: any) => i.id)).toEqual([betaAppId]);
    const byReference = await officer.get(`/api/admin/applications?search=${byMinecraft.data.items[0].reference}`);
    expect(byReference.data.items.map((i: any) => i.id)).toEqual([alphaAppId]);

    // SQL wildcards in the search box are treated as literal characters.
    const wildcard = await officer.get('/api/admin/applications?search=%25');
    expect(wildcard.data.items.length).toBe(0);
    const wildcardMid = await officer.get('/api/admin/applications?search=%25Alpha');
    expect(wildcardMid.data.items.length).toBe(0);
    // "_" is a literal underscore, not a single-character wildcard: "_earchAlpha" must not match "SearchAlpha".
    const underscore = await officer.get('/api/admin/applications?search=_earchAlpha');
    expect(underscore.data.items.length).toBe(0);
    const underscoreMid = await officer.get('/api/admin/applications?search=Search_Alph%25');
    expect(underscoreMid.data.items.length).toBe(0);
    const literalUnderscore = await officer.get('/api/admin/applications?search=search_alpha_user');
    expect(literalUnderscore.data.items.map((i: any) => i.id)).toEqual([alphaAppId]);

    const byType = await officer.get('/api/admin/applications?type=visa_business&limit=100');
    expect(byType.data.items.length).toBeGreaterThanOrEqual(1);
    expect(byType.data.items.every((i: any) => i.service_type === 'visa_business')).toBe(true);
    const byStatus = await officer.get('/api/admin/applications?status=rejected&limit=100');
    expect(byStatus.data.items.some((i: any) => i.id === betaAppId)).toBe(true);
    expect(byStatus.data.items.every((i: any) => i.status === 'rejected')).toBe(true);
    const drafts = await officer.get('/api/admin/applications?status=draft');
    expect(drafts.data.items.length).toBe(0);
    const noMatch = await officer.get('/api/admin/applications?search=NoSuchPersonAtAll');
    expect(noMatch.data.items.length).toBe(0);

    // Items that were never submitted (withdrawn drafts) fall back to their creation time.
    const sortKey = (i: any) => new Date(i.submitted_at ?? i.created_at).getTime();
    const asc = await officer.get('/api/admin/applications?sort=submitted_asc&limit=100');
    const ascTimes = asc.data.items.map(sortKey);
    expect([...ascTimes].sort((a, b) => a - b)).toEqual(ascTimes);
    const desc = await officer.get('/api/admin/applications?sort=submitted_desc&limit=100');
    const descTimes = desc.data.items.map(sortKey);
    expect([...descTimes].sort((a, b) => b - a)).toEqual(descTimes);
    expect(desc.data.items[0].id).toBe(asc.data.items[asc.data.items.length - 1].id);

    const page1 = await officer.get('/api/admin/applications?limit=2&page=1&sort=submitted_asc');
    expect(page1.data.items.length).toBe(2);
    expect(page1.data.total).toBeGreaterThanOrEqual(3);
    expect(page1.data.pages).toBe(Math.ceil(page1.data.total / 2));
    const page2 = await officer.get('/api/admin/applications?limit=2&page=2&sort=submitted_asc');
    expect(page2.data.items[0].id).not.toBe(page1.data.items[0].id);

    // Sensitive applications are flagged and cannot be decided by a level 2 officer.
    const officerGamma = officer.get(`/api/admin/applications?search=SearchGamma`);
    const gammaItem = (await officerGamma).data.items.find((i: any) => i.id === gammaAppId);
    expect(gammaItem.sensitive).toBe(true);
    expect(gammaItem.min_reviewer_level).toBe(3);
    expect(gammaItem.decidable).toBe(false);
    const seniorGamma = await senior.get(`/api/admin/applications?search=SearchGamma`);
    const gammaSenior = seniorGamma.data.items.find((i: any) => i.id === gammaAppId);
    expect(gammaSenior.decidable).toBe(true);
    const alphaItem = byMinecraft.data.items[0];
    expect(alphaItem.sensitive).toBe(false);
    expect(alphaItem.decidable).toBe(true);
  });

  it('shows the full immigration register with history, and keeps superseded records', async () => {
    historyUser = await loginAndOnboard('310000000000000030', 'history_user', 'HistoryUser', 'History Person');
    const visitorApp = await applyFor(historyUser, 'visa_visitor');
    expect((await decide(officer, visitorApp, 'approve', 'Visitor approved.')).status).toBe(200);
    const permitApp = await applyFor(historyUser, 'work_permit');
    expect((await decide(officer, permitApp, 'approve', 'Work permit approved.')).status).toBe(200);

    const list = await officer.get('/api/admin/register?search=HistoryUser');
    expect(list.status).toBe(200);
    expect(list.data.items.length).toBe(1);
    const item = list.data.items[0];
    expect(item.internal_id).toMatch(/^KOE-\d{4}-\d{6}$/);
    expect(item.discord_user_id).toBe('310000000000000030');
    expect(item.minecraft_username).toBe('HistoryUser');
    expect(item.current_visa_name).toBe('Work Permit');
    expect(item.current_visa_type).toBe('work_permit');
    expect(item.current_visa_expires_at).toBeTruthy();
    expect(item.discord_sync_status).toBe('synced');
    expect(item.citizenship_status).toBe('none');
    expect(item.residency_status).toBe('none');

    const detail = await officer.get(`/api/admin/register/${historyUser.user.id}`);
    expect(detail.status).toBe(200);
    const reg = detail.data.register;
    expect(reg.user.discord_user_id).toBe('310000000000000030');
    expect(reg.visas.length).toBe(2);
    expect(reg.visas.filter((v: any) => v.status === 'superseded').length).toBe(1);
    expect(reg.visas.filter((v: any) => v.status === 'active').length).toBe(1);
    expect(reg.permits.length).toBe(1);
    expect(reg.permits[0].status).toBe('active');
    expect(reg.documents.length).toBe(2);
    expect(reg.applications.length).toBe(2);
    expect(reg.syncJobs.length).toBeGreaterThanOrEqual(2);
    expect(reg.service_names.visa_visitor).toBe('Visitor Visa');
    expect(reg.record.internal_id).toBe(item.internal_id);

    // The register is not available to applicants and unknown users return 404.
    expect((await historyUser.get(`/api/admin/register/${historyUser.user.id}`)).status).toBe(403);
    expect((await officer.get('/api/admin/register/does-not-exist')).status).toBe(404);
  });

  it('aggregates statistics for officials without leaking private applicant data', async () => {
    // Approve the naturalisation application so the statistics contain a citizen.
    const gammaApproval = await decide(senior, gammaAppId, 'approve', 'Naturalisation approved.');
    expect(gammaApproval.status).toBe(200);

    const res = await officer.get('/api/admin/stats');
    expect(res.status).toBe(200);
    const stats = res.data;
    expect(typeof stats.totals.citizens).toBe('number');
    expect(stats.totals.citizens).toBeGreaterThanOrEqual(1);
    expect(stats.totals.permanent_residents).toBeGreaterThanOrEqual(0);
    expect(stats.totals.active_visa_holders).toBeGreaterThanOrEqual(2);
    expect(stats.totals.approved_applications).toBeGreaterThanOrEqual(4);
    expect(stats.totals.rejected_applications).toBeGreaterThanOrEqual(1);
    expect(stats.totals.awaiting_review).toBeGreaterThanOrEqual(1);
    expect(stats.totals.expired_visas).toBe(0);
    expect(stats.totals.valid_documents).toBeGreaterThanOrEqual(4);

    // Cross-check with direct counts.
    const dbCitizens = await env.DB.prepare(`SELECT COUNT(*) AS c FROM immigration_records WHERE citizenship_status = 'citizen'`).first<{ c: number }>();
    expect(stats.totals.citizens).toBe(dbCitizens?.c);
    const dbAwaiting = await env.DB.prepare(`SELECT COUNT(*) AS c FROM applications WHERE status IN ('submitted','under_review','additional_info_required')`).first<{ c: number }>();
    expect(stats.totals.awaiting_review).toBe(dbAwaiting?.c);

    const naturalisation = stats.by_category.find((row: any) => row.service_type === 'citizenship_naturalisation');
    expect(naturalisation.approved).toBe(1);
    expect(naturalisation.pending).toBe(0);
    expect(stats.by_status.some((row: any) => row.status === 'rejected' && row.count >= 1)).toBe(true);
    expect(stats.by_status.some((row: any) => row.status === 'draft')).toBe(false);
    expect(stats.citizenship_by_route.some((row: any) => row.citizenship_route === 'citizenship_naturalisation' && row.count === 1)).toBe(true);

    expect(stats.trends.length).toBe(12);
    const currentMonth = new Date().toISOString().slice(0, 7);
    const thisMonth = stats.trends[stats.trends.length - 1];
    expect(thisMonth.month).toBe(currentMonth);
    expect(thisMonth.submitted).toBeGreaterThanOrEqual(1);
    expect(thisMonth.approved).toBeGreaterThanOrEqual(1);
    expect(thisMonth.rejected).toBeGreaterThanOrEqual(1);
    expect(stats.trends[0].month < currentMonth).toBe(true);

    // No private applicant data in the statistics payload.
    const text = JSON.stringify(stats);
    for (const needle of ['SearchAlpha', 'SearchBeta', 'SearchGamma', 'HistoryUser', alphaDiscord, 'search_alpha_user', '@']) {
      expect(text).not.toContain(needle);
    }
  });

  it('re-syncs Discord roles for everyone when role mappings change', async () => {
    const applicant = await loginAndOnboard('310000000000000040', 'mapping_user', 'MappingUser');
    const id = await applyFor(applicant, 'visa_visitor');
    expect((await decide(officer, id, 'approve', 'Approved.', { validity_days: 14 })).status).toBe(200);
    expect((await adminState()).members[applicant.user.discord_user_id]).toEqual([ROLE_IDS.visitor]);

    const newVisitorRole = '700000000000000099';
    const res = await king.put('/api/admin/settings/role-mappings', {
      mappings: [
        { key: 'citizen', role_id: ROLE_IDS.citizen },
        { key: 'permanent_resident', role_id: ROLE_IDS.permanent_resident },
        { key: 'visitor', role_id: newVisitorRole },
        { key: 'business_visitor', role_id: ROLE_IDS.business_visitor },
        { key: 'diplomat', role_id: ROLE_IDS.diplomat },
        { key: 'authorised_worker', role_id: ROLE_IDS.authorised_worker },
        { key: 'immigration_officer', role_id: ROLE_IDS.immigration_officer },
      ],
      resync: true,
    });
    expect(res.status).toBe(200);
    expect(res.data.resync.queued).toBeGreaterThanOrEqual(1);
    const state = await adminState();
    expect(state.members[applicant.user.discord_user_id]).toEqual([newVisitorRole]);
    expect(state.members[applicant.user.discord_user_id]).not.toContain(ROLE_IDS.visitor);

    // Restore the shared test role mappings.
    await configureRoleMappings(king);
  });

  it('records decisions, settings changes, role changes and retries in the audit log', async () => {
    const res = await senior.get('/api/admin/audit?limit=200');
    expect(res.status).toBe(200);
    const actions = res.data.items.map((i: any) => i.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'application.submitted',
        'application.approved',
        'application.rejected',
        'officer.level_changed',
        'settings.services_updated',
        'settings.expiry_updated',
        'settings.role_mappings_updated',
        'discord.role.added',
        'auth.login',
      ]),
    );
    const approved = res.data.items.find((i: any) => i.action === 'application.approved' && i.entity_id === gammaAppId);
    expect(approved).toBeTruthy();
    expect(approved.actor_user_id).toBe(senior.user.id);
    expect(approved.actor_discord_id).toBe('240000000000000002');
    expect(approved.details.reference).toMatch(/^APP-\d{6}$/);
    const rejected = res.data.items.find((i: any) => i.action === 'application.rejected' && i.entity_id === betaAppId);
    expect(rejected.actor_user_id).toBe(officer.user.id);
    expect(rejected.details.reason).toBe('Business purpose not documented.');
    const sorted = res.data.items.map((i: any) => i.created_at);
    expect([...sorted].sort((a, b) => (a < b ? 1 : -1))).toEqual(sorted);
    expect((await officer.get('/api/admin/audit')).status).toBe(403);
  });
});

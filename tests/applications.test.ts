import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  APP,
  type Client,
  adminReset,
  answersFor,
  applyFor,
  configureRoleMappings,
  createOfficer,
  decide,
  getService,
  login,
  loginAndOnboard,
  loginKing,
  makePdfBytes,
} from './helpers';

let king: Client;
let officer: Client;
let senior: Client;

beforeAll(async () => {
  await adminReset();
  king = await loginKing();
  await configureRoleMappings(king);
  officer = await createOfficer(king, 2, '200000000000000001', 'officer_one', 'OfficerOne');
  senior = await createOfficer(king, 3, '200000000000000002', 'senior_one', 'SeniorOne');
});

describe('applications: drafts, submission, review, decisions', () => {
  it('requires onboarding before an application can be started', async () => {
    const fresh = await login('300000000000000001', 'no_onboarding');
    const res = await fresh.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(res.status).toBe(409);
    expect(res.data.error.code).toBe('onboarding_required');
  });

  it('saves drafts partially, continues them, and shows them on the dashboard', async () => {
    const applicant = await loginAndOnboard('300000000000000002', 'drafter', 'DraftPlayer', 'Draft Person');
    const created = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(created.status).toBe(200);
    const id = created.data.application.id;
    expect(created.data.application.reference).toMatch(/^APP-\d{6}$/);
    expect(created.data.application.status).toBe('draft');
    expect(created.data.permissions.can_edit).toBe(true);
    // Auto-filled questions from the account and profile.
    const prefilled = Object.fromEntries(created.data.answers.map((a: any) => [a.question_key, a.value]));
    expect(prefilled.minecraft_username).toBe('DraftPlayer');
    expect(prefilled.discord_account).toBe('@drafter');

    // Partial save is allowed for drafts.
    const saved = await applicant.put(`/api/applications/${id}/answers`, {
      answers: [
        { question_key: 'purpose_of_visit', value: 'Visiting friends in the capital' },
        { question_key: 'unknown_question', value: 'x' },
      ],
    });
    expect(saved.status).toBe(400);
    expect(saved.data.error.code).toBe('unknown_question');

    const partial = await applicant.put(`/api/applications/${id}/answers`, {
      answers: [{ question_key: 'purpose_of_visit', value: 'Visiting friends in the capital' }],
    });
    expect(partial.status).toBe(200);
    const answers = Object.fromEntries(partial.data.answers.map((a: any) => [a.question_key, a.value]));
    expect(answers.purpose_of_visit).toBe('Visiting friends in the capital');

    const dashboard = await applicant.get('/api/me/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.data.profile.minecraft_username).toBe('DraftPlayer');
    expect(dashboard.data.applications.some((a: any) => a.id === id && a.status === 'draft')).toBe(true);
    expect(dashboard.data.record.internal_id).toMatch(/^KOE-\d{4}-\d{6}$/);

    // A second open application for the same service is blocked.
    const duplicate = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.data.error.code).toBe('open_application_exists');

    // Invalid answer values are rejected.
    const badDate = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'intended_arrival_date', value: 'tomorrow' }] });
    expect(badDate.status).toBe(400);
    expect(badDate.data.error.code).toBe('invalid_date');
  });

  it('refuses to submit with missing required answers, then submits and locks editing', async () => {
    const applicant = await loginAndOnboard('300000000000000003', 'submitter', 'SubmitPlayer');
    const service = await getService('visa_visitor');
    const created = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    const id = created.data.application.id;

    const missing = await applicant.post(`/api/applications/${id}/submit`);
    expect(missing.status).toBe(400);
    expect(missing.data.error.code).toBe('missing_required_answers');
    expect(missing.data.error.details.length).toBeGreaterThan(2);

    // Fill all answers, but leave the declaration unchecked: still blocked.
    const answers = answersFor(service, { declaration: 'false' });
    await applicant.put(`/api/applications/${id}/answers`, { answers });
    const stillMissing = await applicant.post(`/api/applications/${id}/submit`);
    expect(stillMissing.status).toBe(400);

    await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'declaration', value: 'true' }] });
    const submitted = await applicant.post(`/api/applications/${id}/submit`);
    expect(submitted.status).toBe(200);
    expect(submitted.data.application.status).toBe('submitted');
    expect(submitted.data.application.submitted_at).toBeTruthy();
    expect(submitted.data.permissions.can_edit).toBe(false);
    expect(submitted.data.permissions.can_withdraw).toBe(true);
    expect(submitted.data.events.map((e: any) => e.event_type)).toContain('submitted');

    // Locked after submission.
    const edit = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'purpose_of_visit', value: 'changed' }] });
    expect(edit.status).toBe(409);
    const resubmit = await applicant.post(`/api/applications/${id}/submit`);
    expect(resubmit.status).toBe(409);

    // Notification and Discord DM were created.
    const notes = await env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? AND kind = 'submitted'`).bind(applicant.user.id).all<any>();
    expect(notes.results?.length).toBe(1);
    const dashboard = await applicant.get('/api/me/dashboard');
    expect(dashboard.data.notifications.some((n: any) => n.kind === 'submitted')).toBe(true);
    expect(dashboard.data.latest_sync === null || typeof dashboard.data.latest_sync === 'object').toBe(true);

    // The audit log recorded the submission.
    const audit = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'application.submitted' AND entity_id = ?`).bind(id).first<{ c: number }>();
    expect(audit?.c).toBe(1);
  });

  it('blocks access to another applicant\'s data (horizontal access control)', async () => {
    const alice = await loginAndOnboard('300000000000000010', 'alice_private', 'AlicePrivate');
    const mallory = await loginAndOnboard('300000000000000011', 'mallory_private', 'MalloryPrivate');
    const id = await applyFor(alice, 'visa_visitor');

    // Mallory cannot read, edit, withdraw, submit or see Alice's application.
    expect((await mallory.get(`/api/applications/${id}`)).status).toBe(404);
    expect((await mallory.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'purpose_of_visit', value: 'hacked' }] })).status).toBe(404);
    expect((await mallory.post(`/api/applications/${id}/withdraw`)).status).toBe(404);
    expect((await mallory.post(`/api/applications/${id}/submit`)).status).toBe(404);
    const list = await mallory.get('/api/me/applications');
    expect(list.data.applications.length).toBe(0);
    const dashboard = await mallory.get('/api/me/dashboard');
    expect(dashboard.data.applications.length).toBe(0);
    expect(dashboard.data.notifications.length).toBe(0);

    // Drafts and other applicants' applications do not appear in the officer list either.
    const draftOwner = await loginAndOnboard('300000000000000012', 'draft_owner', 'DraftOwner');
    const draftReal = await draftOwner.post('/api/me/applications', { service_type: 'visa_visitor' });
    const officerList = await officer.get('/api/admin/applications?limit=100');
    expect(officerList.data.items.some((item: any) => item.id === draftReal.data.application.id)).toBe(false);
    expect(officerList.data.items.some((item: any) => item.id === id)).toBe(true);

    // Mallory cannot open the document of Alice either.
    const approved = await decide(officer, id, 'approve', 'Approved for testing.');
    expect(approved.status).toBe(200);
    const documentId = approved.data.decision_result.document_id;
    expect((await mallory.get(`/api/documents/${documentId}/download`)).status).toBe(404);
    expect((await alice.get(`/api/documents/${documentId}/download`)).status).toBe(200);
    expect((await officer.get(`/api/documents/${documentId}/download`)).status).toBe(200);
  });

  it('runs the review workflow: under review, additional information, resubmission, approval', async () => {
    const applicant = await loginAndOnboard('300000000000000020', 'workflow_user', 'WorkflowPlayer');
    const id = await applyFor(applicant, 'visa_business');

    // Officer level 2 starts the review.
    const review = await officer.post(`/api/admin/applications/${id}/review`);
    expect(review.status).toBe(200);
    expect(review.data.application.status).toBe('under_review');
    expect(review.data.application.reviewer_user_id).toBe(officer.user.id);

    // Internal note: visible to officers, hidden from the applicant.
    const note = await officer.post(`/api/admin/applications/${id}/notes`, { body: 'Check the business registration.', internal: true });
    expect(note.status).toBe(200);
    const applicantView = await applicant.get(`/api/applications/${id}`);
    expect(applicantView.data.comments.some((c: any) => c.kind === 'internal_note')).toBe(false);

    // Request additional information.
    const info = await officer.post(`/api/admin/applications/${id}/request-info`, { message: 'Please describe your business activity in more detail.' });
    expect(info.status).toBe(200);
    expect(info.data.application.status).toBe('additional_info_required');

    const applicantAfterInfo = await applicant.get(`/api/applications/${id}`);
    expect(applicantAfterInfo.data.application.status).toBe('additional_info_required');
    expect(applicantAfterInfo.data.permissions.can_edit).toBe(true);
    expect(applicantAfterInfo.data.comments.some((c: any) => c.kind === 'info_request' && c.body.includes('more detail'))).toBe(true);
    expect(applicantAfterInfo.data.events.some((e: any) => e.event_type === 'info_requested')).toBe(true);
    const infoNotification = await env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? AND kind = 'additional_info_required'`).bind(applicant.user.id).first<any>();
    expect(infoNotification).toBeTruthy();

    // Officer message to the applicant.
    const message = await officer.post(`/api/admin/applications/${id}/notes`, { body: 'Thank you for your patience.', internal: false });
    expect(message.status).toBe(200);
    const withMessage = await applicant.get(`/api/applications/${id}`);
    expect(withMessage.data.comments.some((c: any) => c.kind === 'message' && c.body === 'Thank you for your patience.')).toBe(true);

    // Applicant cannot decide or review. Even officers cannot decide someone else's sensitive application at level 2.
    expect((await applicant.post(`/api/admin/applications/${id}/decision`, { decision: 'approve', reason: 'self' })).status).toBe(403);
    expect((await officer.post(`/api/admin/applications/${id}/review`)).status).toBe(409);

    // Applicant adds information and resubmits.
    const update = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'business_activity', value: 'Import and export of spices, registered with the Kingdom chamber.' }] });
    expect(update.status).toBe(200);
    const resubmitted = await applicant.post(`/api/applications/${id}/submit`);
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.data.application.status).toBe('submitted');
    expect(resubmitted.data.events.some((e: any) => e.event_type === 'info_submitted')).toBe(true);

    // Approve with default validity (30 days for a Business Visa).
    const approved = await decide(officer, id, 'approve', 'Business purpose confirmed.', {});
    expect(approved.status).toBe(200);
    expect(approved.data.application.status).toBe('approved');
    expect(approved.data.application.decided_by).toBe(officer.user.id);
    expect(approved.data.application.decision_reason).toBe('Business purpose confirmed.');
    expect(approved.data.decision_result.document_id).toBeTruthy();
    expect(approved.data.decision_result.discord_sync.status).toBe('done');
    const adminDetail = await officer.get(`/api/admin/applications/${id}`);
    expect(adminDetail.data.sync_state.discord_sync_status).toBe('synced');
    expect(adminDetail.data.sync_state.discord_sync_error).toBeNull();

    const visa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(visa.status).toBe('active');
    expect(visa.visa_type).toBe('visa_business');
    expect(visa.visa_number).toMatch(/^VISA-\d{4}-\d{6}$/);
    const days = (new Date(visa.expires_at).getTime() - new Date(visa.starts_at).getTime()) / 86400000;
    expect(Math.round(days)).toBe(30);
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.current_visa_id).toBe(visa.id);
    expect(record.citizenship_status).toBe('none');

    // Approval can only happen once.
    const twice = await decide(officer, id, 'approve', 'Again.');
    expect(twice.status).toBe(409);

    // The applicant was notified and sees the visa on the dashboard.
    const dashboard = await applicant.get('/api/me/dashboard');
    expect(dashboard.data.current_visa.visa_number).toBe(visa.visa_number);
    expect(dashboard.data.notifications.some((n: any) => n.kind === 'approved')).toBe(true);
    expect(dashboard.data.documents.some((d: any) => d.status === 'valid')).toBe(true);
  });

  it('rejects an application with a recorded reason', async () => {
    const applicant = await loginAndOnboard('300000000000000030', 'rejected_user', 'RejectedPlayer');
    const id = await applyFor(applicant, 'visa_visitor');
    const rejected = await decide(officer, id, 'reject', 'The purpose of the visit was not clear.');
    expect(rejected.status).toBe(200);
    expect(rejected.data.application.status).toBe('rejected');
    expect(rejected.data.decision_result.document_id).toBeNull();

    const view = await applicant.get(`/api/applications/${id}`);
    expect(view.data.application.status).toBe('rejected');
    expect(view.data.application.decision_reason).toBe('The purpose of the visit was not clear.');
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.current_visa_id).toBeNull();
    const audit = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'application.rejected' AND entity_id = ?`).bind(id).first<{ c: number }>();
    expect(audit?.c).toBe(1);

    // Rejected applications cannot be approved later, and can be applied for again.
    expect((await decide(officer, id, 'approve', 'Changed my mind.')).status).toBe(409);
    const again = await applyFor(applicant, 'visa_visitor');
    expect(again).toBeTruthy();
  });

  it('lets an applicant withdraw an open application', async () => {
    const applicant = await loginAndOnboard('300000000000000040', 'withdraw_user', 'WithdrawPlayer');
    const id = await applyFor(applicant, 'visa_visitor', {}, { submit: false });
    const withdrawn = await applicant.post(`/api/applications/${id}/withdraw`);
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.data.application.status).toBe('withdrawn');
    expect(withdrawn.data.application.withdrawn_at).toBeTruthy();
    expect((await applicant.post(`/api/applications/${id}/submit`)).status).toBe(409);
    // After withdrawal a new application is allowed.
    const fresh = await applyFor(applicant, 'visa_visitor');
    expect(fresh).toBeTruthy();
  });

  it('enforces min_reviewer_level on sensitive services (level 2 cannot decide, level 3 can)', async () => {
    const applicant = await loginAndOnboard('300000000000000050', 'citizen_user', 'CitizenPlayer');
    const id = await applyFor(applicant, 'citizenship_naturalisation');
    expect((await officer.post(`/api/admin/applications/${id}/review`)).status).toBe(403);
    expect((await decide(officer, id, 'approve', 'Approved by a junior officer.')).status).toBe(403);
    expect((await officer.post(`/api/admin/applications/${id}/request-info`, { message: 'Please add more detail.' })).status).toBe(403);

    expect((await senior.post(`/api/admin/applications/${id}/review`)).status).toBe(200);
    const approved = await decide(senior, id, 'approve', 'Eligibility confirmed by a senior officer.');
    expect(approved.status).toBe(200);
    expect(approved.data.application.status).toBe('approved');
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.citizenship_status).toBe('citizen');
    expect(record.citizenship_route).toBe('citizenship_naturalisation');
    expect(record.citizenship_granted_at).toBeTruthy();

    // A citizen cannot apply for citizenship or visas again.
    const again = await applicant.post('/api/me/applications', { service_type: 'citizenship_standard' });
    expect(again.status).toBe(409);
    const visa = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(visa.status).toBe(400);
  });

  it('prevents officers from deciding their own applications', async () => {
    const own = await applyFor(officer, 'visa_visitor');
    expect((await officer.post(`/api/admin/applications/${own}/review`)).status).toBe(403);
    expect((await officer.post(`/api/admin/applications/${own}/decision`, { decision: 'approve', reason: 'Self approval.' })).status).toBe(403);
    // Another officer can decide it.
    const other = await decide(senior, own, 'approve', 'Reviewed by a different officer.');
    expect(other.status).toBe(200);
  });

  it('validates officer supplied validity periods', async () => {
    const applicant = await loginAndOnboard('300000000000000060', 'validity_user', 'ValidityPlayer');
    const id = await applyFor(applicant, 'visa_visitor');
    const tooLong = await decide(officer, id, 'approve', 'Trying too long.', { validity_days: 400 });
    expect(tooLong.status).toBe(400);
    expect(tooLong.data.error.code).toBe('invalid_validity');
    const notInt = await decide(officer, id, 'approve', 'Not an integer.', { validity_days: 1.5 });
    expect(notInt.status).toBe(400);
    const ok = await decide(officer, id, 'approve', 'Short visit approved.', { validity_days: 10 });
    expect(ok.status).toBe(200);
    const visa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    const days = (new Date(visa.expires_at).getTime() - new Date(visa.starts_at).getTime()) / 86400000;
    expect(Math.round(days)).toBe(10);
  });

  it('creates a linked renewal application and supersedes the old visa on approval', async () => {
    const applicant = await loginAndOnboard('300000000000000070', 'renewal_user', 'RenewalPlayer');
    const firstId = await applyFor(applicant, 'visa_visitor');
    const firstApproval = await decide(officer, firstId, 'approve', 'First visit approved.', { validity_days: 7 });
    expect(firstApproval.status).toBe(200);

    // A new application of the same type is blocked while the visa is active: use a renewal.
    const blocked = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    expect(blocked.status).toBe(409);
    expect(blocked.data.error.code).toBe('renewal_required');

    const summaries = (await applicant.get('/api/me/applications')).data.applications;
    const firstSummary = summaries.find((a: any) => a.id === firstId);
    expect(firstSummary.can_renew).toBe(true);

    // Renewing another user's application is not allowed, and neither is renewing an unapproved one.
    const other = await loginAndOnboard('300000000000000071', 'renewal_other', 'RenewalOther');
    expect((await other.post('/api/me/applications', { service_type: 'visa_visitor', renewal_of_application_id: firstId })).status).toBe(404);
    // Renewing an application of a different service, or one that was rejected, is invalid.
    expect((await applicant.post('/api/me/applications', { service_type: 'work_permit', renewal_of_application_id: firstId })).status).toBe(400);
    const rejectedId = await applyFor(applicant, 'work_permit');
    expect((await decide(officer, rejectedId, 'reject', 'Not eligible for a work permit.')).status).toBe(200);
    const renewRejected = await applicant.post('/api/me/applications', { service_type: 'work_permit', renewal_of_application_id: rejectedId });
    expect(renewRejected.status).toBe(400);
    expect(renewRejected.data.error.code).toBe('invalid_renewal');

    const renewalId = await applyFor(applicant, 'visa_visitor', {}, { renewalOf: firstId });
    const detail = await applicant.get(`/api/applications/${renewalId}`);
    expect(detail.data.application.renewal_of_application_id).toBe(firstId);
    expect(detail.data.renewal_of.reference).toBe(firstSummary.reference);

    const renewalApproval = await decide(officer, renewalId, 'approve', 'Renewal approved.', {});
    expect(renewalApproval.status).toBe(200);

    const visas = (await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ? ORDER BY issued_at ASC`).bind(applicant.user.id).all<any>()).results ?? [];
    expect(visas.length).toBe(2);
    expect(visas[0].status).toBe('superseded');
    expect(visas[1].status).toBe('active');
    expect(visas[0].superseded_by).toBe(visas[1].id);
    expect(visas[1].visa_number).not.toBe(visas[0].visa_number);
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.current_visa_id).toBe(visas[1].id);

    const documents = (await env.DB.prepare(`SELECT * FROM documents WHERE user_id = ? ORDER BY issued_at ASC`).bind(applicant.user.id).all<any>()).results ?? [];
    expect(documents.length).toBe(2);
    expect(documents[0].status).toBe('superseded');
    expect(documents[1].status).toBe('valid');

    // History is preserved: the first application and visa still exist.
    const apps = (await applicant.get('/api/me/applications')).data.applications;
    expect(apps.filter((a: any) => a.status === 'approved').length).toBe(2);
  });

  it('handles uploads safely: type, contents, size and access checks', async () => {
    const applicant = await loginAndOnboard('300000000000000080', 'upload_user', 'UploadPlayer');
    const other = await loginAndOnboard('300000000000000081', 'upload_other', 'UploadOther');
    const draftId = await applyFor(applicant, 'visa_visitor', {}, { submit: false });

    // Valid PDF upload.
    const form = new FormData();
    form.append('file', new File([makePdfBytes('Bank statement')], 'evidence.pdf', { type: 'application/pdf' }));
    const uploaded = await applicant.postForm(`/api/applications/${draftId}/uploads`, form);
    expect(uploaded.status).toBe(200);
    const uploadId = uploaded.data.upload.id;
    expect(uploaded.data.upload.filename).toBe('evidence.pdf');

    // Rejected: wrong declared type.
    const textForm = new FormData();
    textForm.append('file', new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect((await applicant.postForm(`/api/applications/${draftId}/uploads`, textForm)).status).toBe(415);

    // Rejected: declared PDF but contents are HTML/script.
    const fakeForm = new FormData();
    fakeForm.append('file', new File(['<script>alert(1)</script>'], 'fake.pdf', { type: 'application/pdf' }));
    const fake = await applicant.postForm(`/api/applications/${draftId}/uploads`, fakeForm);
    expect(fake.status).toBe(415);
    expect(fake.data.error.code).toBe('unsupported_file_type');

    // Rejected: too large (5 MB + 1 byte).
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set([0x25, 0x50, 0x44, 0x46]);
    const bigForm = new FormData();
    bigForm.append('file', new File([big], 'big.pdf', { type: 'application/pdf' }));
    const tooBig = await applicant.postForm(`/api/applications/${draftId}/uploads`, bigForm);
    expect(tooBig.status).toBe(413);

    // Download: owner and officers only.
    const own = await applicant.get(`/api/uploads/${uploadId}`);
    expect(own.status).toBe(200);
    expect(own.headers.get('Content-Disposition')).toContain('attachment');
    expect(own.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(own.text.startsWith('%PDF')).toBe(true);
    expect((await other.get(`/api/uploads/${uploadId}`)).status).toBe(404);
    expect((await officer.get(`/api/uploads/${uploadId}`)).status).toBe(200);

    const row = await env.DB.prepare(`SELECT * FROM uploads WHERE id = ?`).bind(uploadId).first<any>();
    expect(row.r2_key).toMatch(/^uploads\/[0-9a-f-]{36}\/[0-9a-f]{32}$/);
    expect(row.r2_key).not.toContain('evidence');
    // File bytes are stored in D1 as chunks.
    const chunks = await env.DB.prepare(`SELECT COUNT(*) AS c, SUM(LENGTH(data)) AS total FROM file_chunks WHERE storage_key = ?`).bind(row.r2_key).first<{ c: number; total: number }>();
    expect(chunks?.c).toBe(1);
    expect(chunks?.total).toBe(row.size);

    // A file larger than one chunk (1.5 MB) is split across rows and still downloads intact.
    const large = new Uint8Array(2_200_000);
    large.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const largeForm = new FormData();
    largeForm.append('file', new File([large], 'large.pdf', { type: 'application/pdf' }));
    const largeUpload = await applicant.postForm(`/api/applications/${draftId}/uploads`, largeForm);
    expect(largeUpload.status).toBe(200);
    const largeId = largeUpload.data.upload.id;
    const largeRow = await env.DB.prepare(`SELECT * FROM uploads WHERE id = ?`).bind(largeId).first<any>();
    const largeChunks = await env.DB.prepare(`SELECT COUNT(*) AS c, SUM(LENGTH(data)) AS total FROM file_chunks WHERE storage_key = ?`).bind(largeRow.r2_key).first<{ c: number; total: number }>();
    expect(largeChunks?.c).toBe(2);
    expect(largeChunks?.total).toBe(large.byteLength);
    const largeDownload = await applicant.get(`/api/uploads/${largeId}`);
    expect(largeDownload.status).toBe(200);
    expect(largeDownload.text.startsWith('%PDF-')).toBe(true);
  });

  it('renders dynamic file questions from the configured form and validates the upload reference', async () => {
    const applicant = await loginAndOnboard('300000000000000090', 'fileq_user', 'FileQPlayer');
    // King adds a file question to the Visitor Visa through the settings API.
    const settings = await king.get('/api/admin/settings');
    expect(settings.status).toBe(200);
    const services = settings.data.services.map((s: any) =>
      s.code === 'visa_visitor'
        ? { ...s, questions: [...s.questions, { key: 'supporting_document', label: 'Supporting document', type: 'file', required: false }] }
        : s,
    );
    const saved = await king.put('/api/admin/settings/services', { services });
    expect(saved.status).toBe(200);

    const created = await applicant.post('/api/me/applications', { service_type: 'visa_visitor' });
    const id = created.data.application.id;
    expect(created.data.service.questions.some((q: any) => q.key === 'supporting_document')).toBe(true);

    // A made-up upload id is rejected.
    const bogus = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'supporting_document', value: '00000000-0000-0000-0000-000000000000' }] });
    expect(bogus.status).toBe(400);
    expect(bogus.data.error.code).toBe('invalid_upload');

    // An upload belonging to another application of the same user is rejected too.
    const otherDraftId = await applyFor(applicant, 'work_permit', {}, { submit: false });
    const form = new FormData();
    form.append('file', new File([makePdfBytes('Other application file')], 'other.pdf', { type: 'application/pdf' }));
    const otherUpload = await applicant.postForm(`/api/applications/${otherDraftId}/uploads`, form);
    const crossUse = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'supporting_document', value: otherUpload.data.upload.id }] });
    expect(crossUse.status).toBe(400);

    // Uploading to this application and referencing it works.
    const form2 = new FormData();
    form2.append('file', new File([makePdfBytes('This application file')], 'this.pdf', { type: 'application/pdf' }));
    const upload = await applicant.postForm(`/api/applications/${id}/uploads`, form2);
    const ok = await applicant.put(`/api/applications/${id}/answers`, { answers: [{ question_key: 'supporting_document', value: upload.data.upload.id }] });
    expect(ok.status).toBe(200);
    expect(ok.data.answers.find((a: any) => a.question_key === 'supporting_document').value).toBe(upload.data.upload.id);
  });

  it('handles a general government service: issues its own document and leaves immigration status unchanged', async () => {
    const applicant = await loginAndOnboard('300000000000000098', 'government_user', 'GovernmentPlayer');
    const id = await applyFor(applicant, 'health_card');
    const approved = await decide(officer, id, 'approve', 'Details checked against the register.');
    expect(approved.status).toBe(200);
    expect(approved.data.application.status).toBe('approved');
    expect(approved.data.decision_result.document_id).toBeTruthy();
    expect(approved.data.decision_result.discord_sync).toBeNull();

    const doc = await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`).bind(approved.data.decision_result.document_id).first<any>();
    expect(doc.doc_type).toBe('health_card');
    expect(doc.title).toBe('Kingdom Health Card');
    const payload = JSON.parse(doc.payload);
    expect(payload.issuing_authority).toBe('Ministry of Health');
    const html = await applicant.get(`/api/documents/${doc.id}/download`);
    expect(html.status).toBe(200);
    expect(html.text).toContain('Ministry of Health');
    expect(html.text).not.toContain('Immigration and Citizenship Authority');

    // No visa, permit or residency record is created.
    const visas = await env.DB.prepare(`SELECT COUNT(*) AS c FROM visas WHERE user_id = ?`).bind(applicant.user.id).first<{ c: number }>();
    expect(visas?.c).toBe(0);
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(applicant.user.id).first<any>();
    expect(record.citizenship_status).toBe('none');
    expect(record.residency_status).toBe('none');

    // The document is publicly verifiable.
    const verify = await SELF.fetch(`${APP}/api/verify/${doc.verify_code}`);
    expect(verify.status).toBe(200);
    const verified = (await verify.json()) as any;
    expect(verified.valid).toBe(true);
    expect(verified.title).toBe('Kingdom Health Card');
  });

  it('sets an expiry date on general services with a validity period', async () => {
    const applicant = await loginAndOnboard('300000000000000099', 'trade_user', 'TradePlayer');
    const id = await applyFor(applicant, 'trade_licence');
    const approved = await decide(officer, id, 'approve', 'Trade licence approved.');
    expect(approved.status).toBe(200);
    expect(approved.data.decision_result.discord_sync).toBeNull();
    const doc = await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`).bind(approved.data.decision_result.document_id).first<any>();
    expect(doc.expires_at).toBeTruthy();
    const days = (new Date(doc.expires_at).getTime() - new Date(doc.issued_at).getTime()) / 86400000;
    expect(Math.round(days)).toBe(365);
  });

  it('returns a clear validation error for bad decision payloads', async () => {
    const applicant = await loginAndOnboard('300000000000000095', 'validation_user', 'ValidationPlayer');
    const id = await applyFor(applicant, 'visa_visitor');
    const bad = await officer.post(`/api/admin/applications/${id}/decision`, { decision: 'approve', reason: '' });
    expect(bad.status).toBe(400);
    expect(bad.data.error.code).toBe('validation_failed');
    const badDecision = await officer.post(`/api/admin/applications/${id}/decision`, { decision: 'maybe', reason: 'x' });
    expect(badDecision.status).toBe(400);
    const badNote = await officer.post(`/api/admin/applications/${id}/notes`, { body: '', internal: true });
    expect(badNote.status).toBe(400);
  });
});

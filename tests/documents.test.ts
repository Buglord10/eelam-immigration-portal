import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { runScheduled } from '../worker/expiry';
import {
  APP,
  type Client,
  adminReset,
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

beforeAll(async () => {
  await adminReset();
  king = await loginKing();
  await configureRoleMappings(king);
  officer = await createOfficer(king, 2, '230000000000000001', 'doc_officer', 'DocOfficer');
  senior = await createOfficer(king, 3, '230000000000000002', 'doc_senior', 'DocSenior');
});

async function documentFor(userId: string) {
  return env.DB.prepare(`SELECT * FROM documents WHERE user_id = ? ORDER BY issued_at DESC`).bind(userId).first<any>();
}

describe('official documents, downloads and public verification', () => {
  it('issues a citizenship certificate with flag, emblem, holder, number, QR and escaped input', async () => {
    const applicant = await loginAndOnboard('600000000000000001', 'cert_user', 'CertPlayer', 'Cert Person');
    const id = await applyFor(applicant, 'citizenship_naturalisation', {
      minecraft_username: 'CertPlayer',
      full_name: '<img src=x onerror=alert(1)> Nimal',
      discord_account: '@cert_user',
    });
    const approved = await decide(senior, id, 'approve', 'Naturalisation approved.');
    expect(approved.status).toBe(200);

    const doc = await documentFor(applicant.user.id);
    expect(doc.doc_type).toBe('citizenship_certificate');
    expect(doc.title).toBe('Certificate of Citizenship');
    expect(doc.status).toBe('valid');
    expect(doc.expires_at).toBeNull();
    expect(doc.document_number).toMatch(/^KOE-CIT-\d{4}-\d{6}$/);
    expect(doc.verify_code).toMatch(/^[a-f0-9]{24}$/);
    expect(doc.r2_key).toBe(`documents/${doc.verify_code}.html`);

    // The rendered copy is archived in R2.
    const archived = await env.DOCUMENTS.get(doc.r2_key);
    expect(archived).not.toBeNull();
    expect(await archived!.text()).toContain('Certificate of Citizenship');

    // The owner downloads the official HTML document.
    const res = await applicant.get(`/api/documents/${doc.id}/download`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const html = res.text;
    // Official flag referenced for crest and watermark (never redrawn, never distorted).
    expect(html).toContain(`${APP}/assets/kingdom-of-eelam-flag.png`);
    expect(html.match(/assets\/kingdom-of-eelam-flag\.png/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('object-fit: contain');
    // Authority heading, national colours, holder, type, number, dates.
    expect(html).toContain('Immigration and Citizenship Authority');
    expect(html).toContain('Kingdom of Eelam');
    expect(html).toContain('#006A44');
    expect(html).toContain('#FFBE29');
    expect(html).toContain('#8D153A');
    expect(html).toContain('CertPlayer');
    expect(html).toContain(doc.document_number);
    expect(html).toContain('Permanent');
    expect(html).toContain('Naturalisation');
    expect(html).toContain('Approved — Valid');
    // QR code and public verification link.
    expect(html).toContain(`${APP}/verify/${doc.verify_code}`);
    expect(html).toMatch(/<svg[^>]*class="qr-svg"/);
    // XSS: the full name answer is escaped, never rendered as markup.
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; Nimal');
    // Print friendly.
    expect(html).toContain('@media print');
    expect(html).toContain('size: A4 landscape');

    // Document is listed on the dashboard and in the metadata endpoint.
    const dashboard = await applicant.get('/api/me/dashboard');
    expect(dashboard.data.documents.some((d: any) => d.document_number === doc.document_number)).toBe(true);
    const meta = await applicant.get(`/api/documents/${doc.id}`);
    expect(meta.data.document.verify_url).toBe(`/verify/${doc.verify_code}`);
  });

  it('serves a public verification page payload with no private applicant data', async () => {
    const applicant = await loginAndOnboard('600000000000000002', 'verify_private_user', 'VerifyHolder', 'Secret Real Name');
    const id = await applyFor(applicant, 'visa_visitor', { minecraft_username: 'VerifyHolder', full_name: 'Secret Real Name' });
    await decide(officer, id, 'approve', 'Approved.', { validity_days: 14 });
    const doc = await documentFor(applicant.user.id);

    const res = await SELF.fetch(`${APP}/api/verify/${doc.verify_code}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const data = JSON.parse(text);
    expect(data.valid).toBe(true);
    expect(data.status).toBe('valid');
    expect(data.document_number).toBe(doc.document_number);
    expect(data.title).toBe('Visitor Visa');
    expect(data.doc_type).toBe('visitor_visa');
    expect(data.holder_minecraft_username).toBe('VerifyHolder');
    expect(data.issued_at).toBe(doc.issued_at);
    expect(data.expires_at).toBe(doc.expires_at);
    expect(data.checked_at).toBeTruthy();
    expect(Object.keys(data).sort()).toEqual([
      'checked_at',
      'doc_type',
      'document_number',
      'expires_at',
      'holder_minecraft_username',
      'issued_at',
      'status',
      'title',
      'valid',
    ]);
    // No private data leaks.
    expect(text).not.toContain('Secret Real Name');
    expect(text).not.toContain('verify_private_user');
    expect(text).not.toContain(applicant.user.discord_user_id);
    expect(text).not.toContain(applicant.user.id);
    expect(text).not.toContain('@');

    // Unknown and malformed codes return 404.
    expect((await SELF.fetch(`${APP}/api/verify/abcdefabcdefabcdefabcdef`)).status).toBe(404);
    expect((await SELF.fetch(`${APP}/api/verify/not-a-code`)).status).toBe(404);
  });

  it('issues visitor, business, diplomatic, work permit and residency documents with the right fields', async () => {
    const visitor = await loginAndOnboard('600000000000000003', 'doc_visitor', 'VisitorDoc');
    const visitorId = await applyFor(visitor, 'visa_visitor', { minecraft_username: 'VisitorDoc' });
    await decide(officer, visitorId, 'approve', 'Approved.', { validity_days: 14 });
    const visitorDoc = await documentFor(visitor.user.id);
    expect(visitorDoc.doc_type).toBe('visitor_visa');
    expect(visitorDoc.document_number).toMatch(/^KOE-VIS-\d{4}-\d{6}$/);
    expect(visitorDoc.expires_at).toBeTruthy();
    const visitorHtml = (await visitor.get(`/api/documents/${visitorDoc.id}/download`)).text;
    expect(visitorHtml).toContain('Visitor Visa');
    expect(visitorHtml).toContain('Expiry date');
    expect(visitorHtml).toContain('You must leave the Kingdom when the visa expires.');
    expect(visitorHtml).toContain('VISA-');

    const business = await loginAndOnboard('600000000000000004', 'doc_business', 'BusinessDoc');
    const businessId = await applyFor(business, 'visa_business');
    await decide(officer, businessId, 'approve', 'Approved.');
    expect((await documentFor(business.user.id)).doc_type).toBe('business_visa');

    const diplomat = await loginAndOnboard('600000000000000005', 'doc_diplomat', 'DiplomatDoc');
    const diplomatId = await applyFor(diplomat, 'visa_diplomatic');
    await decide(senior, diplomatId, 'approve', 'Approved.');
    expect((await documentFor(diplomat.user.id)).doc_type).toBe('diplomatic_visa');

    const worker = await loginAndOnboard('600000000000000006', 'doc_worker', 'WorkerDoc');
    const workerId = await applyFor(worker, 'work_permit');
    const workerApproval = await decide(officer, workerId, 'approve', 'Approved.');
    expect(workerApproval.status).toBe(200);
    const workDoc = await documentFor(worker.user.id);
    expect(workDoc.doc_type).toBe('work_permit');
    expect(workDoc.document_number).toMatch(/^KOE-WRK-\d{4}-\d{6}$/);
    const workHtml = (await worker.get(`/api/documents/${workDoc.id}/download`)).text;
    expect(workHtml).toContain('Work Permit');
    expect(workHtml).toContain('WRK-');
    expect(workHtml).toContain('Work authorisation number');
    const permit = await env.DB.prepare(`SELECT * FROM permits WHERE user_id = ?`).bind(worker.user.id).first<any>();
    expect(permit.status).toBe('active');
    expect(permit.permit_number).toMatch(/^WRK-\d{4}-\d{6}$/);

    const resident = await loginAndOnboard('600000000000000007', 'doc_resident', 'ResidentDoc');
    const residentId = await applyFor(resident, 'permanent_residency');
    const residencyApproval = await decide(senior, residentId, 'approve', 'Residency granted.');
    expect(residencyApproval.status).toBe(200);
    const prDoc = await documentFor(resident.user.id);
    expect(prDoc.doc_type).toBe('permanent_residency_certificate');
    expect(prDoc.title).toBe('Certificate of Permanent Residency');
    expect(prDoc.expires_at).toBeNull();
    expect(prDoc.document_number).toMatch(/^KOE-PR-\d{4}-\d{6}$/);
    const prHtml = (await resident.get(`/api/documents/${prDoc.id}/download`)).text;
    expect(prHtml).toContain('Certificate of Permanent Residency');
    expect(prHtml).toContain('Residency record number');
    const residency = await env.DB.prepare(`SELECT * FROM residencies WHERE user_id = ?`).bind(resident.user.id).first<any>();
    expect(residency.status).toBe('active');
    expect(residency.review_due_at).toBeTruthy();
    expect(residency.record_number).toMatch(/^PR-\d{4}-\d{6}$/);
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(resident.user.id).first<any>();
    expect(record.residency_status).toBe('permanent_resident');
  });

  it('restricts downloads to the owner and officers', async () => {
    const owner = await loginAndOnboard('600000000000000008', 'doc_owner', 'DocOwner');
    const other = await loginAndOnboard('600000000000000009', 'doc_other', 'DocOther');
    const id = await applyFor(owner, 'visa_visitor');
    await decide(officer, id, 'approve', 'Approved.');
    const doc = await documentFor(owner.user.id);

    expect((await SELF.fetch(`${APP}/api/documents/${doc.id}/download`)).status).toBe(401);
    expect((await other.get(`/api/documents/${doc.id}/download`)).status).toBe(404);
    expect((await other.get(`/api/documents/${doc.id}`)).status).toBe(404);
    expect((await owner.get(`/api/documents/${doc.id}/download`)).status).toBe(200);
    expect((await officer.get(`/api/documents/${doc.id}/download`)).status).toBe(200);
    expect((await senior.get(`/api/documents/${doc.id}/download`)).status).toBe(200);
    expect((await king.get(`/api/documents/${doc.id}/download`)).status).toBe(200);
    expect((await officer.get(`/api/documents/nonexistent-id/download`)).status).toBe(404);
  });

  it('marks a visa document expired on the verification page after expiry', async () => {
    const applicant = await loginAndOnboard('600000000000000010', 'doc_expiring', 'DocExpiring');
    const id = await applyFor(applicant, 'visa_visitor');
    await decide(officer, id, 'approve', 'Approved.', { validity_days: 1 });
    const doc = await documentFor(applicant.user.id);
    const visa = await env.DB.prepare(`SELECT * FROM visas WHERE user_id = ?`).bind(applicant.user.id).first<any>();

    // Before expiry the public check says valid.
    const before = await (await SELF.fetch(`${APP}/api/verify/${doc.verify_code}`)).json() as any;
    expect(before.valid).toBe(true);

    await runScheduled(env, new Date(new Date(visa.expires_at).getTime() + 60_000));
    const after = await (await SELF.fetch(`${APP}/api/verify/${doc.verify_code}`)).json() as any;
    expect(after.valid).toBe(false);
    expect(after.status).toBe('expired');
    expect(after.document_number).toBe(doc.document_number);

    // The owner still sees the expired document with an "Expired" status.
    const html = (await applicant.get(`/api/documents/${doc.id}/download`)).text;
    expect(html).toContain('Expired');
  });

  it('exposes the public service catalogue without internal officer levels', async () => {
    const res = await SELF.fetch(`${APP}/api/public/config`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.authority.flag).toBe('/assets/kingdom-of-eelam-flag.png');
    const codes = data.services.map((s: any) => s.code);
    expect(codes).toEqual(expect.arrayContaining(['citizenship_founding', 'citizenship_standard', 'citizenship_naturalisation', 'citizenship_special', 'visa_visitor', 'visa_business', 'visa_diplomatic', 'work_permit', 'permanent_residency']));
    for (const service of data.services) {
      expect(service.min_reviewer_level).toBeUndefined();
      expect(Array.isArray(service.questions)).toBe(true);
      expect(Array.isArray(service.eligibility)).toBe(true);
      expect(service.active).toBe(true);
    }
  });
});

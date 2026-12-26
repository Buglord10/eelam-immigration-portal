import { renderSVG } from 'uqr';
import type { Env } from './env';
import { escapeHtml } from './http';
import type { DocumentRow } from './types';

export interface DocumentPayload {
  holder_minecraft_username: string;
  holder_full_name: string | null;
  holder_internal_id: string;
  discord_username: string;
  document_type_label: string;
  service_name: string;
  route_label?: string | null;
  conditions: string[];
  issued_at: string;
  expires_at: string | null;
  /** Public body that issued the document. Missing on older documents (immigration default). */
  issuing_authority?: string | null;
  issued_by_title: string;
  verify_code: string;
  document_number: string;
  visa_number?: string | null;
  residency_number?: string | null;
  permit_number?: string | null;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function appOrigin(env: Env, requestUrl?: URL): string {
  const configured = env.APP_URL && env.APP_URL !== 'https://portal.test' ? env.APP_URL : null;
  if (env.ENVIRONMENT === 'test' && env.APP_URL) return env.APP_URL.replace(/\/+$/, '');
  if (configured) return configured.replace(/\/+$/, '');
  return requestUrl ? requestUrl.origin : '';
}

export function verifyUrl(env: Env, verifyCode: string, requestUrl?: URL): string {
  return `${appOrigin(env, requestUrl)}/verify/${verifyCode}`;
}

/**
 * Server-rendered official document. Uses the official flag (never redrawn), the
 * national colour scheme, a QR code that links to the public verification page,
 * and prints cleanly on A4.
 */
export function renderDocumentHtml(env: Env, doc: DocumentRow, requestUrl?: URL): string {
  const payload = JSON.parse(doc.payload) as DocumentPayload;
  const origin = appOrigin(env, requestUrl);
  const flagUrl = `${origin}/assets/kingdom-of-eelam-flag.png`;
  const verificationLink = verifyUrl(env, doc.verify_code, requestUrl);
  const qrSvg = renderSVG(verificationLink, {
    ecc: 'M',
    border: 2,
    blackColor: '#8D153A',
    whiteColor: '#FFFFFF',
  }).replace('<svg', '<svg class="qr-svg" role="img" aria-label="Verification QR code"');

  const authority = payload.issuing_authority || 'Immigration and Citizenship Authority';
  const isImmigrationDoc = ['visitor_visa', 'business_visa', 'diplomatic_visa', 'work_permit'].includes(doc.doc_type);
  const isCertificate = /certificate$/.test(doc.doc_type);
  const statusNote = doc.expires_at
    ? 'This document is valid until the expiry date shown above unless it is renewed, superseded or revoked.'
    : isCertificate
      ? 'This certificate is a permanent record issued by the Government of the Kingdom of Eelam.'
      : 'This document is an official record issued by the Government of the Kingdom of Eelam.';
  const conditions = payload.conditions.length
    ? `<div class="conditions"><h3>Conditions</h3><ul>${payload.conditions.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.title)} — ${escapeHtml(doc.document_number)}</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #EFE9DC; color: #1C1A17; font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
  .sheet { position: relative; width: 297mm; min-height: 205mm; margin: 24px auto; background: #FFFDF7; overflow: hidden; box-shadow: 0 18px 50px rgba(28, 26, 23, 0.25); }
  .frame-outer { position: absolute; inset: 0; border: 3mm solid #006A44; }
  .frame-mid { position: absolute; inset: 3mm; border: 1.2mm solid #FFBE29; }
  .frame-inner { position: absolute; inset: 5mm; border: 0.4mm solid #8D153A; }
  .watermark { position: absolute; right: -6mm; bottom: -10mm; width: 120mm; opacity: 0.07; pointer-events: none; }
  .watermark img { width: 100%; height: auto; display: block; }
  .top-band { position: absolute; top: 0; left: 0; right: 0; height: 12mm; background: #8D153A; }
  .content { position: relative; padding: 22mm 20mm 38mm; }
  .crest { display: flex; align-items: center; gap: 7mm; }
  .crest img { width: 30mm; height: auto; max-height: 20mm; object-fit: contain; }
  .crest-text { border-left: 0.6mm solid #FFBE29; padding-left: 7mm; }
  .authority { font-size: 10.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #006A44; font-weight: 700; margin: 0; }
  .kingdom { font-family: Georgia, "Times New Roman", serif; font-size: 19pt; color: #8D153A; margin: 2mm 0 0; letter-spacing: 0.02em; }
  .doc-kind { margin: 12mm 0 0; text-align: center; }
  .doc-kind .kicker { font-size: 9pt; letter-spacing: 0.32em; text-transform: uppercase; color: #8D153A; font-weight: 700; }
  .doc-kind h1 { font-family: Georgia, "Times New Roman", serif; font-weight: 700; font-size: 32pt; color: #006A44; margin: 2.5mm 0 0; line-height: 1.05; }
  .doc-kind .rule { width: 46mm; height: 1.4mm; background: #FFBE29; margin: 5mm auto 0; border-radius: 1mm; }
  .holder { margin: 10mm 0 0; text-align: center; }
  .holder .label { font-size: 8.5pt; letter-spacing: 0.22em; text-transform: uppercase; color: #6B655C; }
  .holder .mc { font-family: Georgia, "Times New Roman", serif; font-size: 28pt; color: #8D153A; margin: 2mm 0 0; font-weight: 700; }
  .holder .full { font-size: 12pt; color: #1C1A17; margin: 1.5mm 0 0; }
  .details { display: grid; grid-template-columns: 1fr 1fr; gap: 3.5mm 12mm; margin: 10mm 8mm 0; }
  .detail { border-bottom: 0.25mm solid #E4DCCB; padding-bottom: 2mm; }
  .detail .k { display: block; font-size: 7.5pt; letter-spacing: 0.16em; text-transform: uppercase; color: #6B655C; margin-bottom: 1mm; }
  .detail .v { font-size: 11.5pt; color: #1C1A17; font-weight: 600; }
  .detail .v.gold { color: #8A5A00; }
  .middles { display: flex; gap: 9mm; align-items: flex-start; margin: 8mm 8mm 0; }
  .conditions { flex: 1; background: #F4F8F6; border-left: 1.2mm solid #006A44; padding: 3.5mm 4.5mm; }
  .conditions h3 { margin: 0 0 1.5mm; font-size: 8pt; letter-spacing: 0.16em; text-transform: uppercase; color: #006A44; }
  .conditions ul { margin: 0; padding-left: 4.5mm; font-size: 9pt; line-height: 1.45; }
  .verify { width: 46mm; text-align: center; }
  .verify .qr { border: 0.5mm solid #FFBE29; padding: 2mm; background: #FFFFFF; }
  .qr-svg { width: 100%; height: auto; display: block; }
  .verify .caption { font-size: 7pt; letter-spacing: 0.1em; text-transform: uppercase; color: #6B655C; margin-top: 1.8mm; line-height: 1.35; word-break: break-all; }
  .footer { position: absolute; left: 20mm; right: 20mm; bottom: 13mm; display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; }
  .footer .note { font-size: 8pt; color: #6B655C; max-width: 130mm; line-height: 1.45; }
  .footer .sign { text-align: center; min-width: 62mm; }
  .footer .sign .line { border-top: 0.4mm solid #1C1A17; padding-top: 1.8mm; font-family: Georgia, "Times New Roman", serif; font-size: 10.5pt; color: #8D153A; }
  .footer .sign .role { font-size: 7.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #6B655C; margin-top: 0.8mm; }
  .status-line { margin: 5mm 8mm 0; text-align: center; font-size: 8.5pt; color: #006A44; letter-spacing: 0.06em; text-transform: uppercase; font-weight: 700; }
  .toolbar { text-align: center; margin: 18px auto 0; }
  .toolbar button { background: #006A44; color: #FFFDF7; border: 0; padding: 10px 22px; font-size: 14px; border-radius: 6px; cursor: pointer; font-weight: 600; }
  .toolbar p { font-size: 12px; color: #6B655C; margin: 8px 0 0; }
  @media print {
    html, body { background: #FFFFFF; }
    .sheet { margin: 0; box-shadow: none; width: 100%; min-height: 100vh; }
    .toolbar { display: none; }
    @page { size: A4 landscape; margin: 0; }
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="frame-outer"></div>
    <div class="frame-mid"></div>
    <div class="frame-inner"></div>
    <div class="top-band"></div>
    <div class="watermark"><img src="${escapeHtml(flagUrl)}" alt="" /></div>
    <div class="content">
      <div class="crest">
        <img src="${escapeHtml(flagUrl)}" alt="Official flag of the Kingdom of Eelam" />
        <div class="crest-text">
          <p class="authority">${escapeHtml(authority)}</p>
          <p class="kingdom">Kingdom of Eelam</p>
        </div>
      </div>
      <div class="doc-kind">
        <div class="kicker">${isCertificate ? 'Official Certificate' : isImmigrationDoc ? 'Official Travel and Immigration Document' : 'Official Government Document'}</div>
        <h1>${escapeHtml(payload.document_type_label)}</h1>
        <div class="rule"></div>
      </div>
      <div class="holder">
        <div class="label">${isImmigrationDoc || authority === 'Immigration and Citizenship Authority' ? 'Issued to the Minecraft citizen / resident' : 'Issued to'}</div>
        <div class="mc">${escapeHtml(payload.holder_minecraft_username)}</div>
        ${payload.holder_full_name ? `<div class="full">${escapeHtml(payload.holder_full_name)}</div>` : ''}
      </div>
      <div class="details">
        <div class="detail"><span class="k">Document number</span><span class="v">${escapeHtml(doc.document_number)}</span></div>
        <div class="detail"><span class="k">Register ID</span><span class="v">${escapeHtml(payload.holder_internal_id)}</span></div>
        <div class="detail"><span class="k">Issue date</span><span class="v">${escapeHtml(formatDate(doc.issued_at))}</span></div>
        <div class="detail"><span class="k">${doc.expires_at ? 'Expiry date' : 'Validity'}</span><span class="v ${doc.expires_at ? 'gold' : ''}">${doc.expires_at ? escapeHtml(formatDate(doc.expires_at)) : 'Permanent'}</span></div>
        <div class="detail"><span class="k">Status</span><span class="v">${escapeHtml(doc.status === 'valid' ? 'Approved — Valid' : doc.status.charAt(0).toUpperCase() + doc.status.slice(1))}</span></div>
        <div class="detail"><span class="k">Discord account</span><span class="v">@${escapeHtml(payload.discord_username)}</span></div>
        ${payload.route_label ? `<div class="detail"><span class="k">Route</span><span class="v">${escapeHtml(payload.route_label)}</span></div>` : ''}
        ${payload.visa_number ? `<div class="detail"><span class="k">Visa number</span><span class="v">${escapeHtml(payload.visa_number)}</span></div>` : ''}
        ${payload.permit_number ? `<div class="detail"><span class="k">Work authorisation number</span><span class="v">${escapeHtml(payload.permit_number)}</span></div>` : ''}
        ${payload.residency_number ? `<div class="detail"><span class="k">Residency record number</span><span class="v">${escapeHtml(payload.residency_number)}</span></div>` : ''}
      </div>
      <div class="middles">
        ${conditions}
        <div class="verify">
          <div class="qr">${qrSvg}</div>
          <div class="caption">Scan to verify<br />${escapeHtml(verificationLink)}</div>
        </div>
      </div>
      <div class="status-line">${escapeHtml(statusNote)}</div>
      <div class="footer">
        <div class="note">
          This document is issued by the ${escapeHtml(authority)} of the Kingdom of Eelam. Verify its authenticity at the public verification page or by scanning the QR code. Anyone may present a printed copy; only the verification page confirms a document is currently valid.
        </div>
        <div class="sign">
          <div class="line">${escapeHtml(authority)}</div>
          <div class="role">${escapeHtml(payload.issued_by_title || 'Issued under the authority of the Crown')}</div>
        </div>
      </div>
    </div>
  </div>
  <div class="toolbar">
    <button type="button" onclick="window.print()">Print or save as PDF</button>
    <p>Verification code: ${escapeHtml(doc.verify_code)}</p>
  </div>
</body>
</html>`;
}

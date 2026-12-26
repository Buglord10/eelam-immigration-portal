import { z } from 'zod';
import {
  createDraftApplication,
  effectiveService,
  saveAnswers,
  submitApplication,
  withdrawApplication,
} from '../applications';
import { requireUser } from '../auth';
import { audit } from '../audit';
import { getServices } from '../config';
import { renderDocumentHtml } from '../documents';
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '../env';
import type { Env } from '../env';
import { ApiError, htmlResponse, nowIso, parseJson, randomToken, rateLimit } from '../http';
import { buildApplicationDetail } from './shared';
import type { Router } from '../router';
import type {
  ApplicationRow,
  DocumentRow,
  NotificationRow,
  ProfileRow,
  RecordRow,
  ResidencyRow,
  SyncJobRow,
  UploadRow,
  VisaRow,
} from '../types';
import { publicUser } from '../users';

const profileSchema = z.object({
  minecraft_username: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,16}$/, 'Minecraft usernames are 3-16 characters: letters, numbers and underscores only.'),
  full_name: z.string().trim().max(120).nullish(),
});

const createApplicationSchema = z.object({
  service_type: z.string().trim().min(2).max(60),
  renewal_of_application_id: z.string().trim().min(1).max(80).nullish(),
});

const answersSchema = z.object({
  answers: z
    .array(
      z.object({
        question_key: z.string().trim().min(1).max(60),
        value: z.string().max(10000).nullable(),
      }),
    )
    .max(60),
});

export interface ApplicationSummary {
  id: string;
  reference: string;
  service_category: string;
  service_type: string;
  service_name: string;
  status: string;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  info_request: string | null;
  renewal_of_application_id: string | null;
  renewal_of_reference: string | null;
  can_renew: boolean;
}

export async function listApplicationSummaries(env: Env, userId: string): Promise<ApplicationSummary[]> {
  const rows = (
    await env.DB.prepare(
      `SELECT a.*, prev.reference AS renewal_of_reference FROM applications a
       LEFT JOIN applications prev ON prev.id = a.renewal_of_application_id
       WHERE a.user_id = ? ORDER BY a.created_at DESC`,
    )
      .bind(userId)
      .all<ApplicationRow & { renewal_of_reference: string | null }>()
  ).results ?? [];
  const services = await getServices(env);
  const serviceByCode = new Map(services.map((s) => [s.code, s]));
  const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(userId).first<RecordRow>();
  const openTypes = new Set(rows.filter((r) => ['draft', 'submitted', 'under_review', 'additional_info_required'].includes(r.status)).map((r) => r.service_type));
  // An approved application that already has a live or approved renewal cannot be renewed again.
  const renewedParents = new Set(
    rows
      .filter((r) => r.renewal_of_application_id && ['draft', 'submitted', 'under_review', 'additional_info_required', 'approved'].includes(r.status))
      .map((r) => r.renewal_of_application_id as string),
  );
  return rows.map((row) => {
    const service = serviceByCode.get(row.service_type);
    let canRenew = false;
    if (service && service.renewal_allowed && row.status === 'approved' && !openTypes.has(row.service_type) && !renewedParents.has(row.id)) {
      if (service.category === 'residency') canRenew = record?.residency_status === 'permanent_resident';
      else if (service.category === 'visa') canRenew = record?.citizenship_status !== 'citizen';
      else if (service.category === 'citizenship') canRenew = false;
      else canRenew = true;
    }
    return {
      id: row.id,
      reference: row.reference,
      service_category: row.service_category,
      service_type: row.service_type,
      service_name: row.service_name,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
      submitted_at: row.submitted_at,
      decided_at: row.decided_at,
      decision_reason: row.decision_reason,
      info_request: row.info_request,
      renewal_of_application_id: row.renewal_of_application_id,
      renewal_of_reference: row.renewal_of_reference,
      can_renew: canRenew,
    };
  });
}

function sniffMatches(contentType: string, bytes: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  const ascii = (offset: number, text: string) => text.split('').every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
  switch (contentType) {
    case 'application/pdf':
      return ascii(0, '%PDF');
    case 'image/png':
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'image/jpeg':
      return starts(0xff, 0xd8, 0xff);
    case 'image/webp':
      return ascii(0, 'RIFF') && ascii(8, 'WEBP');
    default:
      return false;
  }
}

function sanitiseFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 100);
  return cleaned || 'file';
}

export function registerApplicantRoutes(router: Router): void {
  // ------------------------------------------------------------------ Dashboard
  router.get('/api/me/dashboard', async (ctx) => {
    const { user, session } = await requireUser(ctx, { csrf: false });
    const env = ctx.env;
    const [profile, record, notifications, documents, applications, services] = await Promise.all([
      env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>(),
      env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(user.id).first<RecordRow>(),
      env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`).bind(user.id).all<NotificationRow>(),
      env.DB.prepare(`SELECT * FROM documents WHERE user_id = ? ORDER BY issued_at DESC`).bind(user.id).all<DocumentRow>(),
      listApplicationSummaries(env, user.id),
      getServices(env),
    ]);
    const serviceName = (code: string) => services.find((s) => s.code === code)?.name ?? code;
    const currentVisa = record?.current_visa_id
      ? await env.DB.prepare(`SELECT * FROM visas WHERE id = ?`).bind(record.current_visa_id).first<VisaRow>()
      : null;
    const activeResidency = await env.DB.prepare(`SELECT * FROM residencies WHERE user_id = ? AND status = 'active' ORDER BY granted_at DESC LIMIT 1`)
      .bind(user.id)
      .first<ResidencyRow>();
    const latestSync = await env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? AND kind = 'reconcile_roles' ORDER BY created_at DESC LIMIT 1`)
      .bind(user.id)
      .first<SyncJobRow>();
    return {
      user: publicUser(user),
      csrf_token: session.csrf_token,
      profile: profile
        ? { minecraft_username: profile.minecraft_username, full_name: profile.full_name, onboarding_complete: !!profile.onboarding_complete }
        : { minecraft_username: null, full_name: null, onboarding_complete: false },
      record: record
        ? {
            internal_id: record.internal_id,
            full_name: record.full_name,
            citizenship_status: record.citizenship_status,
            citizenship_route: record.citizenship_route,
            citizenship_route_name: record.citizenship_route ? serviceName(record.citizenship_route) : null,
            citizenship_granted_at: record.citizenship_granted_at,
            residency_status: record.residency_status,
            residency_granted_at: record.residency_granted_at,
            discord_sync_status: record.discord_sync_status,
            discord_sync_error: record.discord_sync_error,
            discord_synced_at: record.discord_synced_at,
          }
        : null,
      current_visa: currentVisa
        ? {
            id: currentVisa.id,
            visa_number: currentVisa.visa_number,
            visa_type: currentVisa.visa_type,
            service_name: serviceName(currentVisa.visa_type),
            starts_at: currentVisa.starts_at,
            expires_at: currentVisa.expires_at,
            conditions: currentVisa.conditions,
          }
        : null,
      residency: activeResidency
        ? { id: activeResidency.id, record_number: activeResidency.record_number, granted_at: activeResidency.granted_at, review_due_at: activeResidency.review_due_at }
        : null,
      applications,
      notifications: notifications.results ?? [],
      unread_count: (notifications.results ?? []).filter((n) => !n.read_at).length,
      documents: (documents.results ?? []).map((d) => ({
        id: d.id,
        document_number: d.document_number,
        doc_type: d.doc_type,
        title: d.title,
        status: d.status,
        issued_at: d.issued_at,
        expires_at: d.expires_at,
        verify_code: d.verify_code,
      })),
      latest_sync: latestSync
        ? { status: latestSync.status, attempts: latestSync.attempts, last_error: latestSync.last_error, updated_at: latestSync.updated_at }
        : null,
    };
  });

  // ------------------------------------------------------------------ Onboarding / profile
  router.put('/api/me/profile', async (ctx) => {
    const { user } = await requireUser(ctx);
    await rateLimit(ctx.env, `profile:${user.id}`, 20, 600);
    const body = await parseJson(ctx.request, profileSchema);
    const mcLower = body.minecraft_username.toLowerCase();
    const clash = await ctx.env.DB.prepare(
      `SELECT user_id FROM profiles WHERE lower(minecraft_username) = ? AND user_id != ?`,
    )
      .bind(mcLower, user.id)
      .first<{ user_id: string }>();
    if (clash) {
      throw new ApiError(409, 'minecraft_username_taken', 'This Minecraft username is already linked to another Discord account.');
    }
    const now = nowIso();
    const fullName = body.full_name ? body.full_name : null;
    await ctx.env.DB.prepare(
      `UPDATE profiles SET minecraft_username = ?, full_name = COALESCE(?, full_name), onboarding_complete = 1, updated_at = ? WHERE user_id = ?`,
    )
      .bind(body.minecraft_username, fullName, now, user.id)
      .run();
    await ctx.env.DB.prepare(`UPDATE immigration_records SET full_name = COALESCE(full_name, ?), updated_at = ? WHERE user_id = ?`)
      .bind(fullName, now, user.id)
      .run();
    await audit(ctx.env, {
      actorUserId: user.id,
      actorDiscordId: user.discord_user_id,
      action: 'profile.updated',
      entityType: 'user',
      entityId: user.id,
      details: { minecraft_username: body.minecraft_username },
    });
    const profile = await ctx.env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>();
    return {
      profile: {
        minecraft_username: profile?.minecraft_username ?? null,
        full_name: profile?.full_name ?? null,
        onboarding_complete: !!profile?.onboarding_complete,
      },
    };
  });

  // ------------------------------------------------------------------ Applications
  router.get('/api/me/applications', async (ctx) => {
    const { user } = await requireUser(ctx, { csrf: false });
    return { applications: await listApplicationSummaries(ctx.env, user.id) };
  });

  router.post('/api/me/applications', async (ctx) => {
    const { user } = await requireUser(ctx);
    await rateLimit(ctx.env, `apply:${user.id}`, 30, 3600);
    const body = await parseJson(ctx.request, createApplicationSchema);
    const services = await getServices(ctx.env);
    const service = services.find((s) => s.code === body.service_type);
    if (!service) throw new ApiError(404, 'service_not_found', 'That service does not exist.');
    const profile = await ctx.env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>();
    if (!profile) throw new ApiError(409, 'onboarding_required', 'Complete your onboarding before you start an application.');
    let record = await ctx.env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(user.id).first<RecordRow>();
    if (!record) {
      throw new ApiError(409, 'record_missing', 'Your immigration record is missing. Sign out and sign in again.');
    }
    const app = await createDraftApplication(ctx.env, user, profile, record, service, body.renewal_of_application_id ?? null);
    const detail = await buildApplicationDetail(ctx.env, app, { id: user.id, role_level: user.role_level }, false);
    return detail;
  });

  router.get('/api/applications/:id', async (ctx) => {
    const { user } = await requireUser(ctx, { csrf: false });
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const isOwner = app.user_id === user.id;
    const isOfficer = user.role_level >= 2;
    if (!isOwner && !isOfficer) throw new ApiError(404, 'not_found', 'Application not found.');
    return buildApplicationDetail(ctx.env, app, { id: user.id, role_level: user.role_level }, !isOwner && isOfficer);
  });

  router.put('/api/applications/:id/answers', async (ctx) => {
    const { user } = await requireUser(ctx);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    if (app.user_id !== user.id) throw new ApiError(404, 'not_found', 'Application not found.');
    const { service } = await effectiveService(ctx.env, app);
    if (!service) throw new ApiError(409, 'service_unavailable', 'This service definition is no longer available.');
    const body = await parseJson(ctx.request, answersSchema);
    await saveAnswers(ctx.env, app, service, user.id, body.answers);
    const fresh = (await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!;
    return buildApplicationDetail(ctx.env, fresh, { id: user.id, role_level: user.role_level }, false);
  });

  router.post('/api/applications/:id/submit', async (ctx) => {
    const { user } = await requireUser(ctx);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    if (app.user_id !== user.id) throw new ApiError(404, 'not_found', 'Application not found.');
    const updated = await submitApplication(ctx.env, { user }, app);
    return buildApplicationDetail(ctx.env, updated, { id: user.id, role_level: user.role_level }, false);
  });

  router.post('/api/applications/:id/withdraw', async (ctx) => {
    const { user } = await requireUser(ctx);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    if (app.user_id !== user.id) throw new ApiError(404, 'not_found', 'Application not found.');
    const updated = await withdrawApplication(ctx.env, { user }, app);
    return buildApplicationDetail(ctx.env, updated, { id: user.id, role_level: user.role_level }, false);
  });

  // ------------------------------------------------------------------ Supporting uploads (R2)
  router.post('/api/applications/:id/uploads', async (ctx) => {
    const { user } = await requireUser(ctx);
    await rateLimit(ctx.env, `upload:${user.id}`, 30, 600);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    if (app.user_id !== user.id) throw new ApiError(404, 'not_found', 'Application not found.');
    if (app.status !== 'draft' && app.status !== 'additional_info_required') {
      throw new ApiError(409, 'not_editable', 'Files can only be added while the application is a draft or waiting for information.');
    }
    const contentType = ctx.request.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new ApiError(400, 'invalid_upload', 'Upload files as multipart/form-data.');
    }
    let form: FormData;
    try {
      form = await ctx.request.formData();
    } catch {
      throw new ApiError(400, 'invalid_upload', 'The upload could not be read.');
    }
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(400, 'invalid_upload', 'No file was included in the upload.');
    if (file.size <= 0) throw new ApiError(400, 'invalid_upload', 'The file is empty.');
    if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'file_too_large', 'Files must be 5 MB or smaller.');
    if (!ALLOWED_UPLOAD_TYPES.includes(file.type)) {
      throw new ApiError(415, 'unsupported_file_type', 'Only PDF, PNG, JPEG and WebP files are accepted.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!sniffMatches(file.type, bytes)) {
      throw new ApiError(415, 'unsupported_file_type', 'The file contents do not match its type.');
    }
    const id = crypto.randomUUID();
    const filename = sanitiseFilename(file.name || 'upload');
    const r2Key = `uploads/${app.id}/${randomToken(16)}`;
    await ctx.env.DOCUMENTS.put(r2Key, bytes, {
      httpMetadata: { contentType: file.type },
      customMetadata: { upload_id: id, user_id: user.id, application_id: app.id },
    });
    await ctx.env.DB.prepare(
      `INSERT INTO uploads (id, user_id, application_id, r2_key, filename, content_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, user.id, app.id, r2Key, filename, file.type, bytes.byteLength, nowIso())
      .run();
    await audit(ctx.env, {
      actorUserId: user.id,
      actorDiscordId: user.discord_user_id,
      action: 'upload.created',
      entityType: 'application',
      entityId: app.id,
      details: { upload_id: id, filename, content_type: file.type, size: bytes.byteLength },
    });
    return { upload: { id, filename, content_type: file.type, size: bytes.byteLength, created_at: nowIso() } };
  });

  router.get('/api/uploads/:id', async (ctx) => {
    const { user } = await requireUser(ctx, { csrf: false });
    const upload = await ctx.env.DB.prepare(`SELECT * FROM uploads WHERE id = ?`).bind(ctx.params.id).first<UploadRow>();
    if (!upload) throw new ApiError(404, 'not_found', 'File not found.');
    const isOwner = upload.user_id === user.id;
    if (!isOwner && user.role_level < 2) throw new ApiError(404, 'not_found', 'File not found.');
    const object = await ctx.env.DOCUMENTS.get(upload.r2_key);
    if (!object) throw new ApiError(404, 'not_found', 'File content is no longer available.');
    return new Response(object.body, {
      status: 200,
      headers: {
        'Content-Type': upload.content_type,
        'Content-Length': String(upload.size),
        'Content-Disposition': `attachment; filename="${upload.filename.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(upload.filename)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });

  // ------------------------------------------------------------------ Documents
  router.get('/api/documents/:id/download', async (ctx) => {
    const { user } = await requireUser(ctx, { csrf: false });
    const doc = await ctx.env.DB.prepare(`SELECT * FROM documents WHERE id = ?`).bind(ctx.params.id).first<DocumentRow>();
    if (!doc) throw new ApiError(404, 'not_found', 'Document not found.');
    const isOwner = doc.user_id === user.id;
    if (!isOwner && user.role_level < 2) throw new ApiError(404, 'not_found', 'Document not found.');
    return htmlResponse(renderDocumentHtml(ctx.env, doc, ctx.url));
  });

  router.get('/api/documents/:id', async (ctx) => {
    const { user } = await requireUser(ctx, { csrf: false });
    const doc = await ctx.env.DB.prepare(`SELECT * FROM documents WHERE id = ?`).bind(ctx.params.id).first<DocumentRow>();
    if (!doc) throw new ApiError(404, 'not_found', 'Document not found.');
    const isOwner = doc.user_id === user.id;
    if (!isOwner && user.role_level < 2) throw new ApiError(404, 'not_found', 'Document not found.');
    return {
      document: {
        id: doc.id,
        document_number: doc.document_number,
        title: doc.title,
        doc_type: doc.doc_type,
        status: doc.status,
        issued_at: doc.issued_at,
        expires_at: doc.expires_at,
        verify_code: doc.verify_code,
        verify_url: `/verify/${doc.verify_code}`,
      },
    };
  });

  // ------------------------------------------------------------------ Notifications
  router.post('/api/me/notifications/read-all', async (ctx) => {
    const { user } = await requireUser(ctx);
    const now = nowIso();
    await ctx.env.DB.prepare(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`).bind(now, user.id).run();
    return { ok: true };
  });
}


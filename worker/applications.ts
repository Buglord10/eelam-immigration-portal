import type { SessionContext } from './auth';
import type { ApplicationEventRow, CommentRow } from './types';
import { getService } from './config';
import {
  DOCUMENT_TYPE_LABELS,
  authorityOf,
  isImmigrationCategory,
  type ServiceDef,
} from './defaults';
import { renderDocumentHtml, type DocumentPayload } from './documents';
import { addDaysIso, addMonthsIso, ApiError, nowIso, randomToken } from './http';
import { audit } from './audit';
import { notify } from './notifications';
import { queueAndRunReconcile } from './sync';
import { getRegisterRecord } from './records';
import {
  nextDocumentNumber,
  nextSequence,
  padNumber,
} from './users';
import type { AnswerRow, ApplicationRow, DocumentRow, ProfileRow, RecordRow, UserRow } from './types';
import type { Env } from './env';

export const OPEN_STATUSES = ['draft', 'submitted', 'under_review', 'additional_info_required'];
export const DECIDABLE_STATUSES = ['submitted', 'under_review', 'additional_info_required'];
export const DOI_PREFIX: Record<string, string> = {
  citizenship_certificate: 'CIT',
  visitor_visa: 'VIS',
  business_visa: 'BIZ',
  diplomatic_visa: 'DIP',
  work_permit: 'WRK',
  permanent_residency_certificate: 'PR',
  birth_certificate: 'BRT',
  marriage_certificate: 'MAR',
  name_change_certificate: 'NMC',
  business_registration_certificate: 'BRS',
  trade_licence: 'TRD',
  land_title_record: 'LND',
  property_registration_certificate: 'PRO',
  health_card: 'HLT',
  school_enrolment_letter: 'EDU',
  student_card: 'STD',
  driving_licence: 'DRV',
  vehicle_registration_certificate: 'VEH',
};

export interface EffectiveApplication {
  application: ApplicationRow;
  service: ServiceDef | null;
  snapshot: ServiceDef | null;
  answers: AnswerRow[];
  comments: CommentRow[];
  events: ApplicationEventRow[];
}

export function snapshotOf(app: ApplicationRow): ServiceDef | null {
  if (!app.form_snapshot) return null;
  try {
    return JSON.parse(app.form_snapshot) as ServiceDef;
  } catch {
    return null;
  }
}

/** The service definition that governs an application right now. */
export async function effectiveService(env: Env, app: ApplicationRow): Promise<{ service: ServiceDef | null; snapshot: ServiceDef | null }> {
  const snapshot = snapshotOf(app);
  if (snapshot) return { service: snapshot, snapshot };
  const current = await getService(env, app.service_type);
  return { service: current, snapshot: null };
}

export async function addEvent(
  env: Env,
  input: { applicationId: string; actorUserId?: string | null; eventType: string; fromStatus?: string | null; toStatus?: string | null; note?: string | null },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO application_events (id, application_id, actor_user_id, event_type, from_status, to_status, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      input.applicationId,
      input.actorUserId ?? null,
      input.eventType,
      input.fromStatus ?? null,
      input.toStatus ?? null,
      input.note ?? null,
      nowIso(),
    )
    .run();
}

function answerMap(answers: AnswerRow[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const a of answers) if (a.value !== null && a.value !== '') map[a.question_key] = a.value;
  return map;
}

/** Validate and normalise one answer value for a question. Returns null when empty. */
async function normaliseAnswer(
  env: Env,
  question: ServiceDef['questions'][number],
  raw: string | null | undefined,
  app: ApplicationRow,
  userId: string,
): Promise<string | null> {
  if (raw === null || raw === undefined) return null;
  const value = String(raw).trim();
  if (question.type === 'checkbox') {
    return value === 'true' || value === 'on' || value === '1' ? 'true' : 'false';
  }
  if (value === '') return null;
  const maxLength = question.max_length ?? (question.type === 'textarea' ? 5000 : 500);
  if (value.length > maxLength) {
    throw new ApiError(400, 'answer_too_long', `The answer to "${question.label}" is too long (maximum ${maxLength} characters).`);
  }
  switch (question.type) {
    case 'select':
      if (question.options && !question.options.includes(value)) {
        throw new ApiError(400, 'invalid_option', `"${value}" is not a valid choice for "${question.label}".`);
      }
      return value;
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
        throw new ApiError(400, 'invalid_date', `"${question.label}" must be a valid date (YYYY-MM-DD).`);
      }
      return value;
    case 'number':
      if (!/^-?\d+(\.\d+)?$/.test(value)) {
        throw new ApiError(400, 'invalid_number', `"${question.label}" must be a number.`);
      }
      return value;
    case 'minecraft':
      if (!/^[A-Za-z0-9_]{3,16}$/.test(value)) {
        throw new ApiError(400, 'invalid_minecraft_username', 'Minecraft usernames are 3-16 characters: letters, numbers and underscores only.');
      }
      return value;
    case 'discord':
      return value.slice(0, 100);
    case 'file': {
      const upload = await env.DB.prepare(`SELECT id FROM uploads WHERE id = ? AND user_id = ? AND application_id = ?`)
        .bind(value, userId, app.id)
        .first<{ id: string }>();
      if (!upload) throw new ApiError(400, 'invalid_upload', `The file attached to "${question.label}" is not valid for this application.`);
      return value;
    }
    default:
      return value;
  }
}

/**
 * Create a draft application for a service. Enforces the configured rules:
 * active service, onboarding complete, no duplicate open application, renewal eligibility.
 */
export async function createDraftApplication(
  env: Env,
  user: UserRow,
  profile: ProfileRow,
  record: RecordRow,
  service: ServiceDef,
  renewalOfId?: string | null,
): Promise<ApplicationRow> {
  if (!service.active) {
    throw new ApiError(400, 'service_unavailable', 'This service is not open for new applications.');
  }
  if (!profile.onboarding_complete || !profile.minecraft_username) {
    throw new ApiError(409, 'onboarding_required', 'Complete your onboarding (Minecraft username) before you start an application.');
  }
  if ((service.category === 'visa' || service.category === 'residency') && record.citizenship_status === 'citizen') {
    throw new ApiError(400, 'not_eligible', 'Citizens of the Kingdom of Eelam do not need visas or residency permits.');
  }
  if (service.category === 'citizenship' && record.citizenship_status === 'citizen') {
    throw new ApiError(409, 'already_citizen', 'You are already a citizen of the Kingdom of Eelam.');
  }

  const open = await env.DB.prepare(
    `SELECT reference FROM applications WHERE user_id = ? AND service_type = ? AND status IN ('draft','submitted','under_review','additional_info_required') LIMIT 1`,
  )
    .bind(user.id, service.code)
    .first<{ reference: string }>();
  if (open) {
    throw new ApiError(409, 'open_application_exists', `You already have an open application for this service (${open.reference}). Continue or withdraw it first.`);
  }

  let renewalOf: ApplicationRow | null = null;
  if (renewalOfId) {
    renewalOf = await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(renewalOfId).first<ApplicationRow>();
    if (!renewalOf || renewalOf.user_id !== user.id) {
      throw new ApiError(404, 'not_found', 'The application to renew was not found.');
    }
    if (renewalOf.service_type !== service.code || renewalOf.status !== 'approved') {
      throw new ApiError(400, 'invalid_renewal', 'Only an approved application for the same service can be renewed.');
    }
    if (!service.renewal_allowed) {
      throw new ApiError(400, 'renewal_not_allowed', 'This service does not allow renewals. Start a new application instead.');
    }
    if (service.category === 'residency' && record.residency_status !== 'permanent_resident') {
      throw new ApiError(400, 'invalid_renewal', 'You do not have an active Permanent Residency record to renew.');
    }
  } else {
    if (service.category === 'residency' && record.residency_status === 'permanent_resident') {
      throw new ApiError(409, 'renewal_required', 'You already hold Permanent Residency. Use the renewal option on your approved application.');
    }
    if (service.category === 'visa') {
      const activeVisa = await env.DB.prepare(
        `SELECT visa_number FROM visas WHERE user_id = ? AND visa_type = ? AND status = 'active' LIMIT 1`,
      )
        .bind(user.id, service.code)
        .first<{ visa_number: string }>();
      if (activeVisa) {
        throw new ApiError(409, 'renewal_required', `You already hold an active ${service.name} (${activeVisa.visa_number}). Use the renewal option on your approved application.`);
      }
      const activePermit = service.code === 'work_permit'
        ? await env.DB.prepare(`SELECT permit_number FROM permits WHERE user_id = ? AND status = 'active' LIMIT 1`).bind(user.id).first<{ permit_number: string }>()
        : null;
      if (activePermit) {
        throw new ApiError(409, 'renewal_required', 'You already hold an active Work Permit. Use the renewal option on your approved application.');
      }
    }
  }

  const seq = await nextSequence(env, 'application');
  const reference = `APP-${padNumber(seq, 6)}`;
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO applications (id, reference, user_id, service_category, service_type, service_name, status, renewal_of_application_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
  )
    .bind(id, reference, user.id, service.category, service.code, service.name, renewalOf?.id ?? null, now, now)
    .run();

  // Prefill auto questions from the profile / account.
  const prefill: [string, string][] = [];
  for (const q of service.questions) {
    if (q.type === 'minecraft' && profile.minecraft_username) prefill.push([q.key, profile.minecraft_username]);
    if (q.type === 'discord') prefill.push([q.key, `@${user.discord_username}`]);
  }
  for (const [key, value] of prefill) {
    const question = service.questions.find((q) => q.key === key)!;
    await env.DB.prepare(
      `INSERT INTO application_answers (id, application_id, question_key, question_label, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(application_id, question_key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
      .bind(crypto.randomUUID(), id, key, question.label, value, now, now)
      .run();
  }

  await addEvent(env, { applicationId: id, actorUserId: user.id, eventType: 'created', toStatus: 'draft', note: renewalOf ? `Renewal of ${renewalOf.reference}` : null });
  await audit(env, {
    actorUserId: user.id,
    actorDiscordId: user.discord_user_id,
    action: 'application.created',
    entityType: 'application',
    entityId: id,
    details: { reference, service_type: service.code, renewal_of: renewalOf?.reference ?? null },
  });
  return (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(id).first<ApplicationRow>())!;
}

/** Save a partial set of answers on a draft (or on an application waiting for more information). */
export async function saveAnswers(
  env: Env,
  app: ApplicationRow,
  service: ServiceDef,
  userId: string,
  answers: { question_key: string; value: string | null }[],
): Promise<AnswerRow[]> {
  if (app.status !== 'draft' && app.status !== 'additional_info_required') {
    throw new ApiError(409, 'not_editable', 'This application can no longer be edited.');
  }
  const now = nowIso();
  const statements: D1PreparedStatement[] = [];
  for (const input of answers) {
    const question = service.questions.find((q) => q.key === input.question_key);
    if (!question) {
      throw new ApiError(400, 'unknown_question', `The question "${input.question_key}" is not part of this application.`);
    }
    const value = await normaliseAnswer(env, question, input.value, app, userId);
    if (value === null) {
      statements.push(env.DB.prepare(`DELETE FROM application_answers WHERE application_id = ? AND question_key = ?`).bind(app.id, question.key));
    } else {
      statements.push(
        env.DB.prepare(
          `INSERT INTO application_answers (id, application_id, question_key, question_label, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(application_id, question_key) DO UPDATE SET value = excluded.value, question_label = excluded.question_label, updated_at = excluded.updated_at`,
        ).bind(crypto.randomUUID(), app.id, question.key, question.label, value, now, now),
      );
    }
  }
  statements.push(env.DB.prepare(`UPDATE applications SET updated_at = ? WHERE id = ?`).bind(now, app.id));
  if (statements.length > 0) await env.DB.batch(statements);
  return (await env.DB.prepare(`SELECT * FROM application_answers WHERE application_id = ? ORDER BY created_at ASC`).bind(app.id).all<AnswerRow>()).results ?? [];
}

/** Submit a draft or resubmit after an additional-information request. */
export async function submitApplication(env: Env, actor: { user: UserRow }, app: ApplicationRow): Promise<ApplicationRow> {
  if (app.status !== 'draft' && app.status !== 'additional_info_required') {
    throw new ApiError(409, 'invalid_status', 'Only draft applications or applications waiting for information can be submitted.');
  }
  const wasInfoRequest = app.status === 'additional_info_required';
  const { service } = await effectiveService(env, app);
  if (!service) throw new ApiError(409, 'service_unavailable', 'The service definition for this application is no longer available.');
  if (!wasInfoRequest && !service.active) {
    throw new ApiError(409, 'service_unavailable', 'This service is not open for new applications.');
  }
  const answers = (await env.DB.prepare(`SELECT * FROM application_answers WHERE application_id = ?`).bind(app.id).all<AnswerRow>()).results ?? [];
  const map = answerMap(answers);
  const missing: string[] = [];
  for (const q of service.questions) {
    if (!q.required) continue;
    const value = map[q.key];
    if (q.type === 'checkbox') {
      if (value !== 'true') missing.push(q.label);
    } else if (!value) {
      missing.push(q.label);
    }
  }
  if (missing.length > 0) {
    throw new ApiError(400, 'missing_required_answers', 'Some required questions are not answered.', missing);
  }
  // Re-validate the stored answers against the current definition.
  for (const a of answers) {
    const q = service.questions.find((item) => item.key === a.question_key);
    if (!q) continue;
    await normaliseAnswer(env, q, a.value, app, actor.user.id);
  }

  const now = nowIso();
  const snapshot = wasInfoRequest ? app.form_snapshot ?? JSON.stringify(service) : JSON.stringify(service);
  await env.DB.prepare(
    `UPDATE applications SET status = 'submitted', form_snapshot = ?, submitted_at = COALESCE(submitted_at, ?), updated_at = ? WHERE id = ?`,
  )
    .bind(snapshot, now, now, app.id)
    .run();
  await addEvent(env, {
    applicationId: app.id,
    actorUserId: actor.user.id,
    eventType: wasInfoRequest ? 'info_submitted' : 'submitted',
    fromStatus: app.status,
    toStatus: 'submitted',
  });
  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: wasInfoRequest ? 'application.info_submitted' : 'application.submitted',
    entityType: 'application',
    entityId: app.id,
    details: { reference: app.reference, service_type: app.service_type },
  });
  await notify(env, {
    userId: actor.user.id,
    applicationId: app.id,
    kind: wasInfoRequest ? 'info_submitted' : 'submitted',
    title: wasInfoRequest ? `Additional information received — ${app.reference}` : `Application submitted — ${app.reference}`,
    body: wasInfoRequest
      ? `Thank you. Your additional information for ${app.service_name} (${app.reference}) was received and sent back to an immigration officer.`
      : `Your application ${app.reference} for ${app.service_name} was submitted. An immigration officer will review it. You can follow its progress in your dashboard.`,
    dm: true,
  });
  return (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!;
}

export async function withdrawApplication(env: Env, actor: { user: UserRow }, app: ApplicationRow): Promise<ApplicationRow> {
  if (!OPEN_STATUSES.includes(app.status)) {
    throw new ApiError(409, 'invalid_status', 'Only open applications can be withdrawn.');
  }
  const now = nowIso();
  await env.DB.prepare(`UPDATE applications SET status = 'withdrawn', withdrawn_at = ?, updated_at = ? WHERE id = ?`).bind(now, now, app.id).run();
  await addEvent(env, { applicationId: app.id, actorUserId: actor.user.id, eventType: 'withdrawn', fromStatus: app.status, toStatus: 'withdrawn' });
  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: 'application.withdrawn',
    entityType: 'application',
    entityId: app.id,
    details: { reference: app.reference, previous_status: app.status },
  });
  return (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!;
}

function assertOfficerCanDecide(actor: SessionContext, app: ApplicationRow, service: ServiceDef | null) {
  if (app.user_id === actor.user.id) {
    throw new ApiError(403, 'self_review_forbidden', 'You cannot review or decide your own application.');
  }
  const required = service?.min_reviewer_level ?? 2;
  if (actor.user.role_level < required) {
    throw new ApiError(403, 'insufficient_authority', 'This application needs a Senior Immigration Officer (level 3) or higher.');
  }
}

/** Move a submitted application to "Under Review" and assign the reviewing officer. */
export async function startReview(env: Env, actor: SessionContext, app: ApplicationRow): Promise<ApplicationRow> {
  if (app.status !== 'submitted') {
    throw new ApiError(409, 'invalid_status', 'Only submitted applications can be moved to Under Review.');
  }
  const { service } = await effectiveService(env, app);
  if (app.user_id === actor.user.id) throw new ApiError(403, 'self_review_forbidden', 'You cannot review your own application.');
  const required = service?.min_reviewer_level ?? 2;
  if (actor.user.role_level < required) {
    throw new ApiError(403, 'insufficient_authority', 'This application needs a Senior Immigration Officer (level 3) or higher.');
  }
  const now = nowIso();
  await env.DB.prepare(`UPDATE applications SET status = 'under_review', reviewer_user_id = ?, updated_at = ? WHERE id = ?`).bind(actor.user.id, now, app.id).run();
  await addEvent(env, { applicationId: app.id, actorUserId: actor.user.id, eventType: 'review_started', fromStatus: app.status, toStatus: 'under_review' });
  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: 'application.review_started',
    entityType: 'application',
    entityId: app.id,
    details: { reference: app.reference },
  });
  return (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!;
}

export async function requestAdditionalInfo(env: Env, actor: SessionContext, app: ApplicationRow, message: string): Promise<ApplicationRow> {
  if (!DECIDABLE_STATUSES.includes(app.status)) {
    throw new ApiError(409, 'invalid_status', 'Additional information can only be requested on submitted applications under review.');
  }
  const { service } = await effectiveService(env, app);
  assertOfficerCanDecide(actor, app, service);
  const now = nowIso();
  const text = message.trim();
  await env.DB.batch([
    env.DB.prepare(`UPDATE applications SET status = 'additional_info_required', info_request = ?, info_requested_at = ?, reviewer_user_id = COALESCE(reviewer_user_id, ?), updated_at = ? WHERE id = ?`)
      .bind(text, now, actor.user.id, now, app.id),
    env.DB.prepare(`INSERT INTO application_comments (id, application_id, author_user_id, kind, body, visible_to_applicant, created_at) VALUES (?, ?, ?, 'info_request', ?, 1, ?)`)
      .bind(crypto.randomUUID(), app.id, actor.user.id, text, now),
  ]);
  await addEvent(env, { applicationId: app.id, actorUserId: actor.user.id, eventType: 'info_requested', fromStatus: app.status, toStatus: 'additional_info_required', note: text });
  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: 'application.info_requested',
    entityType: 'application',
    entityId: app.id,
    details: { reference: app.reference, message: text },
  });
  await notify(env, {
    userId: app.user_id,
    applicationId: app.id,
    kind: 'additional_info_required',
    title: `Additional information required — ${app.reference}`,
    body: `An immigration officer needs more information for your ${app.service_name} application ${app.reference}:\n\n${text}\n\nOpen your application in the portal to add the information and submit it again.`,
    dm: true,
  });
  return (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!;
}

export async function addComment(
  env: Env,
  actor: SessionContext,
  app: ApplicationRow,
  body: string,
  internal: boolean,
): Promise<void> {
  const now = nowIso();
  const text = body.trim();
  if (internal) {
    await env.DB.prepare(`INSERT INTO application_comments (id, application_id, author_user_id, kind, body, visible_to_applicant, created_at) VALUES (?, ?, ?, 'internal_note', ?, 0, ?)`)
      .bind(crypto.randomUUID(), app.id, actor.user.id, text, now)
      .run();
    await audit(env, {
      actorUserId: actor.user.id,
      actorDiscordId: actor.user.discord_user_id,
      action: 'application.note_added',
      entityType: 'application',
      entityId: app.id,
      details: { reference: app.reference },
    });
    return;
  }
  await env.DB.prepare(`INSERT INTO application_comments (id, application_id, author_user_id, kind, body, visible_to_applicant, created_at) VALUES (?, ?, ?, 'message', ?, 1, ?)`)
    .bind(crypto.randomUUID(), app.id, actor.user.id, text, now)
    .run();
  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: 'application.message_sent',
    entityType: 'application',
    entityId: app.id,
    details: { reference: app.reference },
  });
  await notify(env, {
    userId: app.user_id,
    applicationId: app.id,
    kind: 'officer_message',
    title: `New message from an immigration officer — ${app.reference}`,
    body: text,
    dm: true,
  });
}

export interface DecisionInput {
  decision: 'approve' | 'reject';
  reason: string;
  validity_days?: number | null;
}

export interface DecisionResult {
  application: ApplicationRow;
  document_id: string | null;
  discord_sync: { status: string; error: string | null; job_id: string } | null;
}

/** Approve or reject an application. Every outcome is written to the audit log. */
export async function decideApplication(env: Env, actor: SessionContext, app: ApplicationRow, input: DecisionInput): Promise<DecisionResult> {
  if (!DECIDABLE_STATUSES.includes(app.status)) {
    throw new ApiError(409, 'invalid_status', 'This application has already been decided or is not open for a decision.');
  }
  const { service } = await effectiveService(env, app);
  if (!service) throw new ApiError(409, 'service_unavailable', 'The service definition for this application is no longer available.');
  assertOfficerCanDecide(actor, app, service);
  const reason = input.reason.trim();

  if (input.decision === 'reject') {
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`UPDATE applications SET status = 'rejected', decided_at = ?, decided_by = ?, decision_reason = ?, reviewer_user_id = COALESCE(reviewer_user_id, ?), updated_at = ? WHERE id = ?`)
        .bind(now, actor.user.id, reason, actor.user.id, now, app.id),
    ]);
    await addEvent(env, { applicationId: app.id, actorUserId: actor.user.id, eventType: 'rejected', fromStatus: app.status, toStatus: 'rejected', note: reason });
    await audit(env, {
      actorUserId: actor.user.id,
      actorDiscordId: actor.user.discord_user_id,
      action: 'application.rejected',
      entityType: 'application',
      entityId: app.id,
      details: { reference: app.reference, service_type: app.service_type, reason },
    });
    await notify(env, {
      userId: app.user_id,
      applicationId: app.id,
      kind: 'rejected',
      title: `Application rejected — ${app.reference}`,
      body: `Your ${app.service_name} application ${app.reference} was rejected.\n\nReason: ${reason}\n\nYou can read the decision in your dashboard.`,
      dedupeKey: `decision-rejected:${app.id}`,
      dm: true,
    });
    return {
      application: (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!,
      document_id: null,
      discord_sync: null,
    };
  }

  // ---------------------------------------------------------------- Approval
  const now = nowIso();
  const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(app.user_id).first<UserRow>();
  if (!user) throw new ApiError(404, 'not_found', 'Applicant account not found.');
  const register = (await getRegisterRecord(env, app.user_id))!;
  const record = register.record;
  if (!record) throw new ApiError(500, 'record_missing', 'Immigration record missing for applicant.');
  const profile = register.profile;
  const answers = answerMap((await env.DB.prepare(`SELECT * FROM application_answers WHERE application_id = ?`).bind(app.id).all<AnswerRow>()).results ?? []);

  const year = new Date(now).getUTCFullYear();
  const docType = service.document_type;
  const prefix = DOI_PREFIX[docType] ?? 'DOC';
  const documentId = crypto.randomUUID();
  const documentNumber = await nextDocumentNumber(env, prefix, year);
  const verifyCode = randomToken(12);
  const docTitle = DOCUMENT_TYPE_LABELS[docType] ?? app.service_name;

  let expiresAt: string | null = null;
  const isVisa = service.category === 'visa';
  const isResidency = service.category === 'residency';
  const isCitizenship = service.category === 'citizenship';
  const isImmigration = isImmigrationCategory(service.category);
  // Visas always expire. Other services expire only when the service sets a validity period
  // (for example a Trade Licence or a Driving Licence).
  const hasValidity = isVisa || (!isCitizenship && !isResidency && service.validity_days !== null);
  if (hasValidity) {
    const baseValidity = app.renewal_of_application_id ? service.renewal_validity_days ?? service.validity_days : service.validity_days;
    const maxValidity = service.max_validity_days ?? baseValidity ?? 3650;
    let validity = input.validity_days ?? baseValidity;
    if (validity === null || validity === undefined) {
      throw new ApiError(400, 'validity_required', isVisa ? 'A validity period is required to approve this visa.' : 'A validity period is required to approve this application.');
    }
    if (!Number.isInteger(validity) || validity < 1 || validity > maxValidity) {
      throw new ApiError(400, 'invalid_validity', `The validity period must be a whole number of days between 1 and ${maxValidity}.`);
    }
    expiresAt = addDaysIso(now, validity);
  }
  const authorityName = authorityOf(service);

  const statements: D1PreparedStatement[] = [];
  // 1. Application
  statements.push(
    env.DB.prepare(`UPDATE applications SET status = 'approved', decided_at = ?, decided_by = ?, decision_reason = ?, reviewer_user_id = COALESCE(reviewer_user_id, ?), updated_at = ? WHERE id = ?`)
      .bind(now, actor.user.id, reason, actor.user.id, now, app.id),
  );
  statements.push(
    env.DB.prepare(`INSERT INTO application_events (id, application_id, actor_user_id, event_type, from_status, to_status, note, created_at) VALUES (?, ?, ?, 'approved', ?, 'approved', ?, ?)`)
      .bind(crypto.randomUUID(), app.id, actor.user.id, app.status, reason, now),
  );

  const holderName = answers.full_name ?? profile?.full_name ?? record.full_name ?? null;
  const holderMinecraft = answers.minecraft_username ?? profile?.minecraft_username ?? '';
  const payload: DocumentPayload = {
    holder_minecraft_username: holderMinecraft,
    holder_full_name: holderName,
    holder_internal_id: record.internal_id,
    discord_username: user.discord_username,
    document_type_label: docTitle,
    service_name: app.service_name,
    route_label: isImmigration ? app.service_name : null,
    conditions: service.conditions ?? [],
    issued_at: now,
    expires_at: expiresAt,
    issuing_authority: authorityName,
    issued_by_title: authorityName,
    verify_code: verifyCode,
    document_number: documentNumber,
    visa_number: null,
    residency_number: null,
    permit_number: null,
  };

  let documentVisaId: string | null = null;
  let documentResidencyId: string | null = null;

  // Old active temporary visas are superseded whenever a new visa is approved, or when
  // the person becomes a permanent resident or citizen. History rows are kept.
  const activeVisas = register.visas.filter((v) => v.status === 'active');

  if (isVisa) {
    const visaId = crypto.randomUUID();
    const visaSeq = await nextSequence(env, 'visa');
    const visaNumber = `VISA-${year}-${padNumber(visaSeq, 6)}`;
    documentVisaId = visaId;
    payload.visa_number = visaNumber;
    // Insert the new visa first: superseded rows point at it (foreign key).
    statements.push(
      env.DB.prepare(
        `INSERT INTO visas (id, user_id, application_id, visa_number, visa_type, status, starts_at, expires_at, conditions, issued_by, issued_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(visaId, user.id, app.id, visaNumber, service.code, now, expiresAt, (service.conditions ?? []).join('\n'), actor.user.id, now, now, now),
    );
    for (const old of activeVisas) {
      statements.push(env.DB.prepare(`UPDATE visas SET status = 'superseded', superseded_by = ?, updated_at = ? WHERE id = ?`).bind(visaId, now, old.id));
    }
    if (activeVisas.length > 0) {
      statements.push(env.DB.prepare(`UPDATE permits SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'active'`).bind(now, user.id));
      statements.push(env.DB.prepare(`UPDATE documents SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'valid' AND visa_id IS NOT NULL`).bind(now, user.id));
    }
    if (docType === 'work_permit') {
      const permitSeq = await nextSequence(env, 'permit');
      const permitNumber = `WRK-${year}-${padNumber(permitSeq, 6)}`;
      payload.permit_number = permitNumber;
      statements.push(
        env.DB.prepare(
          `INSERT INTO permits (id, user_id, visa_id, application_id, permit_number, permit_type, status, starts_at, expires_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'work', 'active', ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), user.id, visaId, app.id, permitNumber, now, expiresAt, now, now),
      );
    }
    statements.push(
      env.DB.prepare(
        `UPDATE immigration_records SET current_visa_id = ?, full_name = COALESCE(full_name, ?), updated_at = ? WHERE user_id = ?`,
      ).bind(visaId, holderName, now, user.id),
    );
  } else if (isResidency) {
    const residencyId = crypto.randomUUID();
    const residencySeq = await nextSequence(env, 'residency');
    const recordNumber = `PR-${year}-${padNumber(residencySeq, 6)}`;
    documentResidencyId = residencyId;
    payload.residency_number = recordNumber;
    const months = service.review_period_months ?? 24;
    const reviewDue = addMonthsIso(now, months);
    const activeResidency = register.residencies.find((r) => r.status === 'active');
    for (const old of activeVisas) {
      statements.push(env.DB.prepare(`UPDATE visas SET status = 'superseded', updated_at = ? WHERE id = ?`).bind(now, old.id));
    }
    if (activeVisas.length > 0) {
      statements.push(env.DB.prepare(`UPDATE permits SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'active'`).bind(now, user.id));
      statements.push(env.DB.prepare(`UPDATE documents SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'valid' AND visa_id IS NOT NULL`).bind(now, user.id));
    }
    // Insert the new residency record first: the superseded row points at it (foreign key).
    statements.push(
      env.DB.prepare(
        `INSERT INTO residencies (id, user_id, application_id, record_number, status, granted_at, review_due_at, granted_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      ).bind(residencyId, user.id, app.id, recordNumber, now, reviewDue, actor.user.id, now, now),
    );
    if (activeResidency) {
      statements.push(env.DB.prepare(`UPDATE residencies SET status = 'superseded', superseded_by = ?, updated_at = ? WHERE id = ?`).bind(residencyId, now, activeResidency.id));
    }
    statements.push(
      env.DB.prepare(
        `UPDATE immigration_records SET residency_status = 'permanent_resident', residency_granted_at = COALESCE(residency_granted_at, ?), current_visa_id = NULL, full_name = COALESCE(full_name, ?), updated_at = ? WHERE user_id = ?`,
      ).bind(now, holderName, now, user.id),
    );
  } else if (isCitizenship) {
    // Citizenship: permanent, never touched by visa expiry.
    for (const old of activeVisas) {
      statements.push(env.DB.prepare(`UPDATE visas SET status = 'superseded', updated_at = ? WHERE id = ?`).bind(now, old.id));
    }
    if (activeVisas.length > 0) {
      statements.push(env.DB.prepare(`UPDATE permits SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'active'`).bind(now, user.id));
      statements.push(env.DB.prepare(`UPDATE documents SET status = 'superseded', updated_at = ? WHERE user_id = ? AND status = 'valid' AND visa_id IS NOT NULL`).bind(now, user.id));
    }
    statements.push(
      env.DB.prepare(
        `UPDATE immigration_records SET citizenship_status = 'citizen', citizenship_route = ?, citizenship_granted_at = COALESCE(citizenship_granted_at, ?), current_visa_id = NULL, full_name = COALESCE(full_name, ?), updated_at = ? WHERE user_id = ?`,
      ).bind(service.code, now, holderName, now, user.id),
    );
  }
  // Other government services (civil registry, business, land, health, education,
  // transport) issue their official document without changing immigration status.

  // 2. Official document record
  statements.push(
    env.DB.prepare(
      `INSERT INTO documents (id, document_number, verify_code, user_id, application_id, visa_id, residency_id, doc_type, title, status, issued_at, expires_at, payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', ?, ?, ?, ?, ?)`,
    ).bind(
      documentId,
      documentNumber,
      verifyCode,
      user.id,
      app.id,
      documentVisaId,
      documentResidencyId,
      docType,
      docTitle,
      now,
      expiresAt,
      JSON.stringify(payload),
      now,
      now,
    ),
  );

  await env.DB.batch(statements);

  // 3. Archive a rendered copy in R2 (non-fatal if it fails; the document is in D1).
  try {
    const docRow = (await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`).bind(documentId).first<DocumentRow>())!;
    const html = renderDocumentHtml(env, docRow);
    const key = `documents/${verifyCode}.html`;
    await env.DOCUMENTS.put(key, html, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
    await env.DB.prepare(`UPDATE documents SET r2_key = ?, updated_at = ? WHERE id = ?`).bind(key, nowIso(), documentId).run();
  } catch (error) {
    console.error('Could not archive document in R2', error);
  }

  await audit(env, {
    actorUserId: actor.user.id,
    actorDiscordId: actor.user.discord_user_id,
    action: 'application.approved',
    entityType: 'application',
    entityId: app.id,
    details: {
      reference: app.reference,
      service_type: app.service_type,
      reason,
      document_number: documentNumber,
      expires_at: expiresAt,
      validity_days: input.validity_days ?? null,
    },
  });

  await notify(env, {
    userId: user.id,
    applicationId: app.id,
    kind: 'approved',
    title: `Application approved — ${app.reference}`,
    body: `Your ${app.service_name} application ${app.reference} was approved.\n\nDocument: ${docTitle} (${documentNumber})${expiresAt ? `\nValid until: ${expiresAt.slice(0, 10)}` : ''}\n\nYou can download your official document from your dashboard.`,
    dedupeKey: `decision-approved:${app.id}`,
    dm: true,
  });

  // 4. Discord role sync for immigration decisions (D1 stays the source of truth;
  // failures are recorded and retryable). Other government services do not change Discord roles.
  const sync = isImmigration
    ? await queueAndRunReconcile(env, {
        userId: user.id,
        applicationId: app.id,
        actorUserId: actor.user.id,
        actorDiscordId: actor.user.discord_user_id,
        source: 'approval',
      })
    : null;

  return {
    application: (await env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(app.id).first<ApplicationRow>())!,
    document_id: documentId,
    discord_sync: sync && sync.jobId ? { status: sync.status, error: sync.error, job_id: sync.jobId } : null,
  };
}

/** Re-run role sync after a role mapping change (called by admin settings update). */
export async function resyncAllUsers(env: Env, actor: { user: UserRow }, obsoleteRoleIds: string[] = []): Promise<{ queued: number }> {
  const users = (
    await env.DB.prepare(`SELECT id FROM users`).all<{ id: string }>()
  ).results ?? [];
  let queued = 0;
  for (const user of users) {
    await queueAndRunReconcile(env, {
      userId: user.id,
      actorUserId: actor.user.id,
      actorDiscordId: actor.user.discord_user_id,
      source: 'mapping_change',
      obsoleteRoleIds,
    });
    queued += 1;
  }
  return { queued };
}

export function serviceSummaryForPublic(service: ServiceDef) {
  return {
    code: service.code,
    category: service.category,
    name: service.name,
    summary: service.summary,
    description: service.description,
    active: service.active,
    order: service.order,
    validity_days: service.validity_days,
    max_validity_days: service.max_validity_days,
    renewal_allowed: service.renewal_allowed,
    renewal_validity_days: service.renewal_validity_days,
    review_period_months: service.review_period_months,
    eligibility: service.eligibility,
    conditions: service.conditions,
    questions: service.questions,
    min_reviewer_level: service.min_reviewer_level,
    role_key: service.role_key,
    document_type: service.document_type,
  };
}


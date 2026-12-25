import type { Env } from '../env';
import {
  DECIDABLE_STATUSES,
  OPEN_STATUSES,
  effectiveService,
  snapshotOf,
} from '../applications';
import { getUploadsForApplication } from '../records';
import type {
  AnswerRow,
  ApplicationEventRow,
  ApplicationRow,
  CommentRow,
  DocumentRow,
  ProfileRow,
  RecordRow,
  UserRow,
} from '../types';
import { publicUser } from '../users';

export interface Viewer {
  id: string;
  role_level: number;
}

export interface ApplicationDetail {
  application: Omit<ApplicationRow, 'form_snapshot'> & { has_snapshot: boolean };
  service: Awaited<ReturnType<typeof effectiveService>>['service'];
  answers: { question_key: string; question_label: string | null; value: string | null }[];
  comments: (CommentRow & { author_name: string | null })[];
  events: (ApplicationEventRow & { actor_name: string | null })[];
  uploads: Awaited<ReturnType<typeof getUploadsForApplication>>;
  documents: DocumentRow[];
  renewal_of: { id: string; reference: string; status: string; service_name: string } | null;
  renewals: { id: string; reference: string; status: string; created_at: string }[];
  applicant: {
    user: ReturnType<typeof publicUser>;
    profile: ProfileRow | null;
    record: RecordRow | null;
  } | null;
  permissions: {
    is_owner: boolean;
    can_edit: boolean;
    can_submit: boolean;
    can_withdraw: boolean;
    can_review: boolean;
    can_decide: boolean;
    min_reviewer_level: number;
    officer_level: number;
  };
}

/**
 * Build the application view. Applicant views never include internal notes,
 * other applicants' data or the frozen form snapshot JSON.
 */
export async function buildApplicationDetail(
  env: Env,
  app: ApplicationRow,
  viewer: Viewer,
  forOfficer: boolean,
): Promise<ApplicationDetail> {
  const { service } = await effectiveService(env, app);
  const isOwner = viewer.id === app.user_id;
  const [answersResult, commentsResult, eventsResult, uploads, documentsResult] = await Promise.all([
    env.DB.prepare(`SELECT question_key, question_label, value FROM application_answers WHERE application_id = ? ORDER BY created_at ASC`).bind(app.id).all<Pick<AnswerRow, 'question_key' | 'question_label' | 'value'>>(),
    env.DB.prepare(
      `SELECT c.*, COALESCE(u.discord_display_name, u.discord_username) AS author_name
       FROM application_comments c LEFT JOIN users u ON u.id = c.author_user_id
       WHERE c.application_id = ? ORDER BY c.created_at ASC`,
    )
      .bind(app.id)
      .all<CommentRow & { author_name: string | null }>(),
    env.DB.prepare(
      `SELECT e.*, COALESCE(u.discord_display_name, u.discord_username) AS actor_name
       FROM application_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.application_id = ? ORDER BY e.created_at ASC`,
    )
      .bind(app.id)
      .all<ApplicationEventRow & { actor_name: string | null }>(),
    getUploadsForApplication(env, app.id),
    env.DB.prepare(`SELECT * FROM documents WHERE application_id = ? ORDER BY issued_at DESC`).bind(app.id).all<DocumentRow>(),
  ]);

  const allComments = commentsResult.results ?? [];
  const comments = forOfficer ? allComments : allComments.filter((c) => c.visible_to_applicant === 1);

  let renewal_of: ApplicationDetail['renewal_of'] = null;
  if (app.renewal_of_application_id) {
    const prev = await env.DB.prepare(`SELECT id, reference, status, service_name FROM applications WHERE id = ?`).bind(app.renewal_of_application_id).first<ApplicationDetail['renewal_of']>();
    renewal_of = prev ?? null;
  }
  const renewals = (await env.DB.prepare(`SELECT id, reference, status, created_at FROM applications WHERE renewal_of_application_id = ? ORDER BY created_at DESC`).bind(app.id).all<ApplicationDetail['renewals'][number]>()).results ?? [];

  let applicant: ApplicationDetail['applicant'] = null;
  if (forOfficer || isOwner) {
    const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(app.user_id).first<UserRow>();
    const profile = await env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(app.user_id).first<ProfileRow>();
    const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(app.user_id).first<RecordRow>();
    if (user) applicant = { user: publicUser(user), profile: profile ?? null, record: record ?? null };
  }

  const minLevel = service?.min_reviewer_level ?? 2;
  const editableStatus = app.status === 'draft' || app.status === 'additional_info_required';
  const { form_snapshot: _omit, ...appRest } = app;

  return {
    application: { ...appRest, has_snapshot: snapshotOf(app) !== null },
    service,
    answers: answersResult.results ?? [],
    comments,
    events: eventsResult.results ?? [],
    uploads,
    documents: documentsResult.results ?? [],
    renewal_of,
    renewals,
    applicant,
    permissions: {
      is_owner: isOwner,
      can_edit: isOwner && editableStatus && service !== null,
      can_submit: isOwner && editableStatus && service !== null,
      can_withdraw: isOwner && OPEN_STATUSES.includes(app.status),
      can_review: forOfficer && !isOwner && viewer.role_level >= minLevel,
      can_decide: forOfficer && !isOwner && viewer.role_level >= minLevel && DECIDABLE_STATUSES.includes(app.status),
      min_reviewer_level: minLevel,
      officer_level: viewer.role_level,
    },
  };
}

// Row types for D1 queries. Timestamps are ISO strings.

export interface UserRow {
  id: string;
  discord_user_id: string;
  discord_username: string;
  discord_display_name: string | null;
  discord_avatar: string | null;
  role_level: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface ProfileRow {
  user_id: string;
  minecraft_username: string | null;
  full_name: string | null;
  onboarding_complete: number;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  csrf_token: string;
  created_at: string;
  expires_at: string;
  ip: string | null;
  user_agent: string | null;
}

export interface RecordRow {
  id: string;
  user_id: string;
  internal_id: string;
  full_name: string | null;
  citizenship_status: 'none' | 'citizen';
  citizenship_route: string | null;
  citizenship_granted_at: string | null;
  residency_status: 'none' | 'permanent_resident';
  residency_granted_at: string | null;
  current_visa_id: string | null;
  discord_sync_status: 'not_required' | 'pending' | 'synced' | 'failed';
  discord_sync_error: string | null;
  discord_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplicationRow {
  id: string;
  reference: string;
  user_id: string;
  service_category: 'citizenship' | 'visa' | 'residency';
  service_type: string;
  service_name: string;
  status: string;
  form_snapshot: string | null;
  renewal_of_application_id: string | null;
  reviewer_user_id: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_reason: string | null;
  info_request: string | null;
  info_requested_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnswerRow {
  id: string;
  application_id: string;
  question_key: string;
  question_label: string | null;
  value: string | null;
  created_at: string;
  updated_at: string;
}

export interface VisaRow {
  id: string;
  user_id: string;
  application_id: string;
  visa_number: string;
  visa_type: string;
  status: 'active' | 'expired' | 'superseded' | 'revoked';
  starts_at: string;
  expires_at: string;
  conditions: string | null;
  issued_by: string | null;
  issued_at: string;
  superseded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResidencyRow {
  id: string;
  user_id: string;
  application_id: string;
  record_number: string;
  status: 'active' | 'superseded' | 'revoked';
  granted_at: string;
  review_due_at: string | null;
  granted_by: string | null;
  superseded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PermitRow {
  id: string;
  user_id: string;
  visa_id: string;
  application_id: string;
  permit_number: string;
  permit_type: string;
  status: 'active' | 'expired' | 'superseded' | 'revoked';
  starts_at: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface DocumentRow {
  id: string;
  document_number: string;
  verify_code: string;
  user_id: string;
  application_id: string;
  visa_id: string | null;
  residency_id: string | null;
  doc_type: string;
  title: string;
  status: 'valid' | 'expired' | 'revoked' | 'superseded';
  issued_at: string;
  expires_at: string | null;
  r2_key: string | null;
  payload: string;
  created_at: string;
  updated_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  application_id: string | null;
  kind: string;
  title: string;
  body: string;
  dedupe_key: string | null;
  read_at: string | null;
  created_at: string;
}

export interface SyncJobRow {
  id: string;
  user_id: string;
  application_id: string | null;
  kind: 'reconcile_roles' | 'send_dm';
  dedupe_key: string | null;
  payload: string | null;
  status: 'pending' | 'processing' | 'done' | 'failed';
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoleMappingRow {
  key: string;
  label: string;
  description: string | null;
  role_id: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface UploadRow {
  id: string;
  user_id: string;
  application_id: string | null;
  r2_key: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export interface ApplicationEventRow {
  id: string;
  application_id: string;
  actor_user_id: string | null;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: string;
}

export interface CommentRow {
  id: string;
  application_id: string;
  author_user_id: string | null;
  kind: 'internal_note' | 'message' | 'info_request' | 'system';
  body: string;
  visible_to_applicant: number;
  created_at: string;
}

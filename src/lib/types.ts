// Shared frontend types for API responses.

export type QuestionType = 'text' | 'textarea' | 'select' | 'checkbox' | 'number' | 'date' | 'discord' | 'minecraft' | 'file';

export interface QuestionDef {
  key: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  help?: string;
  max_length?: number;
}

export interface ServiceDef {
  code: string;
  category: string;
  authority?: string;
  name: string;
  summary: string;
  description: string;
  active: boolean;
  order: number;
  validity_days: number | null;
  max_validity_days: number | null;
  renewal_allowed: boolean;
  renewal_validity_days: number | null;
  review_period_months: number | null;
  eligibility: string[];
  conditions: string[];
  questions: QuestionDef[];
  role_key?: string | null;
  document_type?: string;
  min_reviewer_level?: number;
}

export interface PublicConfig {
  authority: { name: string; kingdom: string; flag: string };
  government?: { name: string; kingdom: string; flag: string };
  services: ServiceDef[];
  reminders: { days: number[]; info_request_days: number };
  demo_mode?: boolean;
}

export interface Department {
  slug: string;
  name: string;
  lead: string;
  description: string;
  responsibilities: string[];
  categories: string[];
  email: string;
  address: string;
  hours: string;
}

export interface NewsItem {
  slug: string;
  title: string;
  date: string;
  department: string;
  summary: string;
  body: string[];
}

export interface LawItem {
  chapter: string;
  title: string;
  year: number;
  summary: string;
}

export interface Office {
  name: string;
  department: string;
  address: string;
  hours: string;
  email: string;
}

export interface PublicContent {
  government: { name: string; motto: string };
  departments: Department[];
  news: NewsItem[];
  laws: LawItem[];
  offices: Office[];
}

export type SettingSource = 'settings' | 'environment' | 'none';

export interface IntegrationStatus {
  fields: {
    discord_client_id: { value: string; source: SettingSource };
    discord_guild_id: { value: string; source: SettingSource };
    king_discord_id: { value: string; source: SettingSource };
    discord_client_secret: { stored: boolean; configured: boolean; source: SettingSource };
    discord_bot_token: { stored: boolean; configured: boolean; source: SettingSource };
  };
  discord_ready: boolean;
  bot_ready: boolean;
}

export interface SetupStatus {
  needs_setup: boolean;
  users: number;
  discord_configured: boolean;
  demo_mode: boolean;
}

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

export interface NotificationItem {
  id: string;
  application_id: string | null;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface DocumentSummary {
  id: string;
  document_number: string;
  doc_type: string;
  title: string;
  status: string;
  issued_at: string;
  expires_at: string | null;
  verify_code: string;
}

export interface DashboardData {
  user: {
    id: string;
    discord_user_id: string;
    discord_username: string;
    discord_display_name: string | null;
    discord_avatar: string | null;
    role_level: number;
  };
  csrf_token: string;
  profile: { minecraft_username: string | null; full_name: string | null; onboarding_complete: boolean };
  record: {
    internal_id: string;
    full_name: string | null;
    citizenship_status: 'none' | 'citizen';
    citizenship_route: string | null;
    citizenship_route_name: string | null;
    citizenship_granted_at: string | null;
    residency_status: 'none' | 'permanent_resident';
    residency_granted_at: string | null;
    discord_sync_status: string;
    discord_sync_error: string | null;
    discord_synced_at: string | null;
  } | null;
  current_visa: {
    id: string;
    visa_number: string;
    visa_type: string;
    service_name: string;
    starts_at: string;
    expires_at: string;
    conditions: string | null;
  } | null;
  residency: { id: string; record_number: string; granted_at: string; review_due_at: string | null } | null;
  applications: ApplicationSummary[];
  notifications: NotificationItem[];
  unread_count: number;
  documents: DocumentSummary[];
  latest_sync: { status: string; attempts: number; last_error: string | null; updated_at: string } | null;
}

export interface CommentItem {
  id: string;
  author_user_id: string | null;
  kind: 'internal_note' | 'message' | 'info_request' | 'system';
  body: string;
  visible_to_applicant: number;
  created_at: string;
  author_name?: string | null;
}

export interface EventItem {
  id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: string;
  actor_name: string | null;
}

export interface UploadItem {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export interface ApplicationDetailData {
  application: {
    id: string;
    reference: string;
    user_id: string;
    service_category: string;
    service_type: string;
    service_name: string;
    status: string;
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
    has_snapshot: boolean;
  };
  service: ServiceDef | null;
  answers: { question_key: string; question_label: string | null; value: string | null }[];
  comments: CommentItem[];
  events: EventItem[];
  uploads: UploadItem[];
  documents: DocumentSummary[];
  renewal_of: { id: string; reference: string; status: string; service_name: string } | null;
  renewals: { id: string; reference: string; status: string; created_at: string }[];
  applicant: {
    user: { id: string; discord_user_id: string; discord_username: string; discord_display_name: string | null; role_level: number };
    profile: { minecraft_username: string | null; full_name: string | null } | null;
    record: {
      internal_id: string;
      citizenship_status: string;
      residency_status: string;
      discord_sync_status: string;
      discord_sync_error: string | null;
      discord_synced_at: string | null;
    } | null;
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
  sync_jobs?: SyncJobItem[];
  sync_state?: { discord_sync_status: string; discord_sync_error: string | null; discord_synced_at: string | null } | null;
  decision_result?: { document_id: string | null; discord_sync: { status: string; error: string | null; job_id: string } | null };
}

export interface SyncJobItem {
  id: string;
  user_id: string;
  application_id: string | null;
  kind: string;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminApplicationItem {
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
  reviewer_user_id: string | null;
  min_reviewer_level: number;
  sensitive: boolean;
  decidable: boolean;
  applicant: {
    user_id: string;
    discord_user_id: string;
    discord_username: string;
    discord_display_name: string | null;
    minecraft_username: string | null;
    full_name: string | null;
  };
}

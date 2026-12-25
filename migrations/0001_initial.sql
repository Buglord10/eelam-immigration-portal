-- Kingdom of Eelam Immigration and Citizenship Portal
-- Initial schema. All timestamps are ISO-8601 UTC strings (YYYY-MM-DDTHH:MM:SS.sssZ).
-- History is append-only where it matters: visas, residencies, permits, documents,
-- application_events, notifications and audit_logs are never deleted when status changes.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- People and sessions
-- ---------------------------------------------------------------------------

-- One row per Discord account that has signed in. The Discord user ID is the
-- stable external identifier; usernames are display data only.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL UNIQUE,
  discord_username TEXT NOT NULL,
  discord_display_name TEXT,
  discord_avatar TEXT,
  -- 1 Applicant, 2 Immigration Officer, 3 Senior Immigration Officer, 4 King / Super Administrator
  role_level INTEGER NOT NULL DEFAULT 1 CHECK (role_level BETWEEN 1 AND 4),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

-- Applicant profile completed during onboarding (Minecraft username is required).
CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  minecraft_username TEXT,
  full_name TEXT,
  onboarding_complete INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_complete IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_profiles_minecraft_unique
  ON profiles (lower(minecraft_username))
  WHERE minecraft_username IS NOT NULL;

-- Server-side sessions. Only a SHA-256 hash of the session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- Officer records (who granted authority, when). users.role_level is the value
-- that is enforced; this table keeps the administrative record.
CREATE TABLE officers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  granted_by TEXT REFERENCES users(id),
  granted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Immigration register
-- ---------------------------------------------------------------------------

-- One register record per person. Never deleted. Internal ID is permanent.
CREATE TABLE immigration_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  internal_id TEXT NOT NULL UNIQUE,
  full_name TEXT,
  citizenship_status TEXT NOT NULL DEFAULT 'none' CHECK (citizenship_status IN ('none', 'citizen')),
  citizenship_route TEXT,
  citizenship_granted_at TEXT,
  residency_status TEXT NOT NULL DEFAULT 'none' CHECK (residency_status IN ('none', 'permanent_resident')),
  residency_granted_at TEXT,
  current_visa_id TEXT,
  discord_sync_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (discord_sync_status IN ('not_required', 'pending', 'synced', 'failed')),
  discord_sync_error TEXT,
  discord_synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_records_internal_id ON immigration_records (internal_id);

-- Concurrency-safe counters for human-readable numbers (application references, visa numbers, ...).
CREATE TABLE sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  service_category TEXT NOT NULL CHECK (service_category IN ('citizenship', 'visa', 'residency')),
  service_type TEXT NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'draft', 'submitted', 'under_review', 'additional_info_required',
    'approved', 'rejected', 'expired', 'withdrawn'
  )),
  -- Frozen copy of the service definition (questions, eligibility, validity) at submission time.
  form_snapshot TEXT,
  renewal_of_application_id TEXT REFERENCES applications(id),
  reviewer_user_id TEXT REFERENCES users(id),
  submitted_at TEXT,
  decided_at TEXT,
  decided_by TEXT REFERENCES users(id),
  decision_reason TEXT,
  info_request TEXT,
  info_requested_at TEXT,
  withdrawn_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_applications_user ON applications (user_id, created_at DESC);
CREATE INDEX idx_applications_status ON applications (status);
CREATE INDEX idx_applications_type ON applications (service_type, status);
CREATE INDEX idx_applications_submitted ON applications (submitted_at DESC);

-- Answers to dynamically configured questions. `value` stores text, JSON for multi-select,
-- or the upload ID for file questions.
CREATE TABLE application_answers (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL,
  question_label TEXT,
  value TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (application_id, question_key)
);

-- Append-only status and decision history for each application.
CREATE TABLE application_events (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_application ON application_events (application_id, created_at);

-- Officer notes and messages. Internal notes are never returned to applicants.
CREATE TABLE application_comments (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('internal_note', 'message', 'info_request', 'system')),
  body TEXT NOT NULL,
  visible_to_applicant INTEGER NOT NULL DEFAULT 0 CHECK (visible_to_applicant IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_comments_application ON application_comments (application_id, created_at);

-- Supporting uploads stored in R2. Access is only through authorised API routes.
CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  application_id TEXT REFERENCES applications(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_uploads_application ON uploads (application_id);

-- ---------------------------------------------------------------------------
-- Immigration status records (history preserved: rows are superseded, not deleted)
-- ---------------------------------------------------------------------------

CREATE TABLE visas (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  visa_number TEXT NOT NULL UNIQUE,
  visa_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'superseded', 'revoked')),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  conditions TEXT,
  issued_by TEXT REFERENCES users(id),
  issued_at TEXT NOT NULL,
  superseded_by TEXT REFERENCES visas(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_visas_user ON visas (user_id, issued_at DESC);
CREATE INDEX idx_visas_status_expiry ON visas (status, expires_at);

-- Work authorisation records issued together with a Work Permit (visa_type = 'work_permit').
CREATE TABLE permits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  visa_id TEXT NOT NULL REFERENCES visas(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  permit_number TEXT NOT NULL UNIQUE,
  permit_type TEXT NOT NULL DEFAULT 'work',
  status TEXT NOT NULL CHECK (status IN ('active', 'superseded', 'expired', 'revoked')),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_permits_user ON permits (user_id, created_at DESC);

CREATE TABLE residencies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  record_number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'superseded', 'revoked')),
  granted_at TEXT NOT NULL,
  review_due_at TEXT,
  granted_by TEXT REFERENCES users(id),
  superseded_by TEXT REFERENCES residencies(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_residencies_user ON residencies (user_id, granted_at DESC);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  -- Unique key used by scheduled jobs so repeated runs never duplicate a notification.
  dedupe_key TEXT UNIQUE,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Discord integration
-- ---------------------------------------------------------------------------

CREATE TABLE discord_role_mappings (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT,
  role_id TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id)
);

-- Queue of Discord operations. Failed jobs are retried by the cron trigger or by an officer.
CREATE TABLE discord_sync_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reconcile_roles', 'send_dm')),
  dedupe_key TEXT UNIQUE,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  last_error TEXT,
  next_attempt_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_status ON discord_sync_jobs (status, next_attempt_at);
CREATE INDEX idx_jobs_user ON discord_sync_jobs (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Documents, settings, audit, rate limits
-- ---------------------------------------------------------------------------

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  document_number TEXT NOT NULL UNIQUE,
  verify_code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  visa_id TEXT REFERENCES visas(id),
  residency_id TEXT REFERENCES residencies(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'citizenship_certificate', 'visitor_visa', 'business_visa',
    'diplomatic_visa', 'work_permit', 'permanent_residency_certificate'
  )),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'expired', 'revoked', 'superseded')),
  issued_at TEXT NOT NULL,
  expires_at TEXT,
  r2_key TEXT,
  -- Snapshot of the data printed on the document at issue time.
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_documents_user ON documents (user_id, issued_at DESC);
CREATE INDEX idx_documents_visa ON documents (visa_id);
CREATE INDEX idx_documents_residency ON documents (residency_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  actor_discord_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_entity ON audit_logs (entity_type, entity_id);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

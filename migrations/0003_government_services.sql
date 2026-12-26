-- Government-wide services: extend applications.service_category and documents.doc_type
-- beyond immigration (civil registry, business, land, health, education, transport).
--
-- SQLite cannot change a CHECK constraint in place, so both tables are rebuilt.
-- D1 keeps foreign keys on inside a migration and PRAGMA defer_foreign_keys does not
-- stop ON DELETE CASCADE or SET NULL, so every referencing table is copied to a
-- backup table before the rebuild and restored afterwards. Deletion and restore
-- follow foreign key order, so no constraint is violated at commit time.

PRAGMA defer_foreign_keys = true;

-- 1. Back up every table that references applications (directly or through visas).
CREATE TABLE _bak_app_answers AS SELECT * FROM application_answers;
CREATE TABLE _bak_app_events AS SELECT * FROM application_events;
CREATE TABLE _bak_app_comments AS SELECT * FROM application_comments;
CREATE TABLE _bak_uploads AS SELECT * FROM uploads;
CREATE TABLE _bak_notifications AS SELECT * FROM notifications;
CREATE TABLE _bak_sync_jobs AS SELECT * FROM discord_sync_jobs;
CREATE TABLE _bak_visas AS SELECT * FROM visas;
CREATE TABLE _bak_permits AS SELECT * FROM permits;
CREATE TABLE _bak_residencies AS SELECT * FROM residencies;
CREATE TABLE _bak_documents AS SELECT * FROM documents;

-- 2. Empty the referencing tables in child-first order.
DELETE FROM permits;
DELETE FROM documents;
DELETE FROM residencies;
DELETE FROM visas;
DELETE FROM uploads;
DELETE FROM notifications;
DELETE FROM discord_sync_jobs;
DELETE FROM application_answers;
DELETE FROM application_events;
DELETE FROM application_comments;

-- 3. Rebuild applications with the wider category list.
CREATE TABLE applications_new (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  service_category TEXT NOT NULL CHECK (service_category IN (
    'citizenship', 'visa', 'residency',
    'civil', 'business', 'land', 'health', 'education', 'transport'
  )),
  service_type TEXT NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'draft', 'submitted', 'under_review', 'additional_info_required',
    'approved', 'rejected', 'expired', 'withdrawn'
  )),
  form_snapshot TEXT,
  renewal_of_application_id TEXT REFERENCES applications_new(id),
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
INSERT INTO applications_new (
  id, reference, user_id, service_category, service_type, service_name, status,
  form_snapshot, renewal_of_application_id, reviewer_user_id, submitted_at,
  decided_at, decided_by, decision_reason, info_request, info_requested_at,
  withdrawn_at, created_at, updated_at
)
SELECT
  id, reference, user_id, service_category, service_type, service_name, status,
  form_snapshot, renewal_of_application_id, reviewer_user_id, submitted_at,
  decided_at, decided_by, decision_reason, info_request, info_requested_at,
  withdrawn_at, created_at, updated_at
FROM applications;
DROP TABLE applications;
ALTER TABLE applications_new RENAME TO applications;

CREATE INDEX idx_applications_user ON applications (user_id, created_at DESC);
CREATE INDEX idx_applications_status ON applications (status);
CREATE INDEX idx_applications_type ON applications (service_type, status);
CREATE INDEX idx_applications_submitted ON applications (submitted_at DESC);

-- 4. Rebuild documents with the wider document type list.
CREATE TABLE documents_new (
  id TEXT PRIMARY KEY,
  document_number TEXT NOT NULL UNIQUE,
  verify_code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  application_id TEXT NOT NULL REFERENCES applications(id),
  visa_id TEXT REFERENCES visas(id),
  residency_id TEXT REFERENCES residencies(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'citizenship_certificate', 'visitor_visa', 'business_visa',
    'diplomatic_visa', 'work_permit', 'permanent_residency_certificate',
    'birth_certificate', 'marriage_certificate', 'name_change_certificate',
    'business_registration_certificate', 'trade_licence',
    'land_title_record', 'property_registration_certificate',
    'health_card', 'school_enrolment_letter', 'student_card',
    'driving_licence', 'vehicle_registration_certificate'
  )),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'expired', 'revoked', 'superseded')),
  issued_at TEXT NOT NULL,
  expires_at TEXT,
  r2_key TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
DROP TABLE documents;
ALTER TABLE documents_new RENAME TO documents;

CREATE INDEX idx_documents_user ON documents (user_id, issued_at DESC);
CREATE INDEX idx_documents_visa ON documents (visa_id);
CREATE INDEX idx_documents_residency ON documents (residency_id);

-- 5. Restore the backed-up rows in parent-first order.
INSERT INTO visas SELECT * FROM _bak_visas;
INSERT INTO residencies SELECT * FROM _bak_residencies;
INSERT INTO uploads SELECT * FROM _bak_uploads;
INSERT INTO notifications SELECT * FROM _bak_notifications;
INSERT INTO discord_sync_jobs SELECT * FROM _bak_sync_jobs;
INSERT INTO application_answers SELECT * FROM _bak_app_answers;
INSERT INTO application_events SELECT * FROM _bak_app_events;
INSERT INTO application_comments SELECT * FROM _bak_app_comments;
INSERT INTO documents SELECT * FROM _bak_documents;
INSERT INTO permits SELECT * FROM _bak_permits;

-- 6. Drop the backup tables.
DROP TABLE _bak_permits;
DROP TABLE _bak_documents;
DROP TABLE _bak_residencies;
DROP TABLE _bak_visas;
DROP TABLE _bak_sync_jobs;
DROP TABLE _bak_notifications;
DROP TABLE _bak_uploads;
DROP TABLE _bak_app_comments;
DROP TABLE _bak_app_events;
DROP TABLE _bak_app_answers;

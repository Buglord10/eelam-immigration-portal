import type { Env } from './env';
import type {
  ApplicationRow,
  DocumentRow,
  PermitRow,
  ProfileRow,
  RecordRow,
  ResidencyRow,
  SyncJobRow,
  UploadRow,
  UserRow,
  VisaRow,
} from './types';

export type ImmigrationRecordRow = RecordRow;

export interface RegisterRecord {
  user: UserRow;
  profile: ProfileRow | null;
  record: RecordRow | null;
  visas: VisaRow[];
  residencies: ResidencyRow[];
  permits: PermitRow[];
  documents: DocumentRow[];
  applications: ApplicationRow[];
  syncJobs: SyncJobRow[];
}

/** Full immigration register view for one person, including historical records. */
export async function getRegisterRecord(env: Env, userId: string): Promise<RegisterRecord | null> {
  const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first<UserRow>();
  if (!user) return null;
  const [profile, record, visas, residencies, permits, documents, applications, syncJobs] = await Promise.all([
    env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(userId).first<ProfileRow>(),
    env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(userId).first<RecordRow>(),
    env.DB.prepare(`SELECT * FROM visas WHERE user_id = ? ORDER BY issued_at DESC`).bind(userId).all<VisaRow>(),
    env.DB.prepare(`SELECT * FROM residencies WHERE user_id = ? ORDER BY granted_at DESC`).bind(userId).all<ResidencyRow>(),
    env.DB.prepare(`SELECT * FROM permits WHERE user_id = ? ORDER BY created_at DESC`).bind(userId).all<PermitRow>(),
    env.DB.prepare(`SELECT * FROM documents WHERE user_id = ? ORDER BY issued_at DESC`).bind(userId).all<DocumentRow>(),
    env.DB.prepare(`SELECT * FROM applications WHERE user_id = ? AND status != 'draft' ORDER BY created_at DESC`).bind(userId).all<ApplicationRow>(),
    env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 15`).bind(userId).all<SyncJobRow>(),
  ]);
  return {
    user,
    profile: profile ?? null,
    record: record ?? null,
    visas: visas.results ?? [],
    residencies: residencies.results ?? [],
    permits: permits.results ?? [],
    documents: documents.results ?? [],
    applications: applications.results ?? [],
    syncJobs: syncJobs.results ?? [],
  };
}

export interface UploadView {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export async function getUploadsForApplication(env: Env, applicationId: string): Promise<UploadView[]> {
  const result = await env.DB.prepare(
    `SELECT id, filename, content_type, size, created_at FROM uploads WHERE application_id = ? ORDER BY created_at ASC`,
  )
    .bind(applicationId)
    .all<UploadView>();
  return result.results ?? [];
}

export type { UploadRow };

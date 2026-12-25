import type { Env } from './env';
import { nowIso } from './http';
import type { ImmigrationRecordRow } from './records';
import type { ProfileRow, UserRow } from './types';

/** Generate the next value of a named sequence, e.g. APP-000001. */
export async function nextSequence(env: Env, name: string): Promise<number> {
  const row = await env.DB.prepare(
    `INSERT INTO sequences (name, value) VALUES (?, 1)
     ON CONFLICT(name) DO UPDATE SET value = sequences.value + 1
     RETURNING value`,
  )
    .bind(name)
    .first<{ value: number }>();
  return row?.value ?? 1;
}

export function padNumber(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

export async function nextDocumentNumber(env: Env, prefix: string, year: number): Promise<string> {
  const seq = await nextSequence(env, `document:${prefix}:${year}`);
  return `KOE-${prefix}-${year}-${padNumber(seq, 6)}`;
}

/**
 * Create the profile and immigration register record for a user when needed.
 * Uses INSERT OR IGNORE so parallel logins cannot create duplicates.
 */
export async function ensureUserRecords(env: Env, user: UserRow): Promise<{ profile: ProfileRow; record: ImmigrationRecordRow }> {
  const now = nowIso();
  await env.DB.prepare(`INSERT OR IGNORE INTO profiles (user_id, onboarding_complete, created_at, updated_at) VALUES (?, 0, ?, ?)`)
    .bind(user.id, now, now)
    .run();

  const existing = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(user.id).first<ImmigrationRecordRow>();
  if (existing) {
    const profile = await env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>();
    return { profile: profile!, record: existing };
  }
  const seq = await nextSequence(env, 'internal_id');
  const internalId = `KOE-${now.slice(0, 4)}-${padNumber(seq, 6)}`;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO immigration_records (id, user_id, internal_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), user.id, internalId, now, now)
    .run();
  const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(user.id).first<ImmigrationRecordRow>();
  const profile = await env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>();
  return { profile: profile!, record: record! };
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    discord_user_id: user.discord_user_id,
    discord_username: user.discord_username,
    discord_display_name: user.discord_display_name,
    discord_avatar: user.discord_avatar,
    role_level: user.role_level,
    created_at: user.created_at,
    last_login_at: user.last_login_at,
  };
}

// Local demo mode. Enabled only when DEMO_MODE=true (set in .dev.vars, never in production).
// It lets people try the portal without a Discord application or Cloudflare account.
import { createDraftApplication, saveAnswers, submitApplication } from './applications';
import { getService } from './config';
import type { Env } from './env';
import { nowIso } from './http';
import type { ApplicationRow, ProfileRow, RecordRow, UserRow } from './types';
import { ensureUserRecords } from './users';

export const DEMO_SEED_SETTING = 'demo_seed_v2';

export type DemoPersonaKey = 'applicant' | 'officer' | 'senior' | 'king';

export interface DemoPersona {
  key: DemoPersonaKey;
  userId: string;
  discordId: string;
  username: string;
  displayName: string;
  level: 1 | 2 | 3 | 4;
  title: string | null;
  minecraft: string;
  fullName: string;
}

export const DEMO_PERSONAS: Record<DemoPersonaKey, DemoPersona> = {
  applicant: {
    key: 'applicant',
    userId: 'demo-applicant',
    discordId: 'demo-applicant',
    username: 'alex_applicant',
    displayName: 'Alex Applicant',
    level: 1,
    title: null,
    minecraft: 'AlexApplicant',
    fullName: 'Alex Applicant',
  },
  officer: {
    key: 'officer',
    userId: 'demo-officer',
    discordId: 'demo-officer',
    username: 'morgan_officer',
    displayName: 'Morgan Officer',
    level: 2,
    title: 'Immigration Officer',
    minecraft: 'OfficerMorgan',
    fullName: 'Morgan Officer',
  },
  senior: {
    key: 'senior',
    userId: 'demo-senior',
    discordId: 'demo-senior',
    username: 'sofia_senior',
    displayName: 'Sofia Senior',
    level: 3,
    title: 'Senior Immigration Officer',
    minecraft: 'SeniorSofia',
    fullName: 'Sofia Senior',
  },
  king: {
    key: 'king',
    userId: 'demo-king',
    discordId: 'demo-king',
    username: 'king_eelam',
    displayName: 'King Eelam',
    level: 4,
    title: 'King / Super Administrator',
    minecraft: 'KingEelam',
    fullName: 'King Eelam',
  },
};

export function isDemoMode(env: Env): boolean {
  return env.DEMO_MODE === 'true';
}

export function demoPersona(key: string): DemoPersona | null {
  return (DEMO_PERSONAS as Record<string, DemoPersona>)[key] ?? null;
}

/** Create or update a demo account and its register record. Idempotent. */
async function ensureDemoAccount(env: Env, persona: Omit<DemoPersona, 'key' | 'level' | 'title'> & { level: number; title: string | null }): Promise<UserRow> {
  const now = nowIso();
  const existing = await env.DB.prepare(`SELECT * FROM users WHERE discord_user_id = ?`).bind(persona.discordId).first<UserRow>();
  if (existing) {
    await env.DB.prepare(
      `UPDATE users SET discord_username = ?, discord_display_name = ?, role_level = ?, last_login_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(persona.username, persona.displayName, persona.level, now, now, existing.id)
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO users (id, discord_user_id, discord_username, discord_display_name, discord_avatar, role_level, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    )
      .bind(persona.userId, persona.discordId, persona.username, persona.displayName, persona.level, now, now, now)
      .run();
  }
  const user = (await env.DB.prepare(`SELECT * FROM users WHERE discord_user_id = ?`).bind(persona.discordId).first<UserRow>())!;
  await ensureUserRecords(env, user);
  await env.DB.prepare(
    `UPDATE profiles SET minecraft_username = ?, full_name = ?, onboarding_complete = 1, updated_at = ? WHERE user_id = ?`,
  )
    .bind(persona.minecraft, persona.fullName, now, user.id)
    .run();
  await env.DB.prepare(`UPDATE immigration_records SET full_name = COALESCE(full_name, ?), updated_at = ? WHERE user_id = ?`)
    .bind(persona.fullName, now, user.id)
    .run();

  if (persona.level >= 2) {
    const officer = await env.DB.prepare(`SELECT id FROM officers WHERE user_id = ?`).bind(user.id).first<{ id: string }>();
    if (officer) {
      await env.DB.prepare(`UPDATE officers SET active = 1, title = ?, updated_at = ? WHERE user_id = ?`).bind(persona.title, now, user.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO officers (id, user_id, title, active, granted_by, granted_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)`,
      )
        .bind(crypto.randomUUID(), user.id, persona.title, user.id, now, now)
        .run();
    }
  }
  return (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(user.id).first<UserRow>())!;
}

/** Sign in a demo persona without Discord. Returns the demo user row. */
export async function ensureDemoUser(env: Env, persona: DemoPersona): Promise<UserRow> {
  return ensureDemoAccount(env, persona);
}

async function createSubmittedApplication(
  env: Env,
  user: UserRow,
  serviceCode: string,
  answers: Record<string, string>,
): Promise<ApplicationRow | null> {
  const existing = await env.DB.prepare(
    `SELECT id FROM applications WHERE user_id = ? AND service_type = ? LIMIT 1`,
  )
    .bind(user.id, serviceCode)
    .first<{ id: string }>();
  if (existing) return null;

  const service = await getService(env, serviceCode);
  if (!service) return null;
  const { profile, record } = await ensureUserRecords(env, user);
  const profileRow = (await env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(user.id).first<ProfileRow>()) ?? profile;
  let app = await createDraftApplication(env, user, profileRow, record as unknown as RecordRow, service);
  await saveAnswers(
    env,
    app,
    service,
    user.id,
    Object.entries(answers).map(([question_key, value]) => ({ question_key, value })),
  );
  app = await submitApplication(env, { user }, app);
  return app;
}

function isoDate(daysFromNow: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

/**
 * Fill the local demo database with a few submitted applications so the officer
 * area and the applicant dashboard have content. Runs at most once.
 */
export async function ensureDemoSeed(env: Env): Promise<void> {
  const seeded = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(DEMO_SEED_SETTING).first<{ value: string }>();
  if (seeded) return;

  const priya = await ensureDemoAccount(env, {
    userId: 'demo-priya',
    discordId: 'demo-priya',
    username: 'priya_builds',
    displayName: 'Priya Perera',
    level: 1,
    title: null,
    minecraft: 'PriyaBuilds',
    fullName: 'Priya Perera',
  });
  const noor = await ensureDemoAccount(env, {
    userId: 'demo-noor',
    discordId: 'demo-noor',
    username: 'noor_hassan',
    displayName: 'Noor Hassan',
    level: 1,
    title: null,
    minecraft: 'NoorCrafts',
    fullName: 'Noor Hassan',
  });
  const alex = await ensureDemoAccount(env, DEMO_PERSONAS.applicant);

  // Applicant Alex: a Visitor Visa application waiting for review.
  await createSubmittedApplication(env, alex, 'visa_visitor', {
    full_name: 'Alex Applicant',
    minecraft_username: 'AlexApplicant',
    discord_account: '@alex_applicant',
    purpose_of_visit: 'Tourism and sightseeing in the Royal Capital for one week.',
    intended_arrival_date: isoDate(14),
    intended_departure_date: isoDate(21),
    accommodation: 'Royal Capital Guest House',
    declaration: 'true',
  });

  // Alex: a Health Card application from the Ministry of Health (a general government service).
  await createSubmittedApplication(env, alex, 'health_card', {
    full_name: 'Alex Applicant',
    minecraft_username: 'AlexApplicant',
    discord_account: '@alex_applicant',
    date_of_birth: '2004-05-12',
    home_address: '14 Harbour Lane, Royal Capital',
    emergency_contact: 'Sam Applicant (@sam_applicant)',
    declaration: 'true',
  });

  // Priya: a Marriage Certificate application at the Civil Registry Office.
  await createSubmittedApplication(env, priya, 'civil_marriage_certificate', {
    full_name: 'Priya Perera',
    minecraft_username: 'PriyaBuilds',
    discord_account: '@priya_builds',
    partner_full_name: 'Nimal Fernando',
    partner_minecraft_username: 'NimalFernando',
    marriage_date: isoDate(-30),
    place_of_marriage: 'Royal Capital',
    declaration: 'true',
  });

  // Priya: a Permanent Residency application that needs a Senior Officer.
  await createSubmittedApplication(env, priya, 'permanent_residency', {
    full_name: 'Priya Perera',
    minecraft_username: 'PriyaBuilds',
    discord_account: '@priya_builds',
    residence_history: 'Held a Work Permit for two years, and a Visitor Visa before that.',
    reason: 'I have made the Kingdom my home and I want to settle here permanently.',
    declaration: 'true',
  });

  // Noor: a Business Visa application.
  await createSubmittedApplication(env, noor, 'visa_business', {
    full_name: 'Noor Hassan',
    minecraft_username: 'NoorCrafts',
    discord_account: '@noor_hassan',
    business_name: 'Cedar Trade Company',
    business_activity: 'Import and export of building materials.',
    purpose: 'Meet local partners and sign a supply contract.',
    intended_arrival_date: isoDate(10),
    intended_departure_date: isoDate(20),
    declaration: 'true',
  });

  await env.DB.prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`)
    .bind(DEMO_SEED_SETTING, JSON.stringify({ seeded: true }), nowIso())
    .run();
}

import { z } from 'zod';
import {
  DEFAULT_EXPIRY_SETTINGS,
  DEFAULT_SERVICES,
  ROLE_MAPPING_KEYS,
  type ExpirySettings,
  type ServiceDef,
} from './defaults';
import type { Env } from './env';
import { nowIso } from './http';
import type { RoleMappingRow } from './types';

export const questionSchema = z.object({
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,40}$/, 'Question keys use lowercase letters, numbers and underscores.'),
  label: z.string().trim().min(2, 'Question label is too short.').max(300),
  type: z.enum(['text', 'textarea', 'select', 'checkbox', 'number', 'date', 'discord', 'minecraft', 'file']),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  help: z.string().trim().max(600).optional(),
  max_length: z.number().int().min(1).max(10000).optional(),
});

export const serviceSchema = z
  .object({
    code: z
      .string()
      .regex(/^[a-z][a-z0-9_]{2,40}$/, 'Service codes use lowercase letters, numbers and underscores.'),
    category: z.enum(['citizenship', 'visa', 'residency', 'civil', 'business', 'land', 'health', 'education', 'transport']),
    name: z.string().trim().min(2).max(100),
    summary: z.string().trim().min(2).max(300),
    description: z.string().trim().min(2).max(2000),
    active: z.boolean(),
    order: z.number().int().min(0).max(999),
    min_reviewer_level: z.number().int().min(2).max(3),
    validity_days: z.number().int().min(1).max(3650).nullable(),
    max_validity_days: z.number().int().min(1).max(3650).nullable(),
    renewal_allowed: z.boolean(),
    renewal_validity_days: z.number().int().min(1).max(3650).nullable(),
    review_period_months: z.number().int().min(1).max(240).nullable(),
    /** Public body that issues the decision and document (optional; defaults to the category body). */
    authority: z.string().trim().max(160).optional(),
    role_key: z.string().nullable(),
    document_type: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{2,50}$/, 'Document types use lowercase letters, numbers and underscores.'),
    eligibility: z.array(z.string().trim().min(1).max(500)).max(20),
    conditions: z.array(z.string().trim().min(1).max(500)).max(20),
    questions: z.array(questionSchema).min(1).max(40),
  })
  .superRefine((service, ctx) => {
    const keys = new Set<string>();
    for (const q of service.questions) {
      if (keys.has(q.key)) {
        ctx.addIssue({ code: 'custom', message: `Duplicate question key "${q.key}" in ${service.code}.` });
      }
      keys.add(q.key);
      if (q.type === 'select' && (!q.options || q.options.length === 0)) {
        ctx.addIssue({ code: 'custom', message: `Question "${q.key}" is a select and needs options.` });
      }
    }
    if (service.validity_days !== null && service.max_validity_days !== null && service.max_validity_days < service.validity_days) {
      ctx.addIssue({ code: 'custom', message: `max_validity_days must be at least validity_days in ${service.code}.` });
    }
    if (service.role_key !== null && !(ROLE_MAPPING_KEYS as readonly string[]).includes(service.role_key)) {
      ctx.addIssue({ code: 'custom', message: `Unknown role key "${service.role_key}" in ${service.code}.` });
    }
    if (service.category === 'visa' && service.validity_days === null) {
      ctx.addIssue({ code: 'custom', message: `Visa service ${service.code} needs validity_days.` });
    }
  });

export const servicesPayloadSchema = z
  .object({
    services: z.array(serviceSchema).min(1).max(40),
  })
  .superRefine((data, ctx) => {
    const codes = new Set<string>();
    for (const s of data.services) {
      if (codes.has(s.code)) ctx.addIssue({ code: 'custom', message: `Duplicate service code "${s.code}".` });
      codes.add(s.code);
    }
  });

export const expirySettingsSchema = z.object({
  reminder_days: z.array(z.number().int().min(1).max(90)).min(1).max(8),
  sync_max_attempts: z.number().int().min(1).max(20),
  sync_retry_seconds: z.number().int().min(30).max(86400),
  dm_max_attempts: z.number().int().min(1).max(10),
  info_request_days: z.number().int().min(1).max(90),
});

export const roleMappingsPayloadSchema = z.object({
  mappings: z
    .array(
      z.object({
        key: z.enum(ROLE_MAPPING_KEYS),
        role_id: z
          .string()
          .trim()
          .regex(/^(\d{5,25})?$/, 'A Discord role ID is a 5-25 digit number, or empty.')
          .nullable()
          .transform((v) => (v ? v : null)),
      }),
    )
    .min(1),
});

const SETTINGS_SERVICES = 'services';
const SETTINGS_EXPIRY = 'expiry';
const SETTINGS_SERVICES_SEED = 'services_seed_version';
/** Bump when new default services are added so existing databases receive them. */
const CURRENT_SERVICES_SEED = 2;

/**
 * Make sure the settings rows and role mapping rows exist. Uses INSERT OR IGNORE so
 * existing administrator changes are never overwritten.
 */
export async function ensureDefaults(env: Env): Promise<void> {
  const now = nowIso();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`).bind(
      SETTINGS_SERVICES,
      JSON.stringify(DEFAULT_SERVICES),
      now,
    ),
    env.DB.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`).bind(
      SETTINGS_EXPIRY,
      JSON.stringify(DEFAULT_EXPIRY_SETTINGS),
      now,
    ),
  ];
  const labels: Record<string, string> = {
    citizen: 'Eelamese Citizen',
    permanent_resident: 'Permanent Resident',
    visitor: 'Visitor',
    business_visitor: 'Business Visitor',
    diplomat: 'Diplomat',
    authorised_worker: 'Authorised Worker',
    immigration_officer: 'Immigration Officer',
  };
  for (const key of ROLE_MAPPING_KEYS) {
    statements.push(
      env.DB.prepare(`INSERT OR IGNORE INTO discord_role_mappings (key, label, role_id, updated_at) VALUES (?, ?, NULL, ?)`).bind(
        key,
        labels[key],
        now,
      ),
    );
  }
  await env.DB.batch(statements);

  // Upgrade path: add default services that were introduced after the stored
  // catalogue was saved. Existing services (including administrator edits) win.
  const seedRow = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(SETTINGS_SERVICES_SEED).first<{ value: string }>();
  const seedVersion = seedRow ? Number(seedRow.value) || 0 : 0;
  if (seedVersion < CURRENT_SERVICES_SEED) {
    const stored = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(SETTINGS_SERVICES).first<{ value: string }>();
    let services: ServiceDef[] = [];
    try {
      const parsed = stored ? (JSON.parse(stored.value) as unknown) : [];
      if (Array.isArray(parsed)) services = parsed as ServiceDef[];
    } catch {
      services = [];
    }
    const existing = new Set(services.map((s) => s.code));
    const missing = DEFAULT_SERVICES.filter((s) => !existing.has(s.code));
    if (missing.length > 0) {
      const merged = [...services, ...missing];
      await env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
        .bind(SETTINGS_SERVICES, JSON.stringify(merged), now)
        .run();
    }
    await env.DB.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
      .bind(SETTINGS_SERVICES_SEED, String(CURRENT_SERVICES_SEED), now)
      .run();
  }
}

async function getSetting<T>(env: Env, key: string, fallback: T): Promise<T> {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first<{ value: string }>();
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    console.error(`Setting ${key} is not valid JSON; using defaults.`);
    return fallback;
  }
}

export async function getServices(env: Env): Promise<ServiceDef[]> {
  const services = await getSetting<ServiceDef[]>(env, SETTINGS_SERVICES, DEFAULT_SERVICES);
  return [...services].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export async function getService(env: Env, code: string): Promise<ServiceDef | null> {
  const services = await getServices(env);
  return services.find((s) => s.code === code) ?? null;
}

export async function getExpirySettings(env: Env): Promise<ExpirySettings> {
  const stored = await getSetting<Partial<ExpirySettings>>(env, SETTINGS_EXPIRY, {});
  return { ...DEFAULT_EXPIRY_SETTINGS, ...stored };
}

export async function saveServices(env: Env, services: ServiceDef[], actorId: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(SETTINGS_SERVICES, JSON.stringify(services), nowIso(), actorId)
    .run();
}

export async function saveExpirySettings(env: Env, settings: ExpirySettings, actorId: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(SETTINGS_EXPIRY, JSON.stringify(settings), nowIso(), actorId)
    .run();
}

export async function getRoleMappings(env: Env): Promise<RoleMappingRow[]> {
  const result = await env.DB.prepare(`SELECT * FROM discord_role_mappings ORDER BY rowid`).all<RoleMappingRow>();
  return result.results ?? [];
}

/** Public view of a service definition (no internal reviewer level). */
export function publicService(service: ServiceDef): Omit<ServiceDef, 'min_reviewer_level'> & { min_reviewer_level?: number } {
  const { min_reviewer_level: _omit, ...rest } = service;
  return rest;
}

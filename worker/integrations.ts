// Runtime integration settings (Discord OAuth, bot and server).
//
// Values can be saved in the app (Admin -> Settings -> Discord and integrations) or on
// the first-run setup page. They are stored in the `settings` table under the key
// "integrations". Cloudflare environment variables and secrets remain supported as a
// fallback: a value saved in the app takes priority, and an environment value is used
// when nothing is saved in the app. Secret values are never returned by the API.
import type { Env } from './env';
import { nowIso } from './http';

export const INTEGRATIONS_SETTING = 'integrations';

export interface StoredIntegrations {
  discord_client_id?: string;
  discord_client_secret?: string;
  discord_bot_token?: string;
  discord_guild_id?: string;
  king_discord_id?: string;
}

export type IntegrationField = keyof StoredIntegrations;
export type IntegrationSource = 'settings' | 'environment' | 'none';

export interface ResolvedIntegrations {
  discord_client_id: string;
  discord_client_secret: string;
  discord_bot_token: string;
  discord_guild_id: string;
  king_discord_id: string;
  sources: Record<IntegrationField, IntegrationSource>;
}

const FIELDS: IntegrationField[] = [
  'discord_client_id',
  'discord_client_secret',
  'discord_bot_token',
  'discord_guild_id',
  'king_discord_id',
];

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function envValue(env: Env, field: IntegrationField): string {
  switch (field) {
    case 'discord_client_id':
      return clean(env.DISCORD_CLIENT_ID);
    case 'discord_client_secret':
      return clean(env.DISCORD_CLIENT_SECRET);
    case 'discord_bot_token':
      return clean(env.DISCORD_BOT_TOKEN);
    case 'discord_guild_id':
      return clean(env.DISCORD_GUILD_ID);
    case 'king_discord_id':
      return clean(env.KING_DISCORD_ID);
  }
}

export async function getStoredIntegrations(env: Env): Promise<StoredIntegrations> {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`)
    .bind(INTEGRATIONS_SETTING)
    .first<{ value: string }>();
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const stored: StoredIntegrations = {};
    for (const field of FIELDS) {
      const value = clean((parsed as Record<string, unknown>)[field]);
      if (value) stored[field] = value;
    }
    return stored;
  } catch {
    return {};
  }
}

/** Resolve each integration value: a value saved in the app wins, else the environment value. */
export async function resolveIntegrations(env: Env): Promise<ResolvedIntegrations> {
  const stored = await getStoredIntegrations(env);
  const sources = {} as Record<IntegrationField, IntegrationSource>;
  const resolved = {} as Record<IntegrationField, string>;
  for (const field of FIELDS) {
    const fromSettings = clean(stored[field]);
    if (fromSettings) {
      resolved[field] = fromSettings;
      sources[field] = 'settings';
      continue;
    }
    const fromEnv = envValue(env, field);
    resolved[field] = fromEnv;
    sources[field] = fromEnv ? 'environment' : 'none';
  }
  return { ...resolved, sources };
}

/** Persist the full stored record. Empty values are removed so the environment fallback applies again. */
export async function saveStoredIntegrations(
  env: Env,
  values: StoredIntegrations,
  actorId: string | null,
): Promise<void> {
  const cleanRecord: StoredIntegrations = {};
  for (const field of FIELDS) {
    const value = clean(values[field]);
    if (value) cleanRecord[field] = value;
  }
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(INTEGRATIONS_SETTING, JSON.stringify(cleanRecord), nowIso(), actorId)
    .run();
}

export interface IntegrationStatus {
  fields: {
    discord_client_id: { value: string; source: IntegrationSource };
    discord_guild_id: { value: string; source: IntegrationSource };
    king_discord_id: { value: string; source: IntegrationSource };
    discord_client_secret: { stored: boolean; configured: boolean; source: IntegrationSource };
    discord_bot_token: { stored: boolean; configured: boolean; source: IntegrationSource };
  };
  /** Discord sign-in has a client ID and a client secret. */
  discord_ready: boolean;
  /** Role sync and direct messages have a bot token and a server ID. */
  bot_ready: boolean;
}

/** Public (masked) view of the integrations for the settings page. Secret values are never included. */
export function integrationStatus(resolved: ResolvedIntegrations, stored: StoredIntegrations): IntegrationStatus {
  return {
    fields: {
      discord_client_id: { value: resolved.discord_client_id, source: resolved.sources.discord_client_id },
      discord_guild_id: { value: resolved.discord_guild_id, source: resolved.sources.discord_guild_id },
      king_discord_id: { value: resolved.king_discord_id, source: resolved.sources.king_discord_id },
      discord_client_secret: {
        stored: Boolean(clean(stored.discord_client_secret)),
        configured: Boolean(resolved.discord_client_secret),
        source: resolved.sources.discord_client_secret,
      },
      discord_bot_token: {
        stored: Boolean(clean(stored.discord_bot_token)),
        configured: Boolean(resolved.discord_bot_token),
        source: resolved.sources.discord_bot_token,
      },
    },
    discord_ready: Boolean(resolved.discord_client_id && resolved.discord_client_secret),
    bot_ready: Boolean(resolved.discord_bot_token && resolved.discord_guild_id),
  };
}

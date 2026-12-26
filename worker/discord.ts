import type { Env } from './env';
import { audit } from './audit';
import { getRoleMappings, getService } from './config';
import { resolveIntegrations } from './integrations';
import { DiscordError } from './discord-errors';
import type { RecordRow, RoleMappingRow, UserRow } from './types';

export { DiscordError, isRetryableDiscordError } from './discord-errors';

const DEFAULT_API_BASE = 'https://discord.com/api/v10';

function apiBase(env: Env): string {
  return (env.DISCORD_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function addSecondsIso(base: Date | string, seconds: number): string {
  const date = typeof base === 'string' ? new Date(base) : new Date(base.getTime());
  return new Date(date.getTime() + seconds * 1000).toISOString();
}

type Auth = { type: 'bot' } | { type: 'bearer'; token: string } | { type: 'none' };

interface RequestOptions {
  auth: Auth;
  body?: unknown;
  form?: Record<string, string>;
  retries?: number;
}

/**
 * Low level Discord REST call. Handles 429 (Retry-After) and transient 5xx responses.
 * Production code always calls the real Discord API; tests replace `fetch` at the
 * HTTP boundary with a fake Discord server.
 */
export async function discordRequest(
  env: Env,
  method: string,
  path: string,
  options: RequestOptions,
): Promise<{ status: number; data: unknown }> {
  const maxRetries = options.retries ?? 3;
  let attempt = 0;
  for (;;) {
    const headers: Record<string, string> = {};
    if (options.auth.type === 'bot') {
      const botToken = (await resolveIntegrations(env)).discord_bot_token;
      if (!botToken) throw new DiscordError('DISCORD_BOT_TOKEN is not configured.', 0, undefined, false);
      headers.Authorization = `Bot ${botToken}`;
    } else if (options.auth.type === 'bearer') {
      headers.Authorization = `Bearer ${options.auth.token}`;
    }
    let body: string | undefined;
    if (options.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(options.form).toString();
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(`${apiBase(env)}${path}`, { method, headers, body });
    } catch (error) {
      throw new DiscordError(`Could not reach Discord: ${(error as Error).message}`, 0, undefined, true);
    }

    const text = await response.text();
    let data: Record<string, unknown> | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = null;
      }
    }

    if (response.status === 429) {
      let retryAfter = Number(response.headers.get('retry-after') ?? '1');
      if (data && typeof data.retry_after === 'number') retryAfter = data.retry_after;
      if (attempt < maxRetries && retryAfter <= 30) {
        attempt += 1;
        await sleep(Math.ceil(retryAfter * 1000) + 25);
        continue;
      }
      throw new DiscordError(`Discord rate limit reached. Retry after ${retryAfter} seconds.`, 429, data?.code as number | undefined);
    }
    if (response.status >= 500 && attempt < 1) {
      attempt += 1;
      await sleep(250);
      continue;
    }
    if (!response.ok) {
      const message = (data?.message as string | undefined) ?? `Discord API error (HTTP ${response.status})`;
      throw new DiscordError(message, response.status, data?.code as number | undefined);
    }
    return { status: response.status, data };
  }
}

export async function exchangeOAuthCode(
  env: Env,
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<{ access_token: string }> {
  const integration = await resolveIntegrations(env);
  if (!integration.discord_client_secret || !integration.discord_client_id) {
    throw new DiscordError('Discord OAuth is not configured.', 0);
  }
  const { data } = await discordRequest(env, 'POST', '/oauth2/token', {
    auth: { type: 'none' },
    form: {
      client_id: integration.discord_client_id,
      client_secret: integration.discord_client_secret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    },
  });
  const token = (data as { access_token?: string } | null)?.access_token;
  if (!token) throw new DiscordError('Discord did not return an access token.', 0);
  return { access_token: token };
}

export interface DiscordIdentity {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export async function fetchDiscordIdentity(env: Env, accessToken: string): Promise<DiscordIdentity> {
  const { data } = await discordRequest(env, 'GET', '/users/@me', { auth: { type: 'bearer', token: accessToken } });
  const user = data as Partial<DiscordIdentity> | null;
  if (!user || !user.id || !user.username) throw new DiscordError('Discord did not return a user profile.', 0);
  return {
    id: user.id,
    username: user.username,
    global_name: user.global_name ?? null,
    avatar: user.avatar ?? null,
  };
}

export async function getGuildMember(env: Env, discordUserId: string): Promise<{ roles: string[] } | null> {
  const guildId = (await resolveIntegrations(env)).discord_guild_id;
  if (!guildId) throw new DiscordError('DISCORD_GUILD_ID is not configured.', 0, undefined, false);
  try {
    const { data } = await discordRequest(env, 'GET', `/guilds/${guildId}/members/${discordUserId}`, {
      auth: { type: 'bot' },
    });
    const member = data as { roles?: string[] } | null;
    return { roles: Array.isArray(member?.roles) ? member!.roles! : [] };
  } catch (error) {
    if (error instanceof DiscordError && error.status === 404) return null;
    if (error instanceof DiscordError && error.status === 403) {
      throw new DiscordError('The bot cannot read server members. Check the Server Members Intent and the bot permissions.', 403, error.code, false);
    }
    throw error;
  }
}

export async function addGuildRole(env: Env, discordUserId: string, roleId: string): Promise<void> {
  const guildId = (await resolveIntegrations(env)).discord_guild_id;
  if (!guildId) throw new DiscordError('DISCORD_GUILD_ID is not configured.', 0, undefined, false);
  await discordRequest(env, 'PUT', `/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`, {
    auth: { type: 'bot' },
  });
}

export async function removeGuildRole(env: Env, discordUserId: string, roleId: string): Promise<void> {
  const guildId = (await resolveIntegrations(env)).discord_guild_id;
  if (!guildId) throw new DiscordError('DISCORD_GUILD_ID is not configured.', 0, undefined, false);
  await discordRequest(env, 'DELETE', `/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`, {
    auth: { type: 'bot' },
  });
}

export async function sendDirectMessage(env: Env, discordUserId: string, content: string): Promise<string> {
  const channel = await discordRequest(env, 'POST', '/users/@me/channels', {
    auth: { type: 'bot' },
    body: { recipient_id: discordUserId },
  });
  const channelId = (channel.data as { id?: string } | null)?.id;
  if (!channelId) throw new DiscordError('Discord did not return a direct message channel.', 0);
  const message = await discordRequest(env, 'POST', `/channels/${channelId}/messages`, {
    auth: { type: 'bot' },
    body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } },
  });
  const messageId = (message.data as { id?: string } | null)?.id;
  if (!messageId) throw new DiscordError('Discord did not return a message ID.', 0);
  return messageId;
}

/** Turn a Discord failure into an operator-readable message. */
export function friendlyDiscordError(error: unknown): string {
  if (error instanceof DiscordError) {
    if (error.status === 403 && error.code === 50007) {
      return 'The applicant cannot receive direct messages (DMs are closed or there is no shared server). The website notification is still shown.';
    }
    if (error.status === 403) {
      return 'Discord refused the change (403). Give the bot the Manage Roles permission and move the bot role above the roles it assigns.';
    }
    if (error.status === 404 && error.code === 10007) {
      return 'The applicant is not a member of the Discord server. Ask them to join the server, then retry the sync.';
    }
    if (error.status === 429) return error.message;
    if (error.status === 0) return error.message;
    const code = error.code ? ` (code ${error.code})` : '';
    return `Discord error ${error.status}${code}: ${error.message}`;
  }
  return (error as Error)?.message ?? 'Unknown Discord error.';
}

const FALLBACK_VISA_ROLE: Record<string, string> = {
  visa_visitor: 'visitor',
  visa_business: 'business_visitor',
  visa_diplomatic: 'diplomat',
  work_permit: 'authorised_worker',
};

/**
 * Desired managed roles, computed from D1 (the source of truth):
 *   citizen > permanent resident > active visa role, plus immigration_officer for staff.
 */
export async function computeDesiredRoleKeys(env: Env, user: UserRow, record: RecordRow): Promise<string[]> {
  const keys: string[] = [];
  if (record.citizenship_status === 'citizen') {
    keys.push('citizen');
  } else if (record.residency_status === 'permanent_resident') {
    keys.push('permanent_resident');
  } else {
    const visa = await env.DB.prepare(
      `SELECT visa_type FROM visas WHERE user_id = ? AND status = 'active' ORDER BY issued_at DESC LIMIT 1`,
    )
      .bind(user.id)
      .first<{ visa_type: string }>();
    if (visa) {
      const service = await getService(env, visa.visa_type);
      const roleKey = service?.role_key ?? FALLBACK_VISA_ROLE[visa.visa_type] ?? null;
      if (roleKey) keys.push(roleKey);
    }
  }
  if (user.role_level >= 2) keys.push('immigration_officer');
  return keys;
}

export interface ReconcileResult {
  desired: string[];
  added: { key: string; role_id: string }[];
  removed: { key: string; role_id: string }[];
}

/**
 * Reconcile a member's managed Discord roles with the desired state from D1.
 * Adds missing desired roles, removes managed roles that are no longer desired,
 * and never touches roles that are not in discord_role_mappings.
 */
export async function reconcileUserRoles(
  env: Env,
  user: UserRow,
  options: {
    actorUserId?: string | null;
    actorDiscordId?: string | null;
    applicationId?: string | null;
    /** Role IDs that were managed before a mapping change and must be removed when not desired. */
    obsoleteRoleIds?: string[];
  },
): Promise<ReconcileResult> {
  const record = await env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(user.id).first<RecordRow>();
  if (!record) throw new DiscordError('Immigration record not found.', 0, undefined, false);
  const integration = await resolveIntegrations(env);
  const guildId = integration.discord_guild_id;
  if (!guildId) throw new DiscordError('DISCORD_GUILD_ID is not configured.', 0, undefined, false);
  if (!integration.discord_bot_token) throw new DiscordError('DISCORD_BOT_TOKEN is not configured.', 0, undefined, false);

  const desired = await computeDesiredRoleKeys(env, user, record);
  const mappings = await getRoleMappings(env);
  const byKey = new Map<string, RoleMappingRow>(mappings.map((m) => [m.key, m]));
  for (const key of desired) {
    const mapping = byKey.get(key);
    if (!mapping || !mapping.role_id) {
      throw new DiscordError(`No Discord role ID is configured for the role mapping "${key}".`, 0, undefined, false);
    }
  }

  const member = await getGuildMember(env, user.discord_user_id);
  if (!member) {
    throw new DiscordError('The applicant is not a member of the Discord server.', 404, 10007);
  }
  const memberRoles = new Set(member.roles);
  const desiredSet = new Set(desired);

  const toAdd: { key: string; role_id: string }[] = [];
  for (const key of desired) {
    const roleId = byKey.get(key)!.role_id!;
    if (!memberRoles.has(roleId)) toAdd.push({ key, role_id: roleId });
  }
  const toRemove: { key: string; role_id: string }[] = [];
  const seenRemovals = new Set<string>();
  for (const mapping of mappings) {
    if (!mapping.role_id) continue;
    if (memberRoles.has(mapping.role_id) && !desiredSet.has(mapping.key)) {
      toRemove.push({ key: mapping.key, role_id: mapping.role_id });
      seenRemovals.add(mapping.role_id);
    }
  }
  // Roles retired by a mapping change: remove them unless they are a current desired role.
  const currentRoleIds = new Set(mappings.map((m) => m.role_id).filter((id): id is string => !!id));
  for (const oldRoleId of options.obsoleteRoleIds ?? []) {
    if (oldRoleId && memberRoles.has(oldRoleId) && !currentRoleIds.has(oldRoleId) && !seenRemovals.has(oldRoleId)) {
      toRemove.push({ key: 'retired_mapping', role_id: oldRoleId });
    }
  }

  const added: { key: string; role_id: string }[] = [];
  const removed: { key: string; role_id: string }[] = [];
  let failedKey: string | null = null;
  try {
    for (const item of toAdd) {
      failedKey = item.key;
      await addGuildRole(env, user.discord_user_id, item.role_id);
      added.push(item);
      await audit(env, {
        actorUserId: options.actorUserId ?? null,
        actorDiscordId: options.actorDiscordId ?? null,
        action: 'discord.role.added',
        entityType: 'user',
        entityId: user.id,
        details: { role_key: item.key, role_id: item.role_id, guild_id: guildId, application_id: options.applicationId ?? null },
      });
    }
    failedKey = null;
    for (const item of toRemove) {
      failedKey = item.key;
      await removeGuildRole(env, user.discord_user_id, item.role_id);
      removed.push(item);
      await audit(env, {
        actorUserId: options.actorUserId ?? null,
        actorDiscordId: options.actorDiscordId ?? null,
        action: 'discord.role.removed',
        entityType: 'user',
        entityId: user.id,
        details: { role_key: item.key, role_id: item.role_id, guild_id: guildId, application_id: options.applicationId ?? null },
      });
    }
  } catch (error) {
    const wrapped = new DiscordError(
      friendlyDiscordError(error) + (failedKey ? ` (role: ${failedKey})` : ''),
      error instanceof DiscordError ? error.status : 0,
      error instanceof DiscordError ? error.code : undefined,
      error instanceof DiscordError ? error.retryable : undefined,
    );
    throw wrapped;
  }

  return { desired, added, removed };
}

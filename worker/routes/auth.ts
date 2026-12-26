import { z } from 'zod';
import {
  clearSessionCookieHeader,
  createSession,
  getSession,
  requireUser,
  sessionCookieHeader,
} from '../auth';
import { audit } from '../audit';
import { demoPersona, ensureDemoSeed, ensureDemoUser, isDemoMode } from '../demo';
import { exchangeOAuthCode, fetchDiscordIdentity } from '../discord';
import { resolveIntegrations, saveStoredIntegrations } from '../integrations';
import { queueAndRunReconcile } from '../sync';
import { OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE, SESSION_COOKIE } from '../env';
import { ApiError, parseJson } from '../http';
import {
  base64UrlEncode,
  getCookie,
  nowIso,
  randomToken,
  rateLimit,
  serializeCookie,
  sha256Hex,
  timingSafeEqual,
} from '../http';
import type { Router } from '../router';
import { ensureUserRecords, publicUser } from '../users';
import type { ProfileRow, UserRow } from '../types';
import type { Env } from '../env';

function callbackUrl(env: Env, url: URL): string {
  const base = (env.APP_URL || url.origin).replace(/\/+$/, '');
  return `${base}/api/auth/callback`;
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers();
  headers.set('Location', location);
  headers.set('Cache-Control', 'no-store');
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

const setupSchema = z.object({
  discord_client_id: z
    .string()
    .trim()
    .min(1, 'Enter the Discord application (client) ID.')
    .max(100)
    .regex(/^[A-Za-z0-9_.-]+$/, 'The client ID may only contain letters, numbers, dots, dashes and underscores.'),
  discord_client_secret: z.string().trim().min(1, 'Enter the Discord client secret.').max(300),
  discord_bot_token: z.string().trim().max(300).optional().default(''),
  discord_guild_id: z
    .string()
    .trim()
    .regex(/^(\d{5,25})?$/, 'A Discord server ID is a 5-25 digit number, or empty.')
    .optional()
    .default(''),
  king_discord_id: z
    .string()
    .trim()
    .regex(/^(\d{5,25})?$/, 'A Discord user ID is a 5-25 digit number, or empty.')
    .optional()
    .default(''),
});

async function firstRunState(env: Env): Promise<{ users: number; discordConfigured: boolean }> {
  const [usersRow, integration] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS c FROM users`).first<{ c: number }>(),
    resolveIntegrations(env),
  ]);
  return {
    users: usersRow?.c ?? 0,
    discordConfigured: Boolean(integration.discord_client_id && integration.discord_client_secret),
  };
}

export function registerAuthRoutes(router: Router): void {
  // First-run status for the setup page and the sign-in page. Public and read-only.
  router.get('/api/setup/status', async ({ env }) => {
    const { users, discordConfigured } = await firstRunState(env);
    return {
      needs_setup: users === 0 && !discordConfigured,
      users,
      discord_configured: discordConfigured,
      demo_mode: isDemoMode(env),
    };
  });

  // First-run setup: save Discord settings in the app while no account exists yet.
  // After the first account is created this endpoint is closed.
  router.post('/api/setup', async ({ request, env, ip }) => {
    await rateLimit(env, `setup:${ip}`, 10, 600);
    const { users } = await firstRunState(env);
    if (users > 0) {
      throw new ApiError(403, 'setup_closed', 'Setup is closed because the portal already has accounts. Sign in and open Admin -> Settings -> Discord and integrations.');
    }
    const body = await parseJson(request, setupSchema);
    await saveStoredIntegrations(
      env,
      {
        discord_client_id: body.discord_client_id,
        discord_client_secret: body.discord_client_secret,
        discord_bot_token: body.discord_bot_token,
        discord_guild_id: body.discord_guild_id,
        king_discord_id: body.king_discord_id,
      },
      null,
    );
    await audit(env, {
      actorUserId: null,
      actorDiscordId: null,
      action: 'settings.first_run_setup',
      entityType: 'settings',
      entityId: 'integrations',
      details: {
        discord_client_id_set: true,
        discord_client_secret_set: true,
        discord_bot_token_set: Boolean(body.discord_bot_token),
        discord_guild_id_set: Boolean(body.discord_guild_id),
        king_discord_id_set: Boolean(body.king_discord_id),
      },
    });
    return { ok: true };
  });
  // Local demo sign-in. Only active when DEMO_MODE=true (never in production).
  // Accepts either a form post (persona field) or JSON { persona }.
  router.post('/api/auth/demo', async ({ request, env, url, ip }) => {
    if (!isDemoMode(env)) {
      throw new ApiError(404, 'not_found', 'API route not found.');
    }
    await rateLimit(env, `demo-login:${ip}`, 60, 600);
    let personaKey = url.searchParams.get('persona') ?? '';
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const parsed = await parseJson(request, z.object({ persona: z.string() }));
      personaKey = parsed.persona;
    } else if (contentType.includes('form')) {
      const form = await request.formData();
      personaKey = String(form.get('persona') ?? '');
    }
    const persona = demoPersona(personaKey);
    if (!persona) {
      throw new ApiError(400, 'invalid_persona', 'Choose a demo account: applicant, officer, senior or king.');
    }
    const user = await ensureDemoUser(env, persona);
    await ensureDemoSeed(env);
    const oldToken = getCookie(request, SESSION_COOKIE);
    if (oldToken) {
      await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha256Hex(oldToken)).run();
    }
    const session = await createSession(env, user.id, ip, request.headers.get('User-Agent'));
    await audit(env, {
      actorUserId: user.id,
      actorDiscordId: user.discord_user_id,
      action: 'auth.demo_login',
      entityType: 'user',
      entityId: user.id,
      details: { persona: persona.key, role_level: persona.level },
    });
    return redirect('/dashboard', [sessionCookieHeader(request, session.token, session.maxAgeSeconds)]);
  });

  // Start Discord OAuth2 (Authorization Code + PKCE). State and verifier live in short-lived cookies.
  router.get('/api/auth/login', async ({ env, url, ip }) => {
    await rateLimit(env, `oauth-start:${ip}`, 30, 600);
    const integration = await resolveIntegrations(env);
    if (!integration.discord_client_id || !integration.discord_client_secret) {
      const { users } = await firstRunState(env);
      return redirect(users === 0 ? '/setup' : '/login?error=not_configured');
    }
    const state = randomToken(16);
    const verifierBytes = crypto.getRandomValues(new Uint8Array(48));
    const verifier = base64UrlEncode(verifierBytes);
    const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = base64UrlEncode(challengeBytes);
    const secure = url.protocol === 'https:';
    const params = new URLSearchParams({
      client_id: integration.discord_client_id,
      redirect_uri: callbackUrl(env, url),
      response_type: 'code',
      scope: 'identify',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'consent',
    });
    const cookies = [
      serializeCookie(OAUTH_STATE_COOKIE, state, { maxAge: 600, httpOnly: true, secure, sameSite: 'Lax', path: '/' }),
      serializeCookie(OAUTH_VERIFIER_COOKIE, verifier, { maxAge: 600, httpOnly: true, secure, sameSite: 'Lax', path: '/' }),
    ];
    return redirect(`https://discord.com/oauth2/authorize?${params.toString()}`, cookies);
  });

  // Discord redirects here after the user authorises the application.
  router.get('/api/auth/callback', async ({ request, env, url, ip }) => {
    await rateLimit(env, `oauth-callback:${ip}`, 60, 600);
    const secure = url.protocol === 'https:';
    const clearCookies = [
      serializeCookie(OAUTH_STATE_COOKIE, '', { maxAge: 0, httpOnly: true, secure, sameSite: 'Lax', path: '/' }),
      serializeCookie(OAUTH_VERIFIER_COOKIE, '', { maxAge: 0, httpOnly: true, secure, sameSite: 'Lax', path: '/' }),
    ];
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const oauthError = url.searchParams.get('error');
    const cookieState = getCookie(request, OAUTH_STATE_COOKIE);
    const verifier = getCookie(request, OAUTH_VERIFIER_COOKIE);
    if (oauthError) return redirect('/login?error=discord_denied', clearCookies);
    if (!code || !state || !cookieState || !verifier || !timingSafeEqual(state, cookieState)) {
      return redirect('/login?error=oauth_state', clearCookies);
    }

    let identity;
    try {
      const token = await exchangeOAuthCode(env, code, callbackUrl(env, url), verifier);
      identity = await fetchDiscordIdentity(env, token.access_token);
    } catch (error) {
      console.error('Discord OAuth exchange failed', error);
      return redirect('/login?error=oauth_exchange', clearCookies);
    }

    const now = nowIso();
    let user = await env.DB.prepare(`SELECT * FROM users WHERE discord_user_id = ?`).bind(identity.id).first<UserRow>();
    if (!user) {
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO users (id, discord_user_id, discord_username, discord_display_name, discord_avatar, role_level, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
        .bind(id, identity.id, identity.username, identity.global_name, identity.avatar, now, now, now)
        .run();
      user = (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(id).first<UserRow>())!;
      await audit(env, { actorUserId: user.id, actorDiscordId: user.discord_user_id, action: 'auth.registered', entityType: 'user', entityId: user.id });
    } else {
      await env.DB.prepare(
        `UPDATE users SET discord_username = ?, discord_display_name = ?, discord_avatar = ?, last_login_at = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(identity.username, identity.global_name, identity.avatar, now, now, user.id)
        .run();
      user = (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(user.id).first<UserRow>())!;
    }

    const { profile } = await ensureUserRecords(env, user);

    // Bootstrap the King / Super Administrator (level 4): the configured King Discord ID is
    // promoted on login. When no King Discord ID is configured, the first account becomes King.
    const integration = await resolveIntegrations(env);
    const kingDiscordId = integration.king_discord_id;
    let isBootstrapKing = false;
    if (kingDiscordId) {
      isBootstrapKing = identity.id === kingDiscordId;
    } else {
      const existingKing = await env.DB.prepare(`SELECT id FROM users WHERE role_level >= 4 LIMIT 1`).first<{ id: string }>();
      isBootstrapKing = !existingKing;
    }
    let promoted = false;
    if (isBootstrapKing && user.role_level < 4) {
      await env.DB.prepare(`UPDATE users SET role_level = 4, updated_at = ? WHERE id = ?`).bind(now, user.id).run();
      const existingOfficer = await env.DB.prepare(`SELECT id FROM officers WHERE user_id = ?`).bind(user.id).first<{ id: string }>();
      if (existingOfficer) {
        await env.DB.prepare(`UPDATE officers SET active = 1, title = ?, granted_by = ?, updated_at = ? WHERE user_id = ?`)
          .bind('King / Super Administrator', user.id, now, user.id)
          .run();
      } else {
        await env.DB.prepare(`INSERT INTO officers (id, user_id, title, active, granted_by, granted_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)`)
          .bind(crypto.randomUUID(), user.id, 'King / Super Administrator', user.id, now, now)
          .run();
      }
      await audit(env, {
        actorUserId: user.id,
        actorDiscordId: user.discord_user_id,
        action: 'officer.bootstrap_king',
        entityType: 'user',
        entityId: user.id,
        details: { role_level: 4, bootstrap: kingDiscordId ? 'king_id' : 'first_account' },
      });
      user = (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(user.id).first<UserRow>())!;
      promoted = true;
    }

    // Session rotation: drop any previous session for this browser before creating a new one.
    const oldToken = getCookie(request, SESSION_COOKIE);
    if (oldToken) {
      await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha256Hex(oldToken)).run();
    }
    const session = await createSession(env, user.id, ip, request.headers.get('User-Agent'));
    await audit(env, {
      actorUserId: user.id,
      actorDiscordId: user.discord_user_id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      details: { promoted_king: promoted },
    });

    if (promoted) {
      // Best effort: give the King the officer Discord role when the mapping is configured.
      await queueAndRunReconcile(env, {
        userId: user.id,
        actorUserId: user.id,
        actorDiscordId: user.discord_user_id,
        source: 'king_bootstrap',
      });
    }

    const cookies = [sessionCookieHeader(request, session.token, session.maxAgeSeconds), ...clearCookies];
    const destination = profile.onboarding_complete ? '/dashboard' : '/onboarding';
    return redirect(destination, cookies);
  });

  // Who am I? Also returns the CSRF token used by state-changing requests.
  router.get('/api/auth/me', async (ctx) => {
    const session = await getSession(ctx);
    if (!session) return { authenticated: false };
    const profile = await ctx.env.DB.prepare(`SELECT * FROM profiles WHERE user_id = ?`).bind(session.user.id).first<ProfileRow>();
    return {
      authenticated: true,
      user: publicUser(session.user),
      profile: profile
        ? { minecraft_username: profile.minecraft_username, full_name: profile.full_name, onboarding_complete: !!profile.onboarding_complete }
        : { minecraft_username: null, full_name: null, onboarding_complete: false },
      csrf_token: session.session.csrf_token,
      session_expires_at: session.session.expires_at,
    };
  });

  // Logout: requires the session and CSRF header, deletes the server-side session.
  router.post('/api/auth/logout', async (ctx) => {
    const session = await requireUser(ctx);
    await ctx.env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(session.session.token_hash).run();
    await audit(ctx.env, {
      actorUserId: session.user.id,
      actorDiscordId: session.user.discord_user_id,
      action: 'auth.logout',
      entityType: 'user',
      entityId: session.user.id,
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': clearSessionCookieHeader(ctx.request),
      },
    });
  });
}

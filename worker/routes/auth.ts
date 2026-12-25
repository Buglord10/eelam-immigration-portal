import {
  clearSessionCookieHeader,
  createSession,
  getSession,
  requireUser,
  sessionCookieHeader,
} from '../auth';
import { audit } from '../audit';
import { exchangeOAuthCode, fetchDiscordIdentity } from '../discord';
import { queueAndRunReconcile } from '../sync';
import { OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE, SESSION_COOKIE } from '../env';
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

export function registerAuthRoutes(router: Router): void {
  // Start Discord OAuth2 (Authorization Code + PKCE). State and verifier live in short-lived cookies.
  router.get('/api/auth/login', async ({ env, url, ip }) => {
    await rateLimit(env, `oauth-start:${ip}`, 30, 600);
    if (!env.DISCORD_CLIENT_ID) {
      return redirect('/login?error=not_configured');
    }
    const state = randomToken(16);
    const verifierBytes = crypto.getRandomValues(new Uint8Array(48));
    const verifier = base64UrlEncode(verifierBytes);
    const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = base64UrlEncode(challengeBytes);
    const secure = url.protocol === 'https:';
    const params = new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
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

    // First-run bootstrap: the Discord user ID in KING_DISCORD_ID becomes King / Super Administrator.
    let promoted = false;
    if (env.KING_DISCORD_ID && identity.id === env.KING_DISCORD_ID && user.role_level < 4) {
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
        details: { role_level: 4 },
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

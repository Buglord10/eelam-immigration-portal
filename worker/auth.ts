import { SESSION_COOKIE, SESSION_TTL_DAYS, type Env } from './env';
import { ApiError, addDaysIso, getCookie, isSecureRequest, nowIso, randomToken, serializeCookie, sha256Hex, timingSafeEqual } from './http';
import type { Ctx } from './router';
import type { SessionRow, UserRow } from './types';

export interface SessionContext {
  user: UserRow;
  session: SessionRow;
}

export function isMutating(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

/** Create a new server-side session. Only the SHA-256 hash of the token is stored. */
export async function createSession(
  env: Env,
  userId: string,
  ip: string,
  userAgent: string | null,
): Promise<{ token: string; csrfToken: string; expiresAt: string; maxAgeSeconds: number }> {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const tokenHash = await sha256Hex(token);
  const now = nowIso();
  const expiresAt = addDaysIso(now, SESSION_TTL_DAYS);
  await env.DB.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(tokenHash, userId, csrfToken, now, expiresAt, ip, userAgent ? userAgent.slice(0, 300) : null)
    .run();
  return { token, csrfToken, expiresAt, maxAgeSeconds: SESSION_TTL_DAYS * 24 * 60 * 60 };
}

export function sessionCookieHeader(request: Request, token: string, maxAgeSeconds: number): string {
  return serializeCookie(SESSION_COOKIE, token, {
    maxAge: maxAgeSeconds,
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: 'Lax',
    path: '/',
  });
}

export function clearSessionCookieHeader(request: Request): string {
  return serializeCookie(SESSION_COOKIE, '', {
    maxAge: 0,
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: 'Lax',
    path: '/',
  });
}

/** Resolve the session from the cookie. Returns null for missing, unknown or expired sessions. */
export async function getSession(ctx: Ctx): Promise<SessionContext | null> {
  const token = getCookie(ctx.request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const session = await ctx.env.DB.prepare(`SELECT * FROM sessions WHERE token_hash = ?`).bind(tokenHash).first<SessionRow>();
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await ctx.env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run();
    return null;
  }
  const user = await ctx.env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(session.user_id).first<UserRow>();
  if (!user) return null;
  return { user, session };
}

/**
 * Require a signed-in user. State-changing requests must also carry the
 * session-bound CSRF token in the `X-CSRF-Token` header.
 */
export async function requireUser(ctx: Ctx, options: { csrf?: boolean } = {}): Promise<SessionContext> {
  const session = await getSession(ctx);
  if (!session) {
    throw new ApiError(401, 'unauthenticated', 'You must sign in with Discord to do this.');
  }
  const checkCsrf = options.csrf ?? isMutating(ctx.request.method);
  if (checkCsrf) {
    const header = ctx.request.headers.get('X-CSRF-Token') ?? '';
    if (!header || !timingSafeEqual(header, session.session.csrf_token)) {
      throw new ApiError(403, 'csrf_failed', 'The security token for this request is missing or invalid. Reload the page and try again.');
    }
  }
  return session;
}

/** Require at least the given permission level (2 officer, 3 senior, 4 king). */
export async function requireOfficer(ctx: Ctx, minLevel: number): Promise<SessionContext> {
  const session = await requireUser(ctx);
  if (session.user.role_level < minLevel) {
    throw new ApiError(403, 'forbidden', 'You do not have permission to do this.');
  }
  return session;
}

import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { APP, KING_DISCORD_ID, adminReset, login, loginAndOnboard, loginKing, registerIdentity } from './helpers';

async function startOAuth() {
  const res = await SELF.fetch(`${APP}/api/auth/login`, { redirect: 'manual' });
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  const map: Record<string, string> = {};
  for (const pair of cookies) {
    const i = pair.indexOf('=');
    map[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1));
  }
  return { res, state: map.koe_oauth_state, verifier: map.koe_oauth_verifier, rawCookies: res.headers.getSetCookie() };
}

describe('authentication: Discord OAuth2, sessions and CSRF', () => {
  beforeAll(async () => {
    await adminReset();
  });

  it('starts OAuth2 with state, PKCE and HTTP-only cookies', async () => {
    const { res, state, verifier, rawCookies } = await startOAuth();
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('Location')!);
    expect(location.origin).toBe('https://discord.com');
    expect(location.pathname).toBe('/oauth2/authorize');
    expect(location.searchParams.get('client_id')).toBe('test-client-id');
    expect(location.searchParams.get('redirect_uri')).toBe(`${APP}/api/auth/callback`);
    expect(location.searchParams.get('response_type')).toBe('code');
    expect(location.searchParams.get('scope')).toBe('identify');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('code_challenge')).toBeTruthy();
    expect(location.searchParams.get('state')).toBe(state);
    expect(verifier).toBeTruthy();
    const stateCookie = rawCookies.find((c) => c.startsWith('koe_oauth_state='))!;
    expect(stateCookie).toContain('HttpOnly');
    expect(stateCookie).toContain('SameSite=Lax');
    expect(stateCookie).toContain('Max-Age=600');
  });

  it('rejects a callback with a wrong or missing state without creating a session', async () => {
    const { state, verifier } = await startOAuth();
    await registerIdentity('code-state-test', { id: '100000000000000101', username: 'state_user' });
    const bad = await SELF.fetch(`${APP}/api/auth/callback?code=code-state-test&state=not-the-state`, {
      redirect: 'manual',
      headers: { Cookie: `koe_oauth_state=${state}; koe_oauth_verifier=${verifier}` },
    });
    expect(bad.status).toBe(302);
    expect(bad.headers.get('Location')).toBe('/login?error=oauth_state');
    expect(bad.headers.getSetCookie().some((c) => c.startsWith('koe_session=') && !c.includes('Max-Age=0'))).toBe(false);

    const missing = await SELF.fetch(`${APP}/api/auth/callback?code=code-state-test&state=${state}`, { redirect: 'manual' });
    expect(missing.headers.get('Location')).toBe('/login?error=oauth_state');
  });

  it('rejects a callback when Discord does not accept the code', async () => {
    const { state, verifier } = await startOAuth();
    const res = await SELF.fetch(`${APP}/api/auth/callback?code=unknown-code&state=${state}`, {
      redirect: 'manual',
      headers: { Cookie: `koe_oauth_state=${state}; koe_oauth_verifier=${verifier}` },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/login?error=oauth_exchange');
  });

  it('handles a denied authorisation', async () => {
    const res = await SELF.fetch(`${APP}/api/auth/callback?error=access_denied`, { redirect: 'manual' });
    expect(res.headers.get('Location')).toBe('/login?error=discord_denied');
  });

  it('creates a session stored as a hash, redirects to onboarding, and clears OAuth cookies', async () => {
    const { state, verifier } = await startOAuth();
    await registerIdentity('code-session-test', { id: '100000000000000102', username: 'session_user' });
    const res = await SELF.fetch(`${APP}/api/auth/callback?code=code-session-test&state=${state}`, {
      redirect: 'manual',
      headers: { Cookie: `koe_oauth_state=${state}; koe_oauth_verifier=${verifier}` },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/onboarding');
    const sessionCookie = res.headers.getSetCookie().find((c) => c.startsWith('koe_session='))!;
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');
    const token = decodeURIComponent(sessionCookie.split(';')[0].split('=')[1]);
    const rows = await env.DB.prepare(`SELECT token_hash FROM sessions`).all<{ token_hash: string }>();
    const hashes = (rows.results ?? []).map((r) => r.token_hash);
    expect(hashes).not.toContain(token);

    const king = await loginKing();
    expect(king.user.role_level).toBe(4);
    expect(king.user.discord_user_id).toBe(KING_DISCORD_ID);
    const user = await env.DB.prepare(`SELECT * FROM users WHERE discord_user_id = ?`).bind('100000000000000102').first<any>();
    expect(user.discord_username).toBe('session_user');
    const record = await env.DB.prepare(`SELECT internal_id FROM immigration_records WHERE user_id = ?`).bind(user.id).first<{ internal_id: string }>();
    expect(record?.internal_id).toMatch(/^KOE-\d{4}-\d{6}$/);
  });

  it('rotates the session when the same browser signs in again', async () => {
    const first = await login('100000000000000103', 'rotate_user');
    const { state, verifier } = await startOAuth();
    await registerIdentity('code-rotate', { id: '100000000000000103', username: 'rotate_user' });
    const res = await SELF.fetch(`${APP}/api/auth/callback?code=code-rotate&state=${state}`, {
      redirect: 'manual',
      headers: { Cookie: `koe_session=${first.cookie}; koe_oauth_state=${state}; koe_oauth_verifier=${verifier}` },
    });
    expect(res.status).toBe(302);
    const oldMe = await SELF.fetch(`${APP}/api/auth/me`, { headers: { Cookie: `koe_session=${first.cookie}` } });
    expect(((await oldMe.json()) as any).authenticated).toBe(false);
    const newCookie = res.headers.getSetCookie().find((c) => c.startsWith('koe_session='))!.split(';')[0].split('=')[1];
    const newMe = await SELF.fetch(`${APP}/api/auth/me`, { headers: { Cookie: `koe_session=${decodeURIComponent(newCookie)}` } });
    expect(((await newMe.json()) as any).authenticated).toBe(true);
  });

  it('rejects expired sessions', async () => {
    const client = await login('100000000000000104', 'expired_user');
    await env.DB.prepare(`UPDATE sessions SET expires_at = ? WHERE user_id = ?`).bind('2020-01-01T00:00:00.000Z', client.user.id).run();
    const me = await client.get('/api/auth/me');
    expect(me.data.authenticated).toBe(false);
    const dashboard = await client.get('/api/me/dashboard');
    expect(dashboard.status).toBe(401);
  });

  it('requires the CSRF token for state-changing requests', async () => {
    const client = await loginAndOnboard('100000000000000105', 'csrf_user', 'CsrfPlayer');
    const noToken = await client.request('PUT', '/api/me/profile', { minecraft_username: 'CsrfPlayer2' }, { csrf: false });
    expect(noToken.status).toBe(403);
    expect(noToken.data.error.code).toBe('csrf_failed');
    const wrongToken = await client.request('PUT', '/api/me/profile', { minecraft_username: 'CsrfPlayer2' }, { csrf: false, headers: { 'X-CSRF-Token': 'wrong' } });
    expect(wrongToken.status).toBe(403);
    const logoutNoCsrf = await client.request('POST', '/api/auth/logout', undefined, { csrf: false });
    expect(logoutNoCsrf.status).toBe(403);
    const ok = await client.put('/api/me/profile', { minecraft_username: 'CsrfPlayer2' });
    expect(ok.status).toBe(200);
  });

  it('logs out by deleting the server-side session and clearing the cookie', async () => {
    const client = await loginAndOnboard('100000000000000106', 'logout_user', 'LogoutPlayer');
    const res = await client.post('/api/auth/logout');
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().some((c) => c.startsWith('koe_session=;') && c.includes('Max-Age=0'))).toBe(true);
    const me = await client.get('/api/auth/me');
    expect(me.data.authenticated).toBe(false);
    const sessions = await env.DB.prepare(`SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?`).bind(client.user.id).first<{ c: number }>();
    expect(sessions?.c).toBe(0);
    const audit = await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'auth.logout' AND actor_user_id = ?`).bind(client.user.id).first<{ c: number }>();
    expect(audit?.c).toBe(1);
  });

  it('links a Minecraft username during onboarding and rejects invalid or duplicate names', async () => {
    const client = await login('100000000000000107', 'onboard_user');
    const me = await client.get('/api/auth/me');
    expect(me.data.profile.onboarding_complete).toBe(false);

    const tooShort = await client.put('/api/me/profile', { minecraft_username: 'ab' });
    expect(tooShort.status).toBe(400);
    const badChars = await client.put('/api/me/profile', { minecraft_username: 'Bad Name!' });
    expect(badChars.status).toBe(400);

    const ok = await client.put('/api/me/profile', { minecraft_username: 'EelamBuilder', full_name: 'Nimal Perera' });
    expect(ok.status).toBe(200);
    expect(ok.data.profile.minecraft_username).toBe('EelamBuilder');
    expect(ok.data.profile.onboarding_complete).toBe(true);
    const record = await env.DB.prepare(`SELECT full_name FROM immigration_records WHERE user_id = ?`).bind(client.user.id).first<{ full_name: string }>();
    expect(record?.full_name).toBe('Nimal Perera');

    const other = await login('100000000000000108', 'onboard_other');
    const dupe = await other.put('/api/me/profile', { minecraft_username: 'eelambuilder' });
    expect(dupe.status).toBe(409);
    expect(dupe.data.error.code).toBe('minecraft_username_taken');

    // No second session is created just by asking who am I.
    const again = await login('100000000000000107', 'onboard_user');
    expect(again.user.id).toBe(client.user.id);
  });

  it('never trusts the username as an identifier', async () => {
    const a = await loginAndOnboard('100000000000000109', 'same_name', 'PlayerOne');
    const b = await loginAndOnboard('100000000000000110', 'same_name', 'PlayerTwo');
    expect(a.user.id).not.toBe(b.user.id);
    const users = await env.DB.prepare(`SELECT COUNT(*) AS c FROM users WHERE discord_username = 'same_name'`).first<{ c: number }>();
    expect(users?.c).toBe(2);
  });
});

import { env } from 'cloudflare:test';

export const FAKE_DISCORD = 'http://127.0.0.1:8799';
export const APP = 'https://portal.test';
export const KING_DISCORD_ID = '900000000000000001';
export const ROLE_IDS: Record<string, string> = {
  citizen: '700000000000000001',
  permanent_resident: '700000000000000002',
  visitor: '700000000000000003',
  business_visitor: '700000000000000004',
  diplomat: '700000000000000005',
  authorised_worker: '700000000000000006',
  immigration_officer: '700000000000000007',
};

export interface FakeState {
  members: Record<string, string[]>;
  nonMembers: string[];
  dms: { channel: string; recipient_id: string; content: string }[];
  roleChanges: { method: string; user_id: string; role_id: string; status: number }[];
  calls: { method: string; path: string }[];
}

export async function adminReset(): Promise<void> {
  await fetch(`${FAKE_DISCORD}/__admin/reset`, { method: 'POST', body: '{}' });
}

export async function adminConfigure(config: Record<string, unknown>): Promise<void> {
  await fetch(`${FAKE_DISCORD}/__admin/configure`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
}

export async function adminState(): Promise<FakeState> {
  const res = await fetch(`${FAKE_DISCORD}/__admin/state`);
  return (await res.json()) as FakeState;
}

export async function registerIdentity(code: string, identity: { id: string; username: string; global_name?: string | null; avatar?: string | null }) {
  await fetch(`${FAKE_DISCORD}/__admin/identities`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, identity: { global_name: null, avatar: null, ...identity } }),
  });
}

function cookiesFrom(response: Response): Record<string, string> {
  const jar: Record<string, string> = {};
  const list = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  for (const cookie of list) {
    const [pair] = cookie.split(';');
    const index = pair.indexOf('=');
    if (index > 0) jar[pair.slice(0, index).trim()] = decodeURIComponent(pair.slice(index + 1).trim());
  }
  return jar;
}

export interface ApiResult<T = any> {
  status: number;
  data: T;
  headers: Headers;
  text: string;
}

/** Test client bound to one signed-in user (session cookie + CSRF token). */
export class Client {
  constructor(
    public cookie: string,
    public csrf: string,
    public user: { id: string; discord_user_id: string; role_level: number; discord_username?: string },
  ) {}

  async request<T = any>(method: string, path: string, body?: unknown, options: { csrf?: boolean; rawBody?: BodyInit; headers?: Record<string, string> } = {}): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { Cookie: `koe_session=${this.cookie}`, ...(options.headers ?? {}) };
    if (options.csrf !== false && this.csrf && !['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = this.csrf;
    let payload: BodyInit | undefined;
    if (options.rawBody !== undefined) payload = options.rawBody;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await (await import('cloudflare:test')).SELF.fetch(`${APP}${path}`, { method, headers, body: payload });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { status: res.status, data, headers: res.headers, text };
  }

  get<T = any>(path: string) {
    return this.request<T>('GET', path);
  }
  post<T = any>(path: string, body?: unknown) {
    return this.request<T>('POST', path, body);
  }
  put<T = any>(path: string, body?: unknown) {
    return this.request<T>('PUT', path, body);
  }
  postForm<T = any>(path: string, form: FormData) {
    return this.request<T>('POST', path, undefined, { rawBody: form });
  }
}

/** Full Discord OAuth2 login through the real endpoints against the fake Discord server. */
export async function login(discordId: string, username: string, displayName?: string): Promise<Client> {
  const { SELF } = await import('cloudflare:test');
  const code = `code-${discordId}-${Math.random().toString(36).slice(2, 8)}`;
  await registerIdentity(code, { id: discordId, username, global_name: displayName ?? null });

  const start = await SELF.fetch(`${APP}/api/auth/login`, { redirect: 'manual' });
  const startCookies = cookiesFrom(start);
  if (start.status !== 302) throw new Error(`Login start failed: ${start.status}`);
  const state = startCookies.koe_oauth_state;
  const verifier = startCookies.koe_oauth_verifier;
  if (!state || !verifier) throw new Error('OAuth state cookies were not set');

  const callback = await SELF.fetch(`${APP}/api/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, {
    redirect: 'manual',
    headers: { Cookie: `koe_oauth_state=${state}; koe_oauth_verifier=${verifier}` },
  });
  if (callback.status !== 302) throw new Error(`OAuth callback failed: ${callback.status} ${await callback.clone().text()}`);
  const callbackCookies = cookiesFrom(callback);
  const session = callbackCookies.koe_session;
  if (!session) throw new Error('Session cookie was not set by callback');
  const meRes = await SELF.fetch(`${APP}/api/auth/me`, { headers: { Cookie: `koe_session=${session}` } });
  const me = (await meRes.json()) as { authenticated: boolean; user: any; csrf_token: string };
  if (!me.authenticated) throw new Error('Session not valid after login');
  return new Client(session, me.csrf_token, me.user);
}

export async function loginAndOnboard(discordId: string, username: string, minecraft: string, fullName?: string): Promise<Client> {
  const client = await login(discordId, username);
  const res = await client.put('/api/me/profile', { minecraft_username: minecraft, full_name: fullName ?? `Full Name ${minecraft}` });
  if (res.status !== 200) throw new Error(`Onboarding failed: ${res.status} ${JSON.stringify(res.data)}`);
  return client;
}

export async function createOfficer(king: Client, level: 2 | 3 | 4, discordId: string, username: string, minecraft: string): Promise<Client> {
  const client = await loginAndOnboard(discordId, username, minecraft, `Officer ${minecraft}`);
  const res = await king.post('/api/admin/officers', { user_id: client.user.id, level, title: level === 2 ? 'Immigration Officer' : 'Senior Immigration Officer' });
  if (res.status !== 200) throw new Error(`Could not create officer: ${res.status} ${JSON.stringify(res.data)}`);
  client.user.role_level = level;
  if (res.data.discord_sync) client.user.role_level = level;
  return client;
}

export async function loginKing(): Promise<Client> {
  const king = await loginAndOnboard(KING_DISCORD_ID, 'king_eelam', 'KingEelam', 'His Majesty the King');
  if (king.user.role_level !== 4) throw new Error('King was not promoted to level 4');
  return king;
}

/** Configure all Discord role mappings with test role IDs. */
export async function configureRoleMappings(king: Client, overrides: Record<string, string | null> = {}, resync = false): Promise<void> {
  const mappings = Object.entries(ROLE_IDS).map(([key, role_id]) => ({ key, role_id: key in overrides ? overrides[key] : role_id }));
  const res = await king.put('/api/admin/settings/role-mappings', { mappings, resync });
  if (res.status !== 200) throw new Error(`Role mapping setup failed: ${res.status} ${JSON.stringify(res.data)}`);
}

export async function getService(code: string): Promise<any> {
  const { SELF } = await import('cloudflare:test');
  const res = await SELF.fetch(`${APP}/api/public/config`);
  const data = (await res.json()) as { services: any[] };
  const service = data.services.find((s) => s.code === code);
  if (!service) throw new Error(`Service ${code} not found`);
  return service;
}

/** Build answers for every question of a service definition. */
export function answersFor(service: any, overrides: Record<string, string | null> = {}): { question_key: string; value: string | null }[] {
  const answers: { question_key: string; value: string | null }[] = [];
  for (const q of service.questions) {
    if (q.key in overrides) {
      answers.push({ question_key: q.key, value: overrides[q.key] });
      continue;
    }
    if (q.type === 'checkbox') answers.push({ question_key: q.key, value: 'true' });
    else if (q.type === 'file') answers.push({ question_key: q.key, value: null });
    else if (q.type === 'date') answers.push({ question_key: q.key, value: '2026-12-30' });
    else if (q.type === 'number') answers.push({ question_key: q.key, value: '1' });
    else if (q.type === 'select') answers.push({ question_key: q.key, value: q.options?.[0] ?? '' });
    else if (q.type === 'discord') answers.push({ question_key: q.key, value: '@discord_user' });
    else if (q.type === 'minecraft') answers.push({ question_key: q.key, value: 'TestPlayer' });
    else answers.push({ question_key: q.key, value: `Answer for ${q.label}`.slice(0, 200) });
  }
  return answers;
}

/** Create a draft, fill all answers, optionally edit, and submit. Returns the application id. */
export async function applyFor(client: Client, serviceCode: string, overrides: Record<string, string | null> = {}, options: { submit?: boolean; renewalOf?: string } = {}): Promise<string> {
  const service = await getService(serviceCode);
  const created = await client.post('/api/me/applications', { service_type: serviceCode, renewal_of_application_id: options.renewalOf ?? null });
  if (created.status !== 200) throw new Error(`Create draft failed: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data.application.id as string;
  const answers = answersFor(service, overrides);
  const saved = await client.put(`/api/applications/${id}/answers`, { answers });
  if (saved.status !== 200) throw new Error(`Save draft failed: ${saved.status} ${JSON.stringify(saved.data)}`);
  if (options.submit === false) return id;
  const submitted = await client.post(`/api/applications/${id}/submit`);
  if (submitted.status !== 200) throw new Error(`Submit failed: ${submitted.status} ${JSON.stringify(submitted.data)}`);
  return id;
}

export async function decide(client: Client, applicationId: string, decision: 'approve' | 'reject', reason = 'Reviewed and found in order.', extra: Record<string, unknown> = {}) {
  return client.post(`/api/admin/applications/${applicationId}/decision`, { decision, reason, ...extra });
}

export async function notificationCount(userId: string, kind?: string): Promise<number> {
  const row = kind
    ? await env.DB.prepare(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND kind = ?`).bind(userId, kind).first<{ c: number }>()
    : await env.DB.prepare(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ?`).bind(userId).first<{ c: number }>();
  return row?.c ?? 0;
}

export async function dbRecord(userId: string): Promise<any> {
  return env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(userId).first();
}

export function makePdfBytes(text = 'Supporting evidence'): Uint8Array {
  const body = `%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${text}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

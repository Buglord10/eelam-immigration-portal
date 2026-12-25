// Fake Discord HTTP server for tests. Runs in Node (vitest globalSetup) on a fixed
// local port. The Worker under test talks to it through real HTTP using the
// DISCORD_API_BASE binding. Tests inspect and control it through /__admin/* routes.
import http from 'node:http';

export const FAKE_DISCORD_PORT = 8799;

interface Identity {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

interface FakeState {
  identities: Record<string, Identity>; // code -> identity
  tokens: Record<string, string>; // access token -> discord user id
  members: Record<string, string[]>; // discord user id -> role ids
  nonMembers: string[];
  dropMembers: string[];
  autoJoin: boolean;
  dmClosed: string[];
  failRoleChanges: number | null; // HTTP status to force for PUT/DELETE role calls
  failRoleChangesCode: number;
  rateLimitRoleChanges: number; // number of upcoming role changes answered with 429
  roleChangeDelayMs: number;
  dms: { channel: string; recipient_id: string; content: string }[];
  roleChanges: { method: string; user_id: string; role_id: string; status: number }[];
  calls: { method: string; path: string }[];
}

function freshState(): FakeState {
  return {
    identities: {},
    tokens: {},
    members: {},
    nonMembers: [],
    dropMembers: [],
    autoJoin: true,
    dmClosed: [],
    failRoleChanges: null,
    failRoleChangesCode: 50013,
    rateLimitRoleChanges: 0,
    roleChangeDelayMs: 0,
    dms: [],
    roleChanges: [],
    calls: [],
  };
}

let state: FakeState = freshState();

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(text);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function handler(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${FAKE_DISCORD_PORT}`);
  const method = req.method ?? 'GET';
  const path = url.pathname;
  const raw = await readBody(req);
  let body: Record<string, unknown> = {};
  if (raw) {
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  // ---------------------------------------------------------------- admin API (test control)
  if (path === '/__admin/reset' && method === 'POST') {
    state = freshState();
    return send(res, 200, { ok: true });
  }
  if (path === '/__admin/state' && method === 'GET') {
    return send(res, 200, state);
  }
  if (path === '/__admin/configure' && method === 'POST') {
    const b = body as Partial<FakeState>;
    if (b.members) state.members = { ...state.members, ...b.members };
    if (b.dropMembers) for (const id of b.dropMembers) delete state.members[id];
    if (b.nonMembers) state.nonMembers = b.nonMembers;
    if (b.dmClosed) state.dmClosed = b.dmClosed;
    if (typeof b.autoJoin === 'boolean') state.autoJoin = b.autoJoin;
    if (b.failRoleChanges !== undefined) state.failRoleChanges = b.failRoleChanges;
    if (b.failRoleChangesCode !== undefined) state.failRoleChangesCode = b.failRoleChangesCode;
    if (b.rateLimitRoleChanges !== undefined) state.rateLimitRoleChanges = b.rateLimitRoleChanges;
    if (b.roleChangeDelayMs !== undefined) state.roleChangeDelayMs = b.roleChangeDelayMs;
    return send(res, 200, { ok: true });
  }
  if (path === '/__admin/identities' && method === 'POST') {
    // { code, identity } -> OAuth code that maps to a Discord identity
    const code = String(body.code ?? '');
    const identity = body.identity as Identity;
    state.identities[code] = identity;
    return send(res, 200, { ok: true });
  }

  state.calls.push({ method, path });

  // ---------------------------------------------------------------- OAuth2
  if (path === '/api/v10/oauth2/token' && method === 'POST') {
    const params = new URLSearchParams(raw);
    if (params.get('client_secret') !== 'test-client-secret' || params.get('client_id') !== 'test-client-id') {
      return send(res, 401, { error: 'invalid_client', error_description: 'Invalid client credentials' });
    }
    if (params.get('grant_type') !== 'authorization_code') {
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    const code = params.get('code') ?? '';
    const identity = state.identities[code];
    if (!identity) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid code' });
    if (!params.get('redirect_uri')) return send(res, 400, { error: 'invalid_request', error_description: 'redirect_uri required' });
    if (!params.get('code_verifier')) return send(res, 400, { error: 'invalid_request', error_description: 'code_verifier required' });
    const token = `discord-token-${identity.id}-${code}`;
    state.tokens[token] = identity.id;
    state.identities[token] = identity;
    if (state.autoJoin && !state.nonMembers.includes(identity.id) && !state.members[identity.id]) {
      state.members[identity.id] = [];
    }
    return send(res, 200, { access_token: token, token_type: 'Bearer', expires_in: 604800, scope: 'identify' });
  }

  // ---------------------------------------------------------------- users
  if (path === '/api/v10/users/@me' && method === 'GET') {
    const auth = req.headers.authorization ?? '';
    const token = auth.replace(/^Bearer\s+/i, '');
    const identity = state.identities[token];
    if (!identity || state.tokens[token]) {
      // OAuth access tokens are stored in identities by token key too (see above).
    }
    if (!identity) return send(res, 401, { message: '401: Unauthorized', code: 0 });
    return send(res, 200, identity);
  }
  if (path === '/api/v10/users/@me/channels' && method === 'POST') {
    if (!(req.headers.authorization ?? '').startsWith('Bot ')) return send(res, 401, { message: '401: Unauthorized', code: 0 });
    const recipient = String(body.recipient_id ?? '');
    if (state.dmClosed.includes(recipient)) {
      return send(res, 403, { message: 'Cannot send messages to this user', code: 50007 });
    }
    return send(res, 200, { id: `dm-${recipient}`, type: 1, recipients: [{ id: recipient }] });
  }

  // ---------------------------------------------------------------- guild member roles
  const roleMatch = /^\/api\/v10\/guilds\/([^/]+)\/members\/([^/]+)\/roles\/([^/]+)$/.exec(path);
  if (roleMatch && (method === 'PUT' || method === 'DELETE')) {
    const [, guildId, userId, roleId] = roleMatch;
    if (guildId !== '111111111111111111') return send(res, 404, { message: 'Unknown Guild', code: 10004 });
    if (!(req.headers.authorization ?? '').startsWith('Bot test-bot-token')) return send(res, 401, { message: '401: Unauthorized', code: 0 });
    if (state.roleChangeDelayMs > 0) await new Promise((r) => setTimeout(r, state.roleChangeDelayMs));
    if (state.rateLimitRoleChanges > 0) {
      state.rateLimitRoleChanges -= 1;
      state.roleChanges.push({ method, user_id: userId, role_id: roleId, status: 429 });
      return send(res, 429, { message: 'You are being rate limited.', retry_after: 0.05, global: false }, { 'Retry-After': '0.05' });
    }
    if (state.failRoleChanges !== null) {
      state.roleChanges.push({ method, user_id: userId, role_id: roleId, status: state.failRoleChanges });
      return send(res, state.failRoleChanges, { message: 'Missing Permissions', code: state.failRoleChangesCode });
    }
    const roles = state.members[userId];
    if (!roles) {
      state.roleChanges.push({ method, user_id: userId, role_id: roleId, status: 404 });
      return send(res, 404, { message: 'Unknown Member', code: 10007 });
    }
    if (method === 'PUT') {
      if (!roles.includes(roleId)) roles.push(roleId);
      state.roleChanges.push({ method, user_id: userId, role_id: roleId, status: 204 });
      res.writeHead(204);
      return res.end();
    }
    const index = roles.indexOf(roleId);
    if (index !== -1) roles.splice(index, 1);
    state.roleChanges.push({ method, user_id: userId, role_id: roleId, status: 204 });
    res.writeHead(204);
    return res.end();
  }

  const memberMatch = /^\/api\/v10\/guilds\/([^/]+)\/members\/([^/]+)$/.exec(path);
  if (memberMatch && method === 'GET') {
    const [, guildId, userId] = memberMatch;
    if (guildId !== '111111111111111111') return send(res, 404, { message: 'Unknown Guild', code: 10004 });
    if (!(req.headers.authorization ?? '').startsWith('Bot test-bot-token')) return send(res, 401, { message: '401: Unauthorized', code: 0 });
    const roles = state.members[userId];
    if (!roles) return send(res, 404, { message: 'Unknown Member', code: 10007 });
    return send(res, 200, { user: { id: userId }, roles, nick: null });
  }

  // ---------------------------------------------------------------- messages
  const messageMatch = /^\/api\/v10\/channels\/([^/]+)\/messages$/.exec(path);
  if (messageMatch && method === 'POST') {
    if (!(req.headers.authorization ?? '').startsWith('Bot ')) return send(res, 401, { message: '401: Unauthorized', code: 0 });
    const channel = decodeURIComponent(messageMatch[1]);
    const recipient = channel.replace(/^dm-/, '');
    if (state.dmClosed.includes(recipient)) {
      return send(res, 403, { message: 'Cannot send messages to this user', code: 50007 });
    }
    state.dms.push({ channel, recipient_id: recipient, content: String(body.content ?? '') });
    return send(res, 200, { id: `message-${state.dms.length}`, channel_id: channel });
  }

  return send(res, 404, { message: '404: Not Found', code: 0 });
}

export default async function setup() {
  const server = http.createServer((req, res) => {
    handler(req, res).catch((error) => {
      console.error('Fake Discord server error', error);
      send(res, 500, { message: 'fake server error' });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(FAKE_DISCORD_PORT, '127.0.0.1', () => resolve());
  });
  return async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}

import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { APP, adminState, configureRoleMappings, loginAndOnboard, loginKing, ROLE_IDS } from './helpers';

describe('smoke: runtime, database and fake Discord connectivity', () => {
  beforeAll(async () => {
    // The fake Discord server auto-joins signed-in users to the test guild.
    await fetch('http://127.0.0.1:8799/__admin/reset', { method: 'POST', body: '{}' });
  });

  it('serves the health endpoint and applies migrations', async () => {
    const res = await SELF.fetch(`${APP}/api/health`);
    expect(res.status).toBe(200);
    const tables = await env.DB.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all<{ name: string }>();
    const names = (tables.results ?? []).map((t) => t.name);
    expect(names).toContain('users');
    expect(names).toContain('applications');
    expect(names).toContain('discord_role_mappings');
    const mappings = await env.DB.prepare(`SELECT COUNT(*) AS c FROM discord_role_mappings`).first<{ c: number }>();
    expect(mappings?.c).toBe(7);
  });

  it('signs in through Discord OAuth against the fake Discord server and promotes the King', async () => {
    const applicant = await loginAndOnboard('100000000000000001', 'alice', 'AliceMC');
    expect(applicant.user.discord_username).toBe('alice');
    expect(applicant.user.role_level).toBe(1);
    expect(applicant.csrf.length).toBeGreaterThan(10);

    const king = await loginKing();
    expect(king.user.role_level).toBe(4);
    await configureRoleMappings(king, {}, true);
    const state = await adminState();
    expect(state.roleChanges.some((c) => c.role_id === ROLE_IDS.immigration_officer)).toBe(true);
    expect(state.members[king.user.discord_user_id]).toContain(ROLE_IDS.immigration_officer);
  });
});

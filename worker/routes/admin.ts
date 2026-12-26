import { z } from 'zod';
import {
  DECIDABLE_STATUSES,
  addComment,
  decideApplication,
  requestAdditionalInfo,
  resyncAllUsers,
  startReview,
} from '../applications';
import { requireOfficer } from '../auth';
import { audit } from '../audit';
import {
  expirySettingsSchema,
  getExpirySettings,
  getRoleMappings,
  getServices,
  roleMappingsPayloadSchema,
  saveExpirySettings,
  saveServices,
  servicesPayloadSchema,
} from '../config';
import {
  getStoredIntegrations,
  integrationStatus,
  resolveIntegrations,
  saveStoredIntegrations,
  type StoredIntegrations,
} from '../integrations';
import { queueAndRunReconcile, retryUserSync } from '../sync';
import { ApiError, addDaysIso, nowIso, parseJson } from '../http';
import { getRegisterRecord } from '../records';
import { buildApplicationDetail } from './shared';
import type { Router } from '../router';
import type { ApplicationRow, DocumentRow, ProfileRow, SyncJobRow, UserRow, VisaRow } from '../types';
import { publicUser } from '../users';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function parseDetails(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

const notesSchema = z.object({
  body: z.string().trim().min(1, 'Write a note first.').max(5000),
  internal: z.boolean(),
});

const requestInfoSchema = z.object({
  message: z.string().trim().min(5, 'Describe what information you need.').max(2000),
});

const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(3, 'Record a reason for the decision.').max(2000),
  validity_days: z.number().int().min(1).max(3650).nullish(),
});

const officerSchema = z.object({
  user_id: z.string().trim().min(1).max(80),
  level: z.number().int().min(1).max(4),
  title: z.string().trim().max(100).optional(),
});

export function registerAdminRoutes(router: Router): void {
  // ------------------------------------------------------------------ Applications
  router.get('/api/admin/applications', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 2);
    const q = ctx.url.searchParams;
    const search = (q.get('search') ?? '').trim().slice(0, 100);
    const type = (q.get('type') ?? '').trim().slice(0, 60);
    const status = (q.get('status') ?? '').trim().slice(0, 40);
    const sort = q.get('sort') ?? 'submitted_desc';
    const page = Math.max(1, parseInt(q.get('page') ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(q.get('limit') ?? '25', 10) || 25));

    const where: string[] = [`a.status != 'draft'`];
    const binds: unknown[] = [];
    if (type) {
      where.push('a.service_type = ?');
      binds.push(type);
    }
    if (status) {
      if (status === 'draft') {
        return { items: [], total: 0, page, pages: 0, limit };
      }
      where.push('a.status = ?');
      binds.push(status);
    }
    if (search) {
      const like = `%${escapeLike(search)}%`;
      where.push(
        `(u.discord_user_id LIKE ? ESCAPE '\\' OR u.discord_username LIKE ? ESCAPE '\\' OR p.minecraft_username LIKE ? ESCAPE '\\' OR p.full_name LIKE ? ESCAPE '\\' OR a.reference LIKE ? ESCAPE '\\' OR a.service_name LIKE ? ESCAPE '\\')`,
      );
      binds.push(like, like, like, like, like, like);
    }
    const orderBy: Record<string, string> = {
      submitted_desc: 'COALESCE(a.submitted_at, a.created_at) DESC',
      submitted_asc: 'COALESCE(a.submitted_at, a.created_at) ASC',
      updated_desc: 'a.updated_at DESC',
      created_asc: 'a.created_at ASC',
    };
    const order = orderBy[sort] ?? orderBy.submitted_desc;
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await ctx.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM applications a JOIN users u ON u.id = a.user_id LEFT JOIN profiles p ON p.user_id = a.user_id ${whereSql}`,
    )
      .bind(...binds)
      .first<{ total: number }>();
    const rows = (
      await ctx.env.DB.prepare(
        `SELECT a.id, a.reference, a.service_category, a.service_type, a.service_name, a.status, a.created_at, a.updated_at,
                a.submitted_at, a.decided_at, a.user_id, a.reviewer_user_id,
                u.discord_user_id, u.discord_username, u.discord_display_name,
                p.minecraft_username, p.full_name
         FROM applications a JOIN users u ON u.id = a.user_id LEFT JOIN profiles p ON p.user_id = a.user_id
         ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
        .bind(...binds, limit, (page - 1) * limit)
        .all<{
          id: string;
          reference: string;
          service_category: string;
          service_type: string;
          service_name: string;
          status: string;
          created_at: string;
          updated_at: string;
          submitted_at: string | null;
          decided_at: string | null;
          user_id: string;
          reviewer_user_id: string | null;
          discord_user_id: string;
          discord_username: string;
          discord_display_name: string | null;
          minecraft_username: string | null;
          full_name: string | null;
        }>()
    ).results ?? [];
    const services = await getServices(ctx.env);
    const minLevelByCode = new Map(services.map((s) => [s.code, s.min_reviewer_level]));
    const items = rows.map((row) => {
      const minLevel = minLevelByCode.get(row.service_type) ?? 2;
      return {
        id: row.id,
        reference: row.reference,
        service_category: row.service_category,
        service_type: row.service_type,
        service_name: row.service_name,
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
        submitted_at: row.submitted_at,
        decided_at: row.decided_at,
        reviewer_user_id: row.reviewer_user_id,
        min_reviewer_level: minLevel,
        sensitive: minLevel >= 3,
        decidable:
          row.user_id !== actor.id && actor.role_level >= minLevel && DECIDABLE_STATUSES.includes(row.status),
        applicant: {
          user_id: row.user_id,
          discord_user_id: row.discord_user_id,
          discord_username: row.discord_username,
          discord_display_name: row.discord_display_name,
          minecraft_username: row.minecraft_username,
          full_name: row.full_name,
        },
      };
    });
    const total = totalRow?.total ?? 0;
    return { items, total, page, pages: Math.ceil(total / limit), limit };
  });

  router.get('/api/admin/applications/:id', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 2);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const detail = await buildApplicationDetail(ctx.env, app, { id: actor.id, role_level: actor.role_level }, true);
    const syncJobs =
      (
        await ctx.env.DB.prepare(`SELECT * FROM discord_sync_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`).bind(app.user_id).all<SyncJobRow>()
      ).results ?? [];
    const record = await ctx.env.DB.prepare(`SELECT * FROM immigration_records WHERE user_id = ?`).bind(app.user_id).first<{
      discord_sync_status: string;
      discord_sync_error: string | null;
      discord_synced_at: string | null;
    }>();
    return { ...detail, sync_jobs: syncJobs, sync_state: record ?? null };
  });

  router.post('/api/admin/applications/:id/review', async (ctx) => {
    const { user: actor, session } = await requireOfficer(ctx, 2);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const updated = await startReview(ctx.env, { user: actor, session }, app);
    return buildApplicationDetail(ctx.env, updated, { id: actor.id, role_level: actor.role_level }, true);
  });

  router.post('/api/admin/applications/:id/request-info', async (ctx) => {
    const { user: actor, session } = await requireOfficer(ctx, 2);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const body = await parseJson(ctx.request, requestInfoSchema);
    const updated = await requestAdditionalInfo(ctx.env, { user: actor, session }, app, body.message);
    return buildApplicationDetail(ctx.env, updated, { id: actor.id, role_level: actor.role_level }, true);
  });

  router.post('/api/admin/applications/:id/notes', async (ctx) => {
    const { user: actor, session } = await requireOfficer(ctx, 2);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const body = await parseJson(ctx.request, notesSchema);
    await addComment(ctx.env, { user: actor, session }, app, body.body, body.internal);
    return buildApplicationDetail(ctx.env, app, { id: actor.id, role_level: actor.role_level }, true);
  });

  router.post('/api/admin/applications/:id/decision', async (ctx) => {
    const { user: actor, session } = await requireOfficer(ctx, 2);
    const app = await ctx.env.DB.prepare(`SELECT * FROM applications WHERE id = ?`).bind(ctx.params.id).first<ApplicationRow>();
    if (!app) throw new ApiError(404, 'not_found', 'Application not found.');
    const body = await parseJson(ctx.request, decisionSchema);
    const result = await decideApplication(ctx.env, { user: actor, session }, app, {
      decision: body.decision,
      reason: body.reason,
      validity_days: body.validity_days ?? null,
    });
    const detail = await buildApplicationDetail(ctx.env, result.application, { id: actor.id, role_level: actor.role_level }, true);
    return { ...detail, decision_result: { document_id: result.document_id, discord_sync: result.discord_sync } };
  });

  // ------------------------------------------------------------------ Immigration register
  router.get('/api/admin/register', async (ctx) => {
    await requireOfficer(ctx, 2);
    const search = (ctx.url.searchParams.get('search') ?? '').trim().slice(0, 100);
    const where: string[] = [];
    const binds: unknown[] = [];
    if (search) {
      const like = `%${escapeLike(search)}%`;
      where.push(
        `(r.internal_id LIKE ? ESCAPE '\\' OR u.discord_user_id LIKE ? ESCAPE '\\' OR u.discord_username LIKE ? ESCAPE '\\' OR p.minecraft_username LIKE ? ESCAPE '\\' OR p.full_name LIKE ? ESCAPE '\\' OR r.full_name LIKE ? ESCAPE '\\')`,
      );
      binds.push(like, like, like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = (
      await ctx.env.DB.prepare(
        `SELECT r.id, r.user_id, r.internal_id, r.full_name, r.citizenship_status, r.citizenship_route,
                r.residency_status, r.current_visa_id, r.discord_sync_status, r.discord_sync_error, r.discord_synced_at,
                r.created_at, r.updated_at,
                u.discord_user_id, u.discord_username, u.discord_display_name, u.role_level,
                p.minecraft_username,
                v.visa_number AS current_visa_number, v.visa_type AS current_visa_type, v.expires_at AS current_visa_expires_at
         FROM immigration_records r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN profiles p ON p.user_id = r.user_id
         LEFT JOIN visas v ON v.id = r.current_visa_id
         ${whereSql}
         ORDER BY r.created_at DESC LIMIT 200`,
      )
        .bind(...binds)
        .all<Record<string, unknown>>()
    ).results ?? [];
    const services = await getServices(ctx.env);
    const nameByCode = new Map(services.map((s) => [s.code, s.name]));
    return {
      items: rows.map((row) => ({
        ...row,
        current_visa_name: row.current_visa_type ? nameByCode.get(row.current_visa_type as string) ?? row.current_visa_type : null,
        citizenship_route_name: row.citizenship_route ? nameByCode.get(row.citizenship_route as string) ?? row.citizenship_route : null,
      })),
    };
  });

  router.get('/api/admin/register/:userId', async (ctx) => {
    await requireOfficer(ctx, 2);
    const register = await getRegisterRecord(ctx.env, ctx.params.userId);
    if (!register) throw new ApiError(404, 'not_found', 'Register record not found.');
    const services = await getServices(ctx.env);
    const nameByCode = new Map(services.map((s) => [s.code, s.name]));
    return {
      register: {
        ...register,
        user: publicUser(register.user),
        service_names: Object.fromEntries(services.map((s) => [s.code, s.name])),
      },
      service_names: Object.fromEntries([...nameByCode.entries()]),
    };
  });

  router.post('/api/admin/users/:userId/retry-sync', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 2);
    const target = await ctx.env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(ctx.params.userId).first<{ id: string }>();
    if (!target) throw new ApiError(404, 'not_found', 'User not found.');
    const result = await retryUserSync(ctx.env, target.id, { userId: actor.id, discordUserId: actor.discord_user_id });
    const record = await ctx.env.DB.prepare(
      `SELECT discord_sync_status, discord_sync_error, discord_synced_at FROM immigration_records WHERE user_id = ?`,
    )
      .bind(target.id)
      .first();
    return { result, sync_state: record ?? null };
  });

  // ------------------------------------------------------------------ Statistics
  router.get('/api/admin/stats', async (ctx) => {
    await requireOfficer(ctx, 2);
    const db = ctx.env.DB;
    const now = new Date();
    const nowIsoStr = now.toISOString();
    const soon = addDaysIso(now, 7);
    const count = async (sql: string, ...binds: unknown[]) => {
      const row = await db.prepare(sql).bind(...binds).first<{ c: number }>();
      return row?.c ?? 0;
    };
    const [
      citizens,
      permanentResidents,
      activeVisas,
      expiringSoon,
      awaitingReview,
      approvedTotal,
      rejectedTotal,
      expiredVisas,
      withdrawnTotal,
      draftsTotal,
    ] = await Promise.all([
      count(`SELECT COUNT(*) AS c FROM immigration_records WHERE citizenship_status = 'citizen'`),
      count(`SELECT COUNT(*) AS c FROM immigration_records WHERE residency_status = 'permanent_resident'`),
      count(`SELECT COUNT(*) AS c FROM visas WHERE status = 'active' AND expires_at > ?`, nowIsoStr),
      count(`SELECT COUNT(*) AS c FROM visas WHERE status = 'active' AND expires_at > ? AND expires_at <= ?`, nowIsoStr, soon),
      count(`SELECT COUNT(*) AS c FROM applications WHERE status IN ('submitted','under_review','additional_info_required')`),
      count(`SELECT COUNT(*) AS c FROM applications WHERE status = 'approved'`),
      count(`SELECT COUNT(*) AS c FROM applications WHERE status = 'rejected'`),
      count(`SELECT COUNT(*) AS c FROM visas WHERE status = 'expired'`),
      count(`SELECT COUNT(*) AS c FROM applications WHERE status = 'withdrawn'`),
      count(`SELECT COUNT(*) AS c FROM applications WHERE status = 'draft'`),
    ]);

    const byStatus = (
      await db.prepare(`SELECT status, COUNT(*) AS count FROM applications WHERE status != 'draft' GROUP BY status ORDER BY status`).all<{ status: string; count: number }>()
    ).results ?? [];
    const byCategory = (
      await db.prepare(
        `SELECT service_type, service_name, service_category,
                COUNT(*) AS total,
                SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
                SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
                SUM(CASE WHEN status IN ('submitted','under_review','additional_info_required') THEN 1 ELSE 0 END) AS pending
         FROM applications WHERE status != 'draft' GROUP BY service_type, service_name, service_category ORDER BY total DESC`,
      ).all<{ service_type: string; service_name: string; service_category: string; total: number; approved: number; rejected: number; pending: number }>()
    ).results ?? [];
    const citizenshipByRoute = (
      await db.prepare(`SELECT citizenship_route, COUNT(*) AS count FROM immigration_records WHERE citizenship_status = 'citizen' GROUP BY citizenship_route`).all<{ citizenship_route: string | null; count: number }>()
    ).results ?? [];

    // Monthly trend for the last 12 months.
    const months: string[] = [];
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      months.push(d.toISOString().slice(0, 7));
    }
    const since = `${months[0]}-01T00:00:00.000Z`;
    const submittedRows = (
      await db.prepare(`SELECT strftime('%Y-%m', submitted_at) AS month, COUNT(*) AS count FROM applications WHERE submitted_at >= ? GROUP BY month`).bind(since).all<{ month: string; count: number }>()
    ).results ?? [];
    const approvedRows = (
      await db.prepare(`SELECT strftime('%Y-%m', decided_at) AS month, COUNT(*) AS count FROM applications WHERE status = 'approved' AND decided_at >= ? GROUP BY month`).bind(since).all<{ month: string; count: number }>()
    ).results ?? [];
    const rejectedRows = (
      await db.prepare(`SELECT strftime('%Y-%m', decided_at) AS month, COUNT(*) AS count FROM applications WHERE status = 'rejected' AND decided_at >= ? GROUP BY month`).bind(since).all<{ month: string; count: number }>()
    ).results ?? [];
    const toMap = (rows: { month: string; count: number }[]) => new Map(rows.map((r) => [r.month, r.count]));
    const sMap = toMap(submittedRows);
    const aMap = toMap(approvedRows);
    const rMap = toMap(rejectedRows);
    const trends = months.map((month) => ({
      month,
      submitted: sMap.get(month) ?? 0,
      approved: aMap.get(month) ?? 0,
      rejected: rMap.get(month) ?? 0,
    }));

    const recentVolumes = await db.prepare(`SELECT COUNT(*) AS c FROM documents WHERE status = 'valid'`).first<{ c: number }>();

    return {
      totals: {
        citizens,
        permanent_residents: permanentResidents,
        active_visa_holders: activeVisas,
        expiring_soon: expiringSoon,
        awaiting_review: awaitingReview,
        approved_applications: approvedTotal,
        rejected_applications: rejectedTotal,
        expired_visas: expiredVisas,
        withdrawn_applications: withdrawnTotal,
        draft_applications: draftsTotal,
        valid_documents: recentVolumes?.c ?? 0,
      },
      by_status: byStatus,
      by_category: byCategory,
      citizenship_by_route: citizenshipByRoute,
      trends,
      generated_at: nowIsoStr,
    };
  });

  // ------------------------------------------------------------------ Officers and permissions
  router.get('/api/admin/officers', async (ctx) => {
    await requireOfficer(ctx, 3);
    const search = (ctx.url.searchParams.get('search') ?? '').trim().slice(0, 100);
    const officers = (
      await ctx.env.DB.prepare(
        `SELECT u.id, u.discord_user_id, u.discord_username, u.discord_display_name, u.role_level,
                p.minecraft_username, o.title, o.active AS officer_active, o.granted_at, o.updated_at AS officer_updated_at
         FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN officers o ON o.user_id = u.id
         WHERE u.role_level >= 2 ORDER BY u.role_level DESC, u.discord_username ASC`,
      ).all<Record<string, unknown>>()
    ).results ?? [];
    let candidates: Record<string, unknown>[] = [];
    if (search.length >= 2) {
      const like = `%${escapeLike(search)}%`;
      candidates = (
        await ctx.env.DB.prepare(
          `SELECT u.id, u.discord_user_id, u.discord_username, u.discord_display_name, u.role_level,
                  p.minecraft_username, p.full_name
           FROM users u LEFT JOIN profiles p ON p.user_id = u.id
           WHERE u.role_level = 1 AND (u.discord_user_id LIKE ? ESCAPE '\\' OR u.discord_username LIKE ? ESCAPE '\\' OR p.minecraft_username LIKE ? ESCAPE '\\' OR p.full_name LIKE ? ESCAPE '\\')
           ORDER BY u.created_at DESC LIMIT 10`,
        )
          .bind(like, like, like, like)
          .all<Record<string, unknown>>()
      ).results ?? [];
    }
    return { officers, candidates };
  });

  router.post('/api/admin/officers', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 3);
    const body = await parseJson(ctx.request, officerSchema);
    const target = await ctx.env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(body.user_id).first<UserRow>();
    if (!target) throw new ApiError(404, 'not_found', 'User not found.');
    if (target.id === actor.id) throw new ApiError(403, 'self_change_forbidden', 'You cannot change your own permission level.');
    if (actor.role_level < 4 && target.role_level >= 4) {
      throw new ApiError(403, 'forbidden', 'Only the King / Super Administrator can change a level 4 account.');
    }
    if (actor.role_level < 4 && body.level > 3) {
      throw new ApiError(403, 'forbidden', 'Only the King / Super Administrator can grant level 4.');
    }
    if (body.level === target.role_level) {
      throw new ApiError(400, 'no_change', 'That user already has this permission level.');
    }
    const now = nowIso();
    const previous = target.role_level;
    const statements: D1PreparedStatement[] = [
      ctx.env.DB.prepare(`UPDATE users SET role_level = ?, updated_at = ? WHERE id = ?`).bind(body.level, now, target.id),
    ];
    if (body.level >= 2) {
      const existing = await ctx.env.DB.prepare(`SELECT id FROM officers WHERE user_id = ?`).bind(target.id).first<{ id: string }>();
      if (existing) {
        statements.push(
          ctx.env.DB.prepare(`UPDATE officers SET title = COALESCE(?, title), active = 1, updated_at = ? WHERE user_id = ?`).bind(body.title ?? null, now, target.id),
        );
      } else {
        statements.push(
          ctx.env.DB.prepare(`INSERT INTO officers (id, user_id, title, active, granted_by, granted_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)`).bind(
            crypto.randomUUID(),
            target.id,
            body.title ?? null,
            actor.id,
            now,
            now,
          ),
        );
      }
    } else {
      statements.push(ctx.env.DB.prepare(`UPDATE officers SET active = 0, updated_at = ? WHERE user_id = ?`).bind(now, target.id));
    }
    await ctx.env.DB.batch(statements);
    await audit(ctx.env, {
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      action: 'officer.level_changed',
      entityType: 'user',
      entityId: target.id,
      details: { from: previous, to: body.level, discord_user_id: target.discord_user_id, title: body.title ?? null },
    });
    const sync = await queueAndRunReconcile(ctx.env, {
      userId: target.id,
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      source: 'officer_level',
    });
    const updated = (await ctx.env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(target.id).first<UserRow>())!;
    return { user: publicUser(updated), discord_sync: sync.jobId ? sync : null };
  });

  // ------------------------------------------------------------------ Settings (King / Super Administrator only)
  router.get('/api/admin/settings', async (ctx) => {
    await requireOfficer(ctx, 4);
    const [services, expiry, mappings, resolved, stored] = await Promise.all([
      getServices(ctx.env),
      getExpirySettings(ctx.env),
      getRoleMappings(ctx.env),
      resolveIntegrations(ctx.env),
      getStoredIntegrations(ctx.env),
    ]);
    return { services, expiry, role_mappings: mappings, integrations: integrationStatus(resolved, stored) };
  });

  // Discord and other integration settings. Values saved here take priority over
  // Cloudflare environment variables and secrets. Secret values are write-only.
  const integrationsPayloadSchema = z.object({
    discord_client_id: z
      .string()
      .trim()
      .max(100)
      .regex(/^[A-Za-z0-9_.-]*$/, 'The client ID may only contain letters, numbers, dots, dashes and underscores.')
      .optional(),
    discord_guild_id: z
      .string()
      .trim()
      .regex(/^(\d{5,25})?$/, 'A Discord server ID is a 5-25 digit number, or empty.')
      .optional(),
    king_discord_id: z
      .string()
      .trim()
      .regex(/^(\d{5,25})?$/, 'A Discord user ID is a 5-25 digit number, or empty.')
      .optional(),
    // undefined = keep the saved value, null = remove the saved value, string = save a new value.
    discord_client_secret: z.string().trim().max(300).nullable().optional(),
    discord_bot_token: z.string().trim().max(300).nullable().optional(),
  });

  router.put('/api/admin/settings/integrations', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 4);
    const body = await parseJson(ctx.request, integrationsPayloadSchema);
    const stored = await getStoredIntegrations(ctx.env);
    const next: StoredIntegrations = { ...stored };
    const changed: string[] = [];

    const plainFields = ['discord_client_id', 'discord_guild_id', 'king_discord_id'] as const;
    for (const field of plainFields) {
      const value = body[field];
      if (value === undefined) continue;
      const trimmed = value.trim();
      if (trimmed) next[field] = trimmed;
      else delete next[field];
      changed.push(field);
    }
    for (const field of ['discord_client_secret', 'discord_bot_token'] as const) {
      const value = body[field];
      if (value === undefined) continue;
      if (value === null || value.trim() === '') delete next[field];
      else next[field] = value.trim();
      changed.push(field);
    }

    await saveStoredIntegrations(ctx.env, next, actor.id);
    await audit(ctx.env, {
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      action: 'settings.integrations_updated',
      entityType: 'settings',
      entityId: 'integrations',
      // Record which fields changed and whether a secret is stored, never the secret values.
      details: {
        changed,
        secrets_stored: {
          discord_client_secret: Boolean(next.discord_client_secret),
          discord_bot_token: Boolean(next.discord_bot_token),
        },
      },
    });
    const [resolved, freshStored] = await Promise.all([resolveIntegrations(ctx.env), getStoredIntegrations(ctx.env)]);
    return { integrations: integrationStatus(resolved, freshStored) };
  });

  router.put('/api/admin/settings/services', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 4);
    const body = await parseJson(ctx.request, servicesPayloadSchema);
    await saveServices(ctx.env, body.services, actor.id);
    await audit(ctx.env, {
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      action: 'settings.services_updated',
      entityType: 'settings',
      entityId: 'services',
      details: { services: body.services.map((s) => ({ code: s.code, active: s.active, validity_days: s.validity_days, min_reviewer_level: s.min_reviewer_level })) },
    });
    return { services: await getServices(ctx.env) };
  });

  router.put('/api/admin/settings/expiry', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 4);
    const body = await parseJson(ctx.request, expirySettingsSchema);
    await saveExpirySettings(ctx.env, body, actor.id);
    await audit(ctx.env, {
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      action: 'settings.expiry_updated',
      entityType: 'settings',
      entityId: 'expiry',
      details: body,
    });
    return { expiry: await getExpirySettings(ctx.env) };
  });

  const roleMappingUpdateSchema = roleMappingsPayloadSchema.extend({ resync: z.boolean().optional() });
  router.put('/api/admin/settings/role-mappings', async (ctx) => {
    const { user: actor } = await requireOfficer(ctx, 4);
    const body = await parseJson(ctx.request, roleMappingUpdateSchema);
    const now = nowIso();
    // Role IDs that were managed before this change and are no longer part of any mapping.
    const previousMappings = await getRoleMappings(ctx.env);
    const newRoleIds = new Set(body.mappings.map((m) => m.role_id).filter((id): id is string => !!id));
    const obsoleteRoleIds = previousMappings
      .map((m) => m.role_id)
      .filter((id): id is string => !!id && !newRoleIds.has(id));
    const statements: D1PreparedStatement[] = [];
    for (const mapping of body.mappings) {
      statements.push(
        ctx.env.DB.prepare(`UPDATE discord_role_mappings SET role_id = ?, updated_at = ?, updated_by = ? WHERE key = ?`).bind(mapping.role_id, now, actor.id, mapping.key),
      );
    }
    await ctx.env.DB.batch(statements);
    await audit(ctx.env, {
      actorUserId: actor.id,
      actorDiscordId: actor.discord_user_id,
      action: 'settings.role_mappings_updated',
      entityType: 'settings',
      entityId: 'role_mappings',
      details: { mappings: body.mappings, resync: !!body.resync },
    });
    let resync: { queued: number } | null = null;
    if (body.resync) {
      resync = await resyncAllUsers(ctx.env, { user: actor }, obsoleteRoleIds);
    }
    return { role_mappings: await getRoleMappings(ctx.env), resync };
  });

  router.get('/api/admin/audit', async (ctx) => {
    await requireOfficer(ctx, 3);
    const limit = Math.min(200, Math.max(1, parseInt(ctx.url.searchParams.get('limit') ?? '50', 10) || 50));
    const rows = (
      await ctx.env.DB.prepare(
        `SELECT l.id, l.actor_user_id, l.actor_discord_id, l.action, l.entity_type, l.entity_id, l.details, l.created_at,
                COALESCE(u.discord_display_name, u.discord_username) AS actor_name
         FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_user_id
         ORDER BY l.created_at DESC LIMIT ?`,
      )
        .bind(limit)
        .all<{ id: string; actor_user_id: string | null; actor_discord_id: string | null; action: string; entity_type: string | null; entity_id: string | null; details: string | null; created_at: string; actor_name: string | null }>()
    ).results ?? [];
    return { items: rows.map((r) => ({ ...r, details: parseDetails(r.details) })) };
  });
}

// Keep type imports used by generated declarations.
export type _AdminRouteTypes = ApplicationRow | DocumentRow | ProfileRow | VisaRow;

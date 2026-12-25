import { ensureDefaults } from './config';
import type { Env } from './env';
import { runScheduled } from './expiry';
import { json } from './http';
import { Router, type Ctx } from './router';
import { registerAdminRoutes } from './routes/admin';
import { registerApplicantRoutes } from './routes/applicant';
import { registerAuthRoutes } from './routes/auth';
import { registerPublicRoutes } from './routes/public';

const router = new Router();
registerPublicRoutes(router);
registerAuthRoutes(router);
registerApplicantRoutes(router);
registerAdminRoutes(router);

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        // Make sure default settings and role mappings exist (INSERT OR IGNORE, safe and cheap).
        await ensureDefaults(env);
      } catch (error) {
        console.error('Could not ensure default settings', error);
        return json({ error: { code: 'database_unavailable', message: 'The database is not ready. Apply the D1 migrations and check the binding.' } }, 503);
      }
      return router.handle(request, env, ctx);
    }
    // Non-API requests are normally served by Workers Static Assets before reaching the Worker.
    const asset = await env.ASSETS.fetch(request);
    return asset;
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const run = async () => {
      try {
        const result = await runScheduled(env, new Date(controller.scheduledTime ?? Date.now()));
        console.log('Scheduled maintenance finished', JSON.stringify(result));
      } catch (error) {
        console.error('Scheduled maintenance failed', error);
        throw error;
      }
    };
    ctx.waitUntil(run());
  },
} satisfies ExportedHandler<Env>;

export default worker;

export type { Ctx };

import { getExpirySettings, getServices, publicService } from '../config';
import { publicContent } from '../content';
import { ApiError, nowIso, rateLimit } from '../http';
import type { Router } from '../router';
import type { DocumentRow } from '../types';

export function registerPublicRoutes(router: Router): void {
  router.get('/api/health', async () => ({ status: 'ok', time: nowIso() }));

  // Public service catalogue for the homepage and the applicant dashboard.
  router.get('/api/public/config', async ({ env }) => {
    const [services, expiry] = await Promise.all([getServices(env), getExpirySettings(env)]);
    return {
      authority: {
        name: 'Immigration and Citizenship Authority',
        kingdom: 'Kingdom of Eelam',
        flag: '/assets/kingdom-of-eelam-flag.png',
      },
      government: {
        name: 'Government of the Kingdom of Eelam',
        kingdom: 'Kingdom of Eelam',
        flag: '/assets/kingdom-of-eelam-flag.png',
      },
      services: services.filter((s) => s.active).map(publicService),
      reminders: { days: expiry.reminder_days, info_request_days: expiry.info_request_days },
      demo_mode: env.DEMO_MODE === 'true',
    };
  });

  // Public information about the Government: departments, news, laws and offices.
  router.get('/api/public/content', async () => publicContent());

  // Public document verification. Reveals only what is printed on the document:
  // document number, type, status, dates and the Minecraft username. No Discord ID,
  // no full name, no application data.
  router.get('/api/verify/:code', async ({ env, params, ip }) => {
    await rateLimit(env, `verify:${ip}`, 120, 60);
    const code = params.code ?? '';
    if (!/^[a-f0-9]{16,64}$/i.test(code)) {
      throw new ApiError(404, 'not_found', 'No document matches this verification code.');
    }
    const doc = await env.DB.prepare(`SELECT * FROM documents WHERE verify_code = ?`).bind(code).first<DocumentRow>();
    if (!doc) {
      throw new ApiError(404, 'not_found', 'No document matches this verification code.');
    }
    let holder = '';
    try {
      holder = (JSON.parse(doc.payload) as { holder_minecraft_username?: string }).holder_minecraft_username ?? '';
    } catch {
      holder = '';
    }
    return {
      valid: doc.status === 'valid',
      status: doc.status,
      document_number: doc.document_number,
      title: doc.title,
      doc_type: doc.doc_type,
      holder_minecraft_username: holder,
      issued_at: doc.issued_at,
      expires_at: doc.expires_at,
      checked_at: nowIso(),
    };
  });
}

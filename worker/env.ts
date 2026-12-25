// Cloudflare bindings and environment variables for the Worker.
// Secrets are set with `wrangler secret put` and are never stored in the repository.
export interface Env {
  DB: D1Database;
  DOCUMENTS: R2Bucket;
  ASSETS: Fetcher;

  // Vars (wrangler.jsonc)
  DISCORD_CLIENT_ID: string;
  DISCORD_GUILD_ID: string;
  ENVIRONMENT?: string;

  // Secrets
  DISCORD_CLIENT_SECRET: string;
  DISCORD_BOT_TOKEN: string;
  SESSION_SECRET: string;
  /** Discord user ID that is automatically promoted to King / Super Administrator (level 4) on first login. */
  KING_DISCORD_ID?: string;

  // Optional overrides (used by tests and self-hosted proxies)
  APP_URL?: string;
  DISCORD_API_BASE?: string;
}

export const SESSION_COOKIE = 'koe_session';
export const OAUTH_STATE_COOKIE = 'koe_oauth_state';
export const OAUTH_VERIFIER_COOKIE = 'koe_oauth_verifier';

export const SESSION_TTL_DAYS = 7;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_UPLOAD_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

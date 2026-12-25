import { applyD1Migrations, env } from 'cloudflare:test';

// Each test file gets an isolated D1/R2 storage; apply the real SQL migrations.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

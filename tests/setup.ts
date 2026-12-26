import { applyD1Migrations, env } from 'cloudflare:test';

// Each test file gets isolated D1 storage; apply the real SQL migrations.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

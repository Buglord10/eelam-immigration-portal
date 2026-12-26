import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// Tests run inside the real workerd runtime with real D1 and R2 bindings (via Miniflare).
// Every test file gets a fresh, isolated storage directory. Migrations are read here
// and applied in tests/setup.ts with applyD1Migrations().
//
// Outbound Discord API calls go to a fake Discord HTTP server started by
// tests/global-setup.ts on http://127.0.0.1:8799 (see DISCORD_API_BASE below).
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Deterministic, non-secret values for the test runtime.
            DISCORD_CLIENT_ID: 'test-client-id',
            DISCORD_CLIENT_SECRET: 'test-client-secret',
            DISCORD_BOT_TOKEN: 'test-bot-token',
            DISCORD_GUILD_ID: '111111111111111111',
            SESSION_SECRET: 'test-session-secret-that-is-long-enough-0123456789',
            KING_DISCORD_ID: '900000000000000001',
            APP_URL: 'https://portal.test',
            DISCORD_API_BASE: 'http://127.0.0.1:8799/api/v10',
            ENVIRONMENT: 'test',
            // Tests must never run in local demo mode (which .dev.vars may enable).
            DEMO_MODE: 'false',
          },
        },
      }),
    ],
    test: {
      globalSetup: ['./tests/global-setup.ts'],
      setupFiles: ['./tests/setup.ts'],
      include: ['tests/**/*.test.ts'],
      fileParallelism: false,
      testTimeout: 30000,
      hookTimeout: 60000,
    },
  };
});

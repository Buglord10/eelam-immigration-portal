import type { Env as WorkerEnv } from '../worker/env';
import type { D1Migration } from 'cloudflare:test';

// `cloudflare:test` exposes `env` typed as `Cloudflare.Env` (declared by
// @cloudflare/workers-types / @cloudflare/vitest-plugin/types). Extend it with
// the Worker bindings and the test-only migrations binding.
declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}

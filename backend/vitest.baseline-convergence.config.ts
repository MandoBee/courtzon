import { defineConfig } from 'vitest/config';

// ============================================================================
// CZ-022 / B36 — Alternative A dedicated isolation config.
//
// Deliberately MINIMAL. It does NOT include:
//   - vitest.integration.global-setup.ts (writes an accounting_periods row to
//     the persistent courtzon_v3 database and leaves it in place);
//   - vitest.integration.setup.ts (forces DB_NAME=courtzon_v3 and calls
//     assertApprovedTestTarget, which rejects temp database names).
//
// Only the single CZ-022 spec is included, so no unrelated integration test can
// run and no shared hook can reach any existing database.
// ============================================================================
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/infrastructure/migrations/__tests__/baseline-convergence.integration.spec.ts',
    ],
    isolate: true,
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 900000,
    hookTimeout: 900000,
  },
});

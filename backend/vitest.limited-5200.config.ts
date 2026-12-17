import { defineConfig } from 'vitest/config';

/**
 * LIMITED-5200 integration profile (P10-F04 owner-approved remediation).
 *
 * Runs ONLY tests whose guarantees are provided by the approved limited
 * bootstrap sequence:
 *   baseline -> seeds 001-003 -> 099 -> 118 -> 212 -> seeds 005-006.
 *
 * Full L4 convergence tests are intentionally excluded and live in
 * vitest.full-l4.config.ts. This profile does NOT claim Full L4 equivalence.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    isolate: true,
    pool: 'forks',
    setupFiles: ['./vitest.integration.setup.ts'],
    globalSetup: ['./vitest.integration.global-setup.ts'],
    include: [
      'src/modules/accounting/__tests__/limited-5200.integration.spec.ts',
      'src/infrastructure/migrations/__tests__/seed-005-parent-validation.integration.spec.ts',
      'src/infrastructure/migrations/__tests__/migration-212-accounting.integration.spec.ts',
      'src/infrastructure/migrations/__tests__/migration-212-post-commit-history.integration.spec.ts',
    ],
    testTimeout: 600000,
    hookTimeout: 600000,
    fileParallelism: false,
    maxWorkers: 1,
  },
});

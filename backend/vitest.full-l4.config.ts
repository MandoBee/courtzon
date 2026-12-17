import { defineConfig } from 'vitest/config';

/**
 * FULL-L4 integration profile (P10-F04 owner-approved remediation).
 *
 * Preserves all existing Full L4 assertions unchanged. The three included
 * specs each explicitly verify the complete Full L4 fixture prerequisites
 * (accounts/mappings from migrations outside the limited-5200 allowlist) and
 * fail with a clear FULL-L4 FIXTURE REQUIRED / BLOCKED-NOT-RUN message when the
 * fixture is incomplete. The limited-5200 fixture is NOT a valid Full L4
 * fixture and must never be used to claim Full L4 equivalence.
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
      'src/modules/accounting/__tests__/coa-catalog.integration.spec.ts',
      'src/modules/financial/__tests__/accounting-source-segregation.integration.spec.ts',
      'src/modules/financial/__tests__/accounting-mapping-integrity.integration.spec.ts',
    ],
    testTimeout: 300000,
    hookTimeout: 300000,
    fileParallelism: false,
    maxWorkers: 1,
  },
});

import { defineConfig } from 'vitest/config';

/**
 * CZ-022 — existing DB-free regression suites only.
 *
 * These specs read source/config files and execute the real shell guard against
 * mocked clients. No setupFiles, no globalSetup, no DB helpers, no Docker.
 * The DB-backed `baseline-convergence.integration.spec.ts` is intentionally
 * EXCLUDED because this task prohibits any database connection or operation.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts',
      'src/infrastructure/migrations/__tests__/migration-guard.spec.ts',
      'src/infrastructure/startup/__tests__/startup-validator.spec.ts',
    ],
    isolate: true,
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
  },
});

import { defineConfig } from 'vitest/config';

/**
 * CZ-022 — focused, isolated diagnostic no-database-mode regression suite.
 *
 * Deliberately self-contained: no setupFiles, no globalSetup, no DB helpers,
 * no Docker. Each spec either inspects source text or mocks the mysql2/Redis
 * boundaries so that no pool, socket, query or worker can be created.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    isolate: true,
    fileParallelism: false,
    maxWorkers: 1,
    include: [
      'src/config/__tests__/no-db-mode.spec.ts',
      'src/database/__tests__/no-db-mode-pool.spec.ts',
      'src/infrastructure/health/__tests__/no-db-mode-health.spec.ts',
      'src/__tests__/no-db-mode-diagnostic-server.spec.ts',
      'src/__tests__/no-db-mode-startup-contract.spec.ts',
    ],
  },
});

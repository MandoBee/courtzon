import { defineConfig } from 'vitest/config';

/**
 * CZ-023D — isolated Fastify HTTP regression tests.
 *
 * Deliberately self-contained: no setupFiles, no globalSetup, no DB helpers.
 * Each spec file registers the REAL production route plugin on a fresh Fastify
 * instance and mocks only the database / service dependency boundaries.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    isolate: true,
    fileParallelism: false,
    maxWorkers: 1,
    include: [
      'src/modules/organisations/__tests__/org-payment-settings.fastify.spec.ts',
      'src/modules/mobile/__tests__/push-tokens.fastify.spec.ts',
      'src/modules/organisations/__tests__/resource-maintenance.fastify.spec.ts',
    ],
  },
});

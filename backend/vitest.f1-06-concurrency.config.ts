import { defineConfig } from 'vitest/config';

/**
 * B38-F1-06 — dedicated, isolated config for the REAL MySQL concurrency probe.
 *
 * Deliberately MINIMAL:
 *   - no `setupFiles` (the shared integration setup forces a DB target and may
 *     assert against a hard-coded database);
 *   - no `globalSetup` (the shared integration global setup INSERTs an
 *     accounting_periods row into a persistent database — forbidden here);
 *   - exactly one test file, so nothing else can connect or write.
 *
 * The spec itself is additionally gated by COURTZON_F106_CONCURRENCY_GATE=1 and
 * validates an explicitly provided loopback test target before opening a
 * connection. Without the gate it is skipped and opens no socket.
 *
 * FUTURE EXECUTION (requires separate explicit owner authorization):
 *   cd backend
 *   $env:COURTZON_F106_CONCURRENCY_GATE = '1'
 *   $env:COURTZON_F106_DB_HOST = '<loopback host>'
 *   $env:COURTZON_F106_DB_PORT = '<port>'
 *   $env:COURTZON_F106_DB_USER = '<user>'
 *   $env:COURTZON_F106_DB_PASSWORD = '<password>'   # never committed
 *   $env:COURTZON_F106_DB_NAME = '<test database>'
 *   $env:COURTZON_F106_DB_CONFIRM = '<same test database>'
 *   $env:COURTZON_F106_RESOURCE_ID = '<existing resource id>'
 *   $env:COURTZON_F106_RESOURCE_ID_2 = '<different existing resource id>'
 *   $env:COURTZON_F106_USER_ID = '<synthetic user id>'
 *   npx vitest run --config vitest.f1-06-concurrency.config.ts
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/modules/booking/__tests__/booking-prepare-concurrency.integration.spec.ts',
    ],
    isolate: true,
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    // Real two-connection InnoDB timing is intentionally generous; there are no
    // arbitrary sleeps, but lock waits and connection setup can be slow.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});

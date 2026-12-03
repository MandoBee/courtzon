import { defineConfig } from 'vitest/config';

/**
 * B38-F1-05 — dedicated, isolated config for the REAL MySQL SERVICE-LEVEL
 * booking-prepare probe.
 *
 * Deliberately MINIMAL:
 *   - no `setupFiles` (the shared integration setup forces a DB target and may
 *     assert against a hard-coded database);
 *   - no `globalSetup` (the shared integration global setup INSERTs an
 *     accounting_periods row into a persistent database — forbidden here);
 *   - exactly one test file, so nothing else can connect or write.
 *
 * The spec itself is additionally gated by COURTZON_F105_SERVICE_GATE=1 and
 * validates an explicitly provided loopback test target before opening a
 * connection. Without the gate it is skipped and opens no socket.
 *
 * FUTURE EXECUTION (requires separate explicit owner authorization):
 *   cd backend
 *   $env:COURTZON_F105_SERVICE_GATE = '1'
 *   $env:COURTZON_F105_DB_HOST = '<loopback host>'
 *   $env:COURTZON_F105_DB_PORT = '<port>'
 *   $env:COURTZON_F105_DB_USER = '<user>'
 *   $env:COURTZON_F105_DB_PASSWORD = '<password>'   # never committed
 *   $env:COURTZON_F105_DB_NAME = '<test database>'
 *   $env:COURTZON_F105_DB_CONFIRM = '<same test database>'
 *   $env:COURTZON_F105_ALLOW_SHARED_DB = '1'        # only for courtzon_v3
 *   $env:COURTZON_F105_RESOURCE_ID = '<existing active resource id>'
 *   $env:COURTZON_F105_USER_ID = '<existing non-deleted user id>'
 *   npx vitest run --config vitest.f1-05-service.config.ts
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/modules/booking/__tests__/booking-prepare-service.integration.spec.ts',
    ],
    isolate: true,
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    // The service path performs several sequential DB round-trips plus a real
    // two-connection observation; no arbitrary sleeps, but generous timeouts.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});

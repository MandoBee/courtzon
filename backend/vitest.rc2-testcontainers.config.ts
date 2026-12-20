import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const ROOT = dirname(fileURLToPath(import.meta.url));

// The RC-2 specs create their own disposable MySQL Testcontainers and must never
// use a host database or host Redis. These deliberately unreachable sentinels
// make any accidental fallback fail closed instead of reaching an existing
// local service. Every spec overrides them in beforeAll after starting its own
// container.
const RC2_SENTINEL_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  DB_TLS_MODE: 'disable',
  DB_HOST: 'rc2-sentinel.invalid',
  DB_PORT: '1',
  DB_USER: 'rc2_no_host_database',
  DB_PASSWORD: 'rc2_no_host_database',
  DB_NAME: 'rc2_no_host_database',
  REDIS_HOST: 'rc2-sentinel.invalid',
  REDIS_PORT: '1',
  REDIS_DB: '0',
  REDIS_PASSWORD: 'rc2_no_host_redis',
  PORT: '3000',
  ENABLE_API_DOCS: 'false',
};

for (const [key, value] of Object.entries(RC2_SENTINEL_ENV)) {
  process.env[key] = value;
}

export default defineConfig({
  root: ROOT,
  // Do not let Vite/Vitest load .env* files that could point tests at existing
  // local services.
  envDir: false,
  test: {
    globals: true,
    environment: 'node',
    isolate: true,
    pool: 'forks',
    env: { ...RC2_SENTINEL_ENV },
    include: [
      'src/modules/booking/infrastructure/repositories/booking.repository.contract.integration.spec.ts',
      'src/modules/booking/commands/cancel-booking.integration.spec.ts',
      'src/modules/booking/commands/confirm-booking.integration.spec.ts',
      'src/modules/booking/commands/expire-booking.integration.spec.ts',
      'src/shared/command/transaction-conn.integration.spec.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 180000,
    hookTimeout: 180000,
    fileParallelism: false,
    maxWorkers: 1,
  },
});

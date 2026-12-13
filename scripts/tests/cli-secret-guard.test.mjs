import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve('.');
const nodeScripts = [
  ['backend/scripts/verify-production.mjs', ['DB_PASSWORD', 'REDIS_PASSWORD']],
  ['backend/scripts/validate-payment-flow.mjs', [
    'DB_PASSWORD', 'PAYMOB_API_KEY', 'PAYMOB_SECRET', 'PAYMOB_HMAC_SECRET',
    'PAYMOB_PUBLIC_KEY', 'PAYMOB_MERCHANT_ID',
  ]],
  ['backend/scripts/backfill-time-columns.mjs', ['DB_PASSWORD']],
  ['backend/scripts/final-simulation.mjs', ['DB_PASSWORD', 'PAYMOB_HMAC_SECRET']],
  ['backend/scripts/backup.js', ['DB_PASSWORD']],
  ['backend/scripts/bootstrap-admin.js', ['DB_PASSWORD', 'SUPER_ADMIN_PASSWORD']],
  ['backend/scripts/migrate.js', ['DB_PASSWORD']],
  ['backend/scripts/seed.js', ['DB_PASSWORD']],
];

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-cli-secret-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeDummyFiles(dir, keys) {
  const env = {};
  for (const key of keys) {
    const file = join(dir, key.toLowerCase());
    writeFileSync(file, `dummy-${key.toLowerCase()}\n`);
    chmodSync(file, 0o400);
    env[`${key}_FILE`] = file;
  }
  return env;
}

function runNode(rel, env) {
  return spawnSync(process.execPath, [join(ROOT, rel), '--check-secrets-only'], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 10000,
  });
}

for (const [rel, keys] of nodeScripts) {
  test(`${rel}: valid file-backed secrets pass before connection`, () => {
    withTempDir((dir) => {
      const env = {
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        PAYMENT_GATEWAY_PROVIDER: 'paymob',
        ...writeDummyFiles(dir, keys),
      };
      const result = runNode(rel, env);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /SECRET_MODE_OK/);
    });
  });

  test(`${rel}: forged marker + direct secret fails`, () => {
    const env = {
      CZ_REQUIRE_FILE_SECRETS: '1',
      DB_PASSWORD: 'dummy-direct',
      DB_PASSWORD_FILE_LOADED: '1',
    };
    const result = runNode(rel, env);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /SECRET_MODE_OK/);
    assert.doesNotMatch(result.stderr, /dummy-direct/);
  });
}

const rejectedScripts = [
  'backend/scripts/seed-academy-g1-ar.js',
  'backend/scripts/seed-academy-g2-ar.js',
  'backend/scripts/seed-academy-g3-ar.js',
  'backend/scripts/seed-academy-g4-ar.js',
  'backend/scripts/seed-academy-g5-ar.js',
  'backend/scripts/seed-academy-g6-ar.js',
  'backend/scripts/seed-academy-g7-ar.js',
  'backend/scripts/seed-academy-g8-ar.js',
  'backend/scripts/seed-match-result-ar.js',
  'backend/scripts/seed-match-result-t1-ar.js',
  'backend/scripts/seed-sport-config-f1-ar.js',
  'backend/scripts/seed-tournament-finances-g11-9-ar.js',
  'backend/scripts/verify-match-migration.js',
  'backend/scripts/migrate-active-matches.js',
  'backend/scripts/e2e-realtime-approval.mjs',
  'backend/scripts/e2e-seller-economics.mjs',
  'backend/scripts/e2e-state-consistency.mjs',
  'backend/scripts/e2e-validation.mjs',
  'backend/scripts/e2e-year-end-sim.mjs',
];

for (const rel of rejectedScripts) {
  test(`${rel}: rejects required-file mode before any database work`, () => {
    const result = spawnSync(process.execPath, [join(ROOT, rel)], {
      cwd: ROOT,
      env: { ...process.env, CZ_REQUIRE_FILE_SECRETS: '1' },
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not permitted when CZ_REQUIRE_FILE_SECRETS=1/);
  });
}

test('verify-production.mjs: required mode without secret root fails before connection', () => {
  withTempDir((dir) => {
    const env = {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: '',
      ...writeDummyFiles(dir, ['DB_PASSWORD', 'REDIS_PASSWORD']),
    };
    const result = runNode('backend/scripts/verify-production.mjs', env);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /SECRET_MODE_OK/);
  });
});

test('scripts/verify-production.sh: valid file-backed secrets pass before connection', { skip: process.platform === 'win32' }, () => {
  withTempDir((dir) => {
    const root = join(dir, 'secrets');
    const backend = join(root, 'backend');
    mkdirSync(backend, { recursive: true });
    writeFileSync(join(backend, 'db_password'), 'dummy-db\n');
    writeFileSync(join(backend, 'redis_password'), 'dummy-redis\n');
    chmodSync(join(backend, 'db_password'), 0o400);
    chmodSync(join(backend, 'redis_password'), 0o400);
    const result = spawnSync('bash', [join(ROOT, 'scripts/verify-production.sh'), '--check-secrets-only'], {
      cwd: ROOT,
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: root,
      },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /SECRET_MODE_OK/);
  });
});

test('scripts/verify-production.sh: required mode without root fails', { skip: process.platform === 'win32' }, () => {
  const result = spawnSync('bash', [join(ROOT, 'scripts/verify-production.sh'), '--check-secrets-only'], {
    cwd: ROOT,
    env: {
      ...process.env,
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: '',
    },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.notEqual(result.status, 0);
});

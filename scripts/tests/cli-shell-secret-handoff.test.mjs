import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F1/F8): exercise the real migrate.js/seed.js -> migrate.sh/seed.sh
// handoff in self-check mode, which resolves the secret and exits before opening
// a database connection.
const ROOT = resolve('.');
const posixOnly =
  process.platform === 'win32'
    ? 'POSIX shell handoff requires a native Linux/macOS bash; Windows WSL is not exercised'
    : false;
const linuxRootOnly =
  process.platform !== 'linux'
    ? 'Linux-only descriptor inheritance'
    : process.getuid?.() === 0
      ? false
      : 'requires root to create a root-owned secret fixture';

function makeRoot(mode) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-cli-handoff-'));
  const root = join(dir, 'secrets');
  const backend = join(root, 'backend');
  mkdirSync(backend, { recursive: true });
  const file = join(backend, 'db_password');
  writeFileSync(file, 'handoff-db-password\n');
  chmodSync(file, 0o400);
  return { dir, root, file, mode };
}

function withSecretRoot(fn) {
  const fixture = makeRoot('path');
  try {
    return fn(fixture);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
}

function run(rel, extraEnv, stdio = 'pipe') {
  return spawnSync(process.execPath, [join(ROOT, rel), '--check-secrets-only'], {
    cwd: ROOT,
    env: {
      ...process.env,
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_PROJECT_ROOT: ROOT,
      ...extraEnv,
    },
    stdio,
    encoding: 'utf8',
    timeout: 20000,
  });
}

for (const rel of ['backend/scripts/migrate.js', 'backend/scripts/seed.js']) {
  test(`${rel}: required-mode self-check reaches the delegated shell engine`, { skip: posixOnly }, () => {
    withSecretRoot(({ root, file }) => {
      const result = run(rel, {
        COURTZON_SECRET_ROOT: root,
        DB_PASSWORD_FILE: file,
        DB_PASSWORD: 'stale-direct-value',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /SECRET_MODE_OK/);
      assert.doesNotMatch(`${result.stdout}${result.stderr}`, /stale-direct-value|handoff-db-password/);
    });
  });
}

test('scripts/migrate.sh still rejects an untrusted direct secret value', { skip: posixOnly }, () => {
  withSecretRoot(({ root, file }) => {
    const result = spawnSync('bash', [join(ROOT, 'scripts', 'migrate.sh'), '--check-secrets-only'], {
      cwd: ROOT,
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: root,
        DB_PASSWORD_FILE: file,
        DB_PASSWORD: 'untrusted-direct-value',
      },
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct DB_PASSWORD is forbidden/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /untrusted-direct-value/);
  });
});

// Explicit descriptor handoff: the parent test opens the file and passes it at
// child fd 3. migrate.js/seed.js validate it, map it to the Bash child fd 3, and
// the Bash loader invokes read-secret-value.js --fd 3.
for (const rel of ['backend/scripts/migrate.js', 'backend/scripts/seed.js']) {
  test(`${rel}: explicit mapped descriptor reaches Bash and the nested reader`, { skip: linuxRootOnly }, () => {
    const fixture = makeRoot('fd');
    const fd = openSync(fixture.file, 'r');
    try {
      const result = run(
        rel,
        {
          CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
          COURTZON_SECRET_ROOT: fixture.root,
          DB_PASSWORD_FILE: fixture.file,
          CZ_SECRET_FD_DB_PASSWORD: '3',
          // Simulate the privileged entrypoint's pre-handoff preparation.
          CZ_SECRET_TRUSTED_READY: '1',
          CZ_SECRET_ENV_BIN: '/usr/bin/env',
          CZ_SECRET_NODE_BIN: process.execPath,
        },
        ['ignore', 'pipe', 'pipe', fd],
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /SECRET_MODE_OK/);
      assert.doesNotMatch(`${result.stdout}${result.stderr}`, /handoff-db-password/);
    } finally {
      closeSync(fd);
      rmSync(fixture.dir, { recursive: true, force: true });
    }
  });
}

test('migrate.js: dedicated migration credential is used without exposing the app password', { skip: posixOnly }, () => {
  const fixture = makeRoot('migration-path');
  const migrationFile = join(fixture.root, 'backend', 'db_migration_password');
  writeFileSync(migrationFile, 'handoff-migration-password\n');
  chmodSync(migrationFile, 0o400);
  try {
    const result = run('backend/scripts/migrate.js', {
      COURTZON_SECRET_ROOT: fixture.root,
      DB_USER: 'courtzon_app',
      DB_PASSWORD_FILE: fixture.file,
      DB_MIGRATION_USER: 'courtzon_migration',
      DB_MIGRATION_PASSWORD_FILE: migrationFile,
      DB_PASSWORD: 'stale-direct-value',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /SECRET_MODE_OK/);
    assert.doesNotMatch(
      `${result.stdout}${result.stderr}`,
      /stale-direct-value|handoff-db-password|handoff-migration-password/,
    );
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('migrate.js: explicit mapped migration descriptor reaches Bash and the nested reader', { skip: linuxRootOnly }, () => {
  const fixture = makeRoot('migration-fd');
  const migrationFile = join(fixture.root, 'backend', 'db_migration_password');
  writeFileSync(migrationFile, 'handoff-migration-password\n');
  chmodSync(migrationFile, 0o400);
  const fd = openSync(migrationFile, 'r');
  try {
    const result = run(
      'backend/scripts/migrate.js',
      {
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        COURTZON_SECRET_ROOT: fixture.root,
        DB_USER: 'courtzon_app',
        DB_PASSWORD_FILE: fixture.file,
        DB_MIGRATION_USER: 'courtzon_migration',
        DB_MIGRATION_PASSWORD_FILE: migrationFile,
        CZ_SECRET_FD_DB_MIGRATION_PASSWORD: '3',
        CZ_SECRET_TRUSTED_READY: '1',
        CZ_SECRET_ENV_BIN: '/usr/bin/env',
        CZ_SECRET_NODE_BIN: process.execPath,
      },
      ['ignore', 'pipe', 'pipe', fd],
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /SECRET_MODE_OK/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /handoff-migration-password|handoff-db-password/);
  } finally {
    closeSync(fd);
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('an invalid supplied descriptor never falls back to pathname reading', { skip: linuxRootOnly }, () => {
  const fixture = makeRoot('invalid-fd');
  try {
    // DB_PASSWORD_FILE is valid, but the supplied descriptor is closed. The
    // reader must fail instead of silently reading the path.
    const result = run('backend/scripts/migrate.js', {
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      COURTZON_SECRET_ROOT: fixture.root,
      DB_PASSWORD_FILE: fixture.file,
      CZ_SECRET_FD_DB_PASSWORD: '4000',
    });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /SECRET_MODE_OK/);
    assert.match(result.stderr, /inherited descriptor/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /handoff-db-password/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

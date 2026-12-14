import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveBootstrapSecrets } from '../../backend/scripts/bootstrap-secret-mode.js';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-bootstrap-secret-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeSecrets(dir) {
  const db = join(dir, 'db_password');
  const admin = join(dir, 'super_admin_password');
  writeFileSync(db, 'dummy-db\n');
  writeFileSync(admin, 'dummy-admin\n');
  chmodSync(db, 0o400);
  chmodSync(admin, 0o400);
  return { db, admin };
}

test('direct bootstrap values are legacy-only outside required mode', () => {
  const legacy = resolveBootstrapSecrets({
    DB_PASSWORD: 'dummy-db',
    SUPER_ADMIN_PASSWORD: 'dummy-admin',
  });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.dbPassword, 'dummy-db');
  assert.equal(legacy.adminPassword, 'dummy-admin');

  const required = resolveBootstrapSecrets({
    DB_PASSWORD: 'dummy-db',
    SUPER_ADMIN_PASSWORD: 'dummy-admin',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-root',
    CZ_REQUIRE_FILE_SECRETS: '1',
  });
  assert.equal(required.ok, false);
});

test('a forged marker cannot replace bootstrap file reads', () => {
  const forged = resolveBootstrapSecrets({
    DB_PASSWORD: 'dummy-db',
    SUPER_ADMIN_PASSWORD: 'dummy-admin',
    DB_PASSWORD_FILE_LOADED: '1',
    SUPER_ADMIN_PASSWORD_FILE_LOADED: '1',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-root',
    CZ_REQUIRE_FILE_SECRETS: '1',
  });
  assert.equal(forged.ok, false);
});

test('valid bootstrap files are read without markers', () => {
  withTempDir((dir) => {
    const { db, admin } = writeSecrets(dir);
    const result = resolveBootstrapSecrets({
      DB_PASSWORD_FILE: db,
      SUPER_ADMIN_PASSWORD_FILE: admin,
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(result.ok, true);
    assert.equal(result.dbPassword, 'dummy-db');
    assert.equal(result.adminPassword, 'dummy-admin');
  });
});

test('missing or empty bootstrap files fail closed', () => {
  withTempDir((dir) => {
    const db = join(dir, 'db_password');
    const emptyAdmin = join(dir, 'empty_admin');
    writeFileSync(db, 'dummy-db\n');
    writeFileSync(emptyAdmin, '');
    chmodSync(db, 0o400);
    chmodSync(emptyAdmin, 0o400);

    const missing = resolveBootstrapSecrets({
      DB_PASSWORD_FILE: db,
      SUPER_ADMIN_PASSWORD_FILE: join(dir, 'missing_admin'),
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(missing.ok, false);

    const empty = resolveBootstrapSecrets({
      DB_PASSWORD_FILE: db,
      SUPER_ADMIN_PASSWORD_FILE: emptyAdmin,
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(empty.ok, false);
    assert.doesNotMatch(empty.error, /dummy/);
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, closeSync, fstatSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planSecretFdHandoff, listInheritedDescriptorKeys } from '../../backend/scripts/secret-fd-handoff.js';

const linuxOnly = {
  skip: process.platform !== 'linux' ? 'Linux-only descriptor identity' : false,
};
const isRoot = () => process.getuid?.() === 0;
const rootFixtureOnly = {
  skip:
    process.platform !== 'linux'
      ? 'Linux-only descriptor identity'
      : isRoot()
        ? false
        : 'requires root to create a root-owned secret fixture',
};

function makeRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'cz-fd-handoff-'));
  const root = join(dir, 'root');
  mkdirSync(root);
  return { dir, root };
}

function writeSecret(file, value = 'dummy\n') {
  writeFileSync(file, value);
  chmodSync(file, 0o400);
}

test('local mode keeps inherited stdio and does not rewrite the environment', () => {
  const plan = planSecretFdHandoff({
    CZ_REQUIRE_FILE_SECRETS: '0',
    CZ_SECRET_FD_DB_PASSWORD: '9',
  });
  assert.equal(plan.stdio, 'inherit');
  assert.equal(plan.explicit, false);
  assert.deepEqual(plan.mapped, []);
  assert.equal(plan.env.CZ_SECRET_FD_DB_PASSWORD, '9');
});

test('required mode without descriptors keeps inherited stdio', () => {
  const plan = planSecretFdHandoff({
    CZ_REQUIRE_FILE_SECRETS: '1',
    COURTZON_SECRET_ROOT: '/run/secrets',
    CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
  });
  assert.equal(plan.stdio, 'inherit');
  assert.equal(plan.explicit, false);
});

test('unknown descriptor variables are listed as known-only but rejected by the planner', () => {
  assert.deepEqual(
    listInheritedDescriptorKeys({
      CZ_SECRET_FD_DB_PASSWORD: '10',
      CZ_SECRET_FD_NOT_A_SECRET: '11',
    }),
    ['DB_PASSWORD'],
  );
  assert.throws(
    () =>
      planSecretFdHandoff({
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: '/run/secrets',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_NOT_A_SECRET: '11',
      }),
    /Unknown inherited secret descriptor variable/,
  );
});

test('a supplied non-integer descriptor fails closed', () => {
  assert.throws(
    () =>
      planSecretFdHandoff({
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: '/run/secrets',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_DB_PASSWORD: 'not-a-number',
      }),
    /inherited descriptor/,
  );
});

test('a supplied closed descriptor fails closed', linuxOnly, () => {
  assert.throws(
    () =>
      planSecretFdHandoff({
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: '/run/secrets',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_DB_PASSWORD: '4000',
      }),
    /inherited descriptor is not open/,
  );
});

test('a descriptor is rejected when root-owner policy is disabled', linuxOnly, () => {
  assert.throws(
    () =>
      planSecretFdHandoff({
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: '/run/secrets',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '0',
        CZ_SECRET_FD_DB_PASSWORD: '3',
      }),
    /requires CZ_SECRET_ENFORCE_ROOT_OWNER=1/,
  );
});

test('declared descriptors map deterministically to child fd 3..N', rootFixtureOnly, () => {
  const { dir, root } = makeRoot();
  const db = join(root, 'db_password');
  const redis = join(root, 'redis_password');
  writeSecret(db);
  writeSecret(redis);
  const dbFd = openSync(db, 'r');
  const redisFd = openSync(redis, 'r');
  try {
    const plan = planSecretFdHandoff({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      CZ_SECRET_FD_DB_PASSWORD: String(dbFd),
      CZ_SECRET_FD_REDIS_PASSWORD: String(redisFd),
    });
    assert.equal(plan.explicit, true);
    assert.deepEqual(plan.stdio, ['inherit', 'inherit', 'inherit', dbFd, redisFd]);
    assert.equal(plan.env.CZ_SECRET_FD_DB_PASSWORD, '3');
    assert.equal(plan.env.CZ_SECRET_FD_REDIS_PASSWORD, '4');
    assert.deepEqual(
      plan.mapped.map(({ key, parentFd, childFd }) => ({ key, parentFd, childFd })),
      [
        { key: 'DB_PASSWORD', parentFd: dbFd, childFd: 3 },
        { key: 'REDIS_PASSWORD', parentFd: redisFd, childFd: 4 },
      ],
    );
  } finally {
    closeSync(dbFd);
    closeSync(redisFd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('descriptors that are not declared are not added to stdio', rootFixtureOnly, () => {
  const { dir, root } = makeRoot();
  const db = join(root, 'db_password');
  const extra = join(root, 'session_secret');
  writeSecret(db);
  writeSecret(extra);
  const dbFd = openSync(db, 'r');
  const extraFd = openSync(extra, 'r');
  try {
    const plan = planSecretFdHandoff({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      CZ_SECRET_FD_DB_PASSWORD: String(dbFd),
    });
    assert.equal(plan.stdio.length, 4);
    assert.equal(plan.stdio.includes(extraFd), false);
  } finally {
    closeSync(dbFd);
    try { closeSync(extraFd); } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('required mode strips managed secret values even without buildCliChildEnv', () => {
  const plan = planSecretFdHandoff({
    CZ_REQUIRE_FILE_SECRETS: '1',
    COURTZON_SECRET_ROOT: '/run/secrets',
    SESSION_SECRET: 'dummy-session',
    DB_PASSWORD: 'dummy-db',
    MYSQL_PWD: 'dummy-pwd',
    PAYMOB_SECRET: 'dummy-paymob',
    KEEP_ME: 'not-a-secret',
  });
  assert.equal(plan.env.SESSION_SECRET, undefined);
  assert.equal(plan.env.DB_PASSWORD, undefined);
  assert.equal(plan.env.MYSQL_PWD, undefined);
  assert.equal(plan.env.PAYMOB_SECRET, undefined);
  assert.equal(plan.env.KEEP_ME, 'not-a-secret');
});

test('an explicit key allowlist closes unrelated inherited descriptors', rootFixtureOnly, () => {
  const { dir, root } = makeRoot();
  const db = join(root, 'db_password');
  const extra = join(root, 'session_secret');
  writeSecret(db);
  writeSecret(extra);
  const dbFd = openSync(db, 'r');
  const extraFd = openSync(extra, 'r');
  try {
    const plan = planSecretFdHandoff(
      {
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: root,
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_DB_PASSWORD: String(dbFd),
        CZ_SECRET_FD_SESSION_SECRET: String(extraFd),
      },
      { keys: ['DB_PASSWORD'] },
    );

    assert.deepEqual(plan.mapped.map((entry) => entry.key), ['DB_PASSWORD']);
    assert.equal(plan.env.CZ_SECRET_FD_SESSION_SECRET, undefined);
    assert.equal(plan.env.CZ_SECRET_FD_DB_PASSWORD, '3');
    assert.equal(plan.closed.some((entry) => entry.key === 'SESSION_SECRET'), true);
    assert.throws(() => fstatSync(extraFd), /EBADF/);
  } finally {
    closeSync(dbFd);
    try { closeSync(extraFd); } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

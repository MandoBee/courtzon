import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { resolveSecret } from '../../backend/scripts/secret-file.js';

// These tests exercise the Linux descriptor traversal (readPinned) and the
// inherited-descriptor handoff: symlink semantics, /proc/self/fd identity, root
// ownership binding, positional reads, and concurrent replacement. They are
// meaningless on Windows, where the documented path-based fallback runs.
const linuxOnly = {
  skip: process.platform !== 'linux' ? 'Linux-only descriptor and symlink semantics' : false,
};
const isRoot = () => process.getuid?.() === 0;
const rootFixtureOnly = {
  skip:
    process.platform !== 'linux'
      ? 'Linux-only descriptor and symlink semantics'
      : isRoot()
        ? false
        : 'requires root to create a root-owned secret fixture',
};

function makeRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'cz-secret-linux-'));
  const root = join(dir, 'root');
  mkdirSync(root);
  return { dir, root };
}

function writeSecret(file, value = 'dummy-value\n') {
  writeFileSync(file, value);
  chmodSync(file, 0o400);
}

function resolve(root, file, extra = {}) {
  return resolveSecret(
    {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: file,
      ...extra,
    },
    'DB_PASSWORD',
    { required: true },
  );
}

// Set an environment variable for the duration of `fn`, restoring the previous
// value even when `readFdValue()` throws. readFdValue reads process.env, not the
// env object passed to resolveSecret.
function withEnv(key, value, fn) {
  const previous = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
}

test('Linux: a valid regular file inside the root is accepted', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file);
    assert.equal(resolve(root, file), 'dummy-value');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a final-component symlink is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const outside = join(dir, 'outside');
    mkdirSync(outside);
    const target = join(outside, 'db_password');
    writeSecret(target, 'outside-value\n');

    const link = join(root, 'db_password');
    symlinkSync(target, link);
    assert.throws(() => resolve(root, link), /not readable|must not be a symlink/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a parent-directory symlink is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const outside = join(dir, 'outside');
    mkdirSync(outside);
    writeSecret(join(outside, 'db_password'), 'outside-value\n');

    const parentLink = join(root, 'linked');
    symlinkSync(outside, parentLink);
    assert.throws(() => resolve(root, join(parentLink, 'db_password')), /not accessible|not a directory/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: path traversal is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const outside = join(dir, 'db_password');
    writeSecret(outside);
    assert.throws(() => resolve(root, join(root, '..', 'db_password')), /must not contain|inside COURTZON_SECRET_ROOT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a wrong basename is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const wrong = join(root, 'not_db_password');
    writeSecret(wrong);
    assert.throws(() => resolve(root, wrong), /must be named db_password/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a file outside the configured root is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const outside = join(dir, 'db_password');
    writeSecret(outside);
    assert.throws(() => resolve(root, outside), /inside COURTZON_SECRET_ROOT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a non-regular file (directory type substitution) is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const replaced = join(root, 'db_password');
    mkdirSync(replaced);
    assert.throws(() => resolve(root, replaced), /not a regular file|not readable|not accessible/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: group/world-readable permissions are rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeFileSync(file, 'dummy-value\n');
    chmodSync(file, 0o644);
    assert.throws(() => resolve(root, file), /group\/world permissions/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: root ownership is enforced only when the policy is enabled', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file);

    // Documented non-enforcing policy: mode 0400 is enough.
    assert.equal(
      withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', undefined, () => resolve(root, file)),
      'dummy-value',
    );

    if (isRoot()) {
      // Running as root, the fixture is root-owned, so the enforcing policy is
      // satisfied: acceptance (not rejection) is the correct assertion.
      assert.equal(
        withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () => resolve(root, file)),
        'dummy-value',
      );
      return;
    }

    // Non-root: the file is not root-owned, so the enforcing policy must reject.
    assert.throws(
      () => withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () => resolve(root, file)),
      /is not owned by root/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: an inherited descriptor is rejected when the policy flag is off', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file, 'inherited-value\n');
    const fd = openSync(file, 'r');
    try {
      assert.throws(
        () =>
          withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', undefined, () =>
            resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
          ),
        /requires CZ_SECRET_ENFORCE_ROOT_OWNER=1/,
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: a non-root-owned inherited descriptor is rejected', { skip: process.platform !== 'linux' ? 'Linux-only' : isRoot() ? 'root fixture is root-owned' : false }, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file, 'inherited-value\n');
    const fd = openSync(file, 'r');
    try {
      assert.throws(
        () =>
          withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
            resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
          ),
        /is not owned by root/,
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: an inherited descriptor for a non-regular file is rejected', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const fd = openSync('/dev/null', 'r');
    try {
      assert.throws(
        () =>
          withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
            resolve(root, join(root, 'db_password'), { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
          ),
        /not a regular file/,
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: an invalid or closed inherited descriptor fails closed', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file);
    assert.throws(
      () =>
        withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
          resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: 'not-a-number' }),
        ),
      /inherited descriptor is invalid/,
    );
    assert.throws(
      () =>
        withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
          resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: '4000' }),
        ),
      /inherited descriptor is not open/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: an inherited descriptor outside the root is rejected', rootFixtureOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const outside = join(dir, 'db_password');
    writeSecret(outside, 'outside-value\n');
    const fd = openSync(outside, 'r');
    try {
      assert.throws(
        () =>
          withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
            resolve(root, join(root, 'db_password'), { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
          ),
        /outside COURTZON_SECRET_ROOT/,
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: an inherited descriptor is repeatable and does not consume the offset', rootFixtureOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file, 'inherited-value\n');
    const fd = openSync(file, 'r');
    try {
      const first = withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
        resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
      );
      const second = withEnv('CZ_SECRET_ENFORCE_ROOT_OWNER', '1', () =>
        resolve(root, file, { CZ_SECRET_FD_DB_PASSWORD: String(fd) }),
      );
      assert.equal(first, 'inherited-value');
      assert.equal(second, 'inherited-value');

      // A sequential read from the shared descriptor must still start at 0.
      const probe = Buffer.alloc(5);
      const bytes = readSync(fd, probe, 0, probe.length, null);
      assert.equal(probe.subarray(0, bytes).toString('utf8'), 'inher');

      // A forked/exec'd child inherits the same descriptor and must read it.
      const moduleUrl = pathToFileURL(join(process.cwd(), 'backend', 'scripts', 'secret-file.js')).href;
      const script =
        `import { readInheritedFd } from '${moduleUrl}';\n` +
        "process.stdout.write(readInheritedFd('3', process.env.COURTZON_SECRET_ROOT, 'DB_PASSWORD'));\n";
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, CZ_SECRET_ENFORCE_ROOT_OWNER: '1', COURTZON_SECRET_ROOT: root },
        stdio: ['ignore', 'pipe', 'pipe', fd],
        encoding: 'utf8',
      });
      assert.equal(child.status, 0, child.stderr);
      assert.equal(child.stdout, 'inherited-value');
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const RACE_WORKER = `
const { workerData } = require('node:worker_threads');
const fs = require('node:fs');
const { mode, target, outside, ready, start, stop, counter, iterations } = workerData;
const readyArr = new Int32Array(ready);
const startArr = new Int32Array(start);
const stopArr = new Int32Array(stop);
const counterArr = new Int32Array(counter);
Atomics.store(readyArr, 0, 1);
Atomics.notify(readyArr, 0);
Atomics.wait(startArr, 0, 0);
for (let i = 0; i < iterations && Atomics.load(stopArr, 0) === 0; i += 1) {
  try {
    fs.rmSync(target, { recursive: true, force: true });
    fs.symlinkSync(outside, target);
    Atomics.add(counterArr, 0, 1);
  } catch {}
  try {
    fs.rmSync(target, { force: true });
  } catch {}
  try {
    if (mode === 'parent') {
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(target + '/db_password', 'good-value\\n');
      fs.chmodSync(target + '/db_password', 0o400);
    } else {
      fs.writeFileSync(target, 'good-value\\n');
      fs.chmodSync(target, 0o400);
    }
  } catch {}
}
`;

async function runConcurrentReplacement({ mode, target, outside, root, filePath, repair }) {
  const readyBuf = new SharedArrayBuffer(4);
  const startBuf = new SharedArrayBuffer(4);
  const stopBuf = new SharedArrayBuffer(4);
  const counterBuf = new SharedArrayBuffer(4);
  const readyArr = new Int32Array(readyBuf);
  const startArr = new Int32Array(startBuf);
  const stopArr = new Int32Array(stopBuf);
  const counterArr = new Int32Array(counterBuf);

  const worker = new Worker(RACE_WORKER, {
    eval: true,
    workerData: { mode, target, outside, ready: readyBuf, start: startBuf, stop: stopBuf, counter: counterBuf, iterations: 5000 },
  });

  try {
    // Deterministic barrier: block until the worker has started and is parked on
    // the start gate. A worker that never started fails the test.
    const readyStatus = Atomics.wait(readyArr, 0, 0, 5000);
    assert.notEqual(readyStatus, 'timed-out', 'worker did not start');
    assert.equal(Atomics.load(readyArr, 0), 1, 'worker did not reach the barrier');
    Atomics.store(startArr, 0, 1);
    Atomics.notify(startArr, 0);

    // Prove the replacement loop is actually running before reading.
    const deadline = Date.now() + 5000;
    while (Atomics.load(counterArr, 0) < 1 && Date.now() < deadline) {
      Atomics.wait(counterArr, 0, Atomics.load(counterArr, 0), 5);
    }
    assert.ok(Atomics.load(counterArr, 0) >= 1, 'worker did not perform a replacement');

    const observed = new Set();
    for (let i = 0; i < 2000; i += 1) {
      try {
        observed.add(resolve(root, filePath));
      } catch {
        observed.add('rejected');
      }
    }

    Atomics.store(stopArr, 0, 1);
    Atomics.notify(stopArr, 0);
    await worker.terminate();

    const replacements = Atomics.load(counterArr, 0);
    assert.ok(replacements >= 5, `expected concurrent replacements, observed ${replacements}`);
    assert.equal(observed.has('evil-value'), false, 'reader returned a value from outside the root');

    // After the race, a repaired legitimate file must still be readable.
    repair();
    assert.equal(resolve(root, filePath), 'good-value');
  } finally {
    Atomics.store(stopArr, 0, 1);
    await worker.terminate();
  }
}

test('Linux: parent-directory replacement cannot redirect the read outside the root', linuxOnly, async () => {
  const { dir, root } = makeRoot();
  const sub = join(root, 'sub');
  const outside = join(dir, 'outside');
  mkdirSync(sub);
  mkdirSync(outside);
  writeSecret(join(outside, 'db_password'), 'evil-value\n');
  writeSecret(join(sub, 'db_password'), 'good-value\n');
  try {
    await runConcurrentReplacement({
      mode: 'parent',
      target: sub,
      outside,
      root,
      filePath: join(sub, 'db_password'),
      repair: () => {
        rmSync(sub, { recursive: true, force: true });
        mkdirSync(sub, { recursive: true });
        writeSecret(join(sub, 'db_password'), 'good-value\n');
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: file replacement with an outside symlink cannot leak another file', linuxOnly, async () => {
  const { dir, root } = makeRoot();
  const file = join(root, 'db_password');
  const outside = join(dir, 'outside');
  mkdirSync(outside);
  writeSecret(join(outside, 'db_password'), 'evil-value\n');
  writeSecret(file, 'good-value\n');
  try {
    await runConcurrentReplacement({
      mode: 'file',
      target: file,
      outside: join(outside, 'db_password'),
      root,
      filePath: file,
      repair: () => {
        rmSync(file, { force: true });
        writeSecret(file, 'good-value\n');
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Linux: descriptors are released after successful and failing reads', linuxOnly, () => {
  const { dir, root } = makeRoot();
  try {
    const good = join(root, 'db_password');
    writeSecret(good);
    const wrong = join(root, 'not_db_password');
    writeSecret(wrong);

    const count = () => readdirSync('/proc/self/fd').length;
    resolve(root, good);
    const before = count();
    for (let i = 0; i < 50; i += 1) resolve(root, good);
    for (let i = 0; i < 50; i += 1) {
      try {
        resolve(root, wrong);
      } catch {
        /* expected */
      }
    }
    const after = count();
    assert.ok(after <= before + 1, `descriptor leak: ${before} -> ${after}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

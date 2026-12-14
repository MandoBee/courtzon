import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { PRODUCTION_SECRET_ROOT, loadCompose, secretMountsOf } from './helpers/compose-model.mjs';

// Static-only deployment contract checks: no Docker, DB, network or writes.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('backend Docker HEALTHCHECK uses the liveness endpoint per ADR 005', () => {
  const dockerfile = read('backend/Dockerfile');
  const healthcheck = dockerfile.match(/HEALTHCHECK[\s\S]*?\r?\n\s*CMD[^\r\n]*/)?.[0] ?? '';
  assert.match(healthcheck, /\/health\/live/, 'HEALTHCHECK must use /health/live');
  assert.doesNotMatch(healthcheck, /\/health\/ready/, 'readiness must not gate container liveness');
  assert.match(read('docs/adr/005-health-endpoint-strategy.md'), /GET \/health\/live/);
});

test('frontend Dockerfile exposes VITE_API_URL as an optional build arg', () => {
  const dockerfile = read('frontend/Dockerfile');
  assert.match(dockerfile, /^ARG VITE_API_URL$/m);
  assert.match(dockerfile, /^ENV VITE_API_URL=\$VITE_API_URL$/m);
  assert.match(read('frontend/src/services/api.ts'), /import\.meta\.env\.VITE_API_URL/);
});

test('docker-compose forwards VITE_API_URL to the frontend build', () => {
  const compose = read('docker-compose.yml');
  const frontend = compose.slice(compose.indexOf('  frontend:'));
  assert.match(frontend, /VITE_API_URL:\s*\$\{VITE_API_URL:-\}/);
});

test('migration validation triggers on migration and baseline changes', () => {
  const workflow = read('.github/workflows/migration-validation.yml');
  assert.match(workflow, /database\/migrations\/\*\*/);
  assert.match(workflow, /database\/baseline\/\*\*/);
  assert.match(workflow, /database\/seeds\/\*\*/);
});

test('migration workflows do not use the unsupported migrate --seed flag', () => {
  for (const file of [
    '.github/workflows/migration-validation.yml',
    '.github/workflows/restore-validation.yml',
  ]) {
    const workflow = read(file);
    assert.doesNotMatch(workflow, /migrate\.js --fresh --seed/);
    assert.match(workflow, /migrate\.js --fresh --confirm-destructive-fresh/);
    assert.match(workflow, /scripts\/seed\.js/);
  }
});

test('secrets scan fails the pipeline', () => {
  const workflow = read('.github/workflows/security-scan.yml');
  // The workflow job is named "Secrets Detection"; the actual scan step is
  // "TruffleHog". Keep this anchor aligned with the workflow, not a historical
  // label, while still proving the scan is not softened with `|| true`.
  const step = workflow.slice(workflow.indexOf('name: Secrets Detection'));
  assert.match(step, /trufflehog/);
  assert.doesNotMatch(step, /\|\|\s*true/);
});

test('CI Docker build stamps SOURCE_COMMIT', () => {
  const workflow = read('.github/workflows/build.yml');
  assert.match(workflow, /--build-arg SOURCE_COMMIT=\$\{\{ github\.sha \}\}/);
});

test('Redis uses a file-based password and a hashed ACL file', () => {
  const compose = read('docker-compose.yml');
  const redis = compose.slice(compose.indexOf('  redis:'), compose.indexOf('\n  backend:'));

  // File-first: production provides REDIS_PASSWORD_FILE; the local fallback
  // is optional and defaults to empty. Never require a plaintext env value.
  assert.match(redis, /REDIS_PASSWORD_FILE:\s*\/run\/secrets\/redis_password/);
  assert.doesNotMatch(redis, /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?/);

  // Structural contract: the Redis secret mount is a literal absolute bind.
  // Parsing the YAML proves the security fields belong to the same mount; the
  // old regex assertions could be satisfied by unrelated text in the block.
  const redisMounts = secretMountsOf(loadCompose(), 'redis');
  assert.equal(redisMounts.length, 1, 'redis must declare exactly one long-syntax /run/secrets mount');
  const [redisMount] = redisMounts;
  assert.equal(redisMount.type, 'bind', 'redis secret mount must be a bind mount');
  assert.equal(
    redisMount.source,
    `${PRODUCTION_SECRET_ROOT}/redis`,
    `redis secret mount source must be the literal path ${PRODUCTION_SECRET_ROOT}/redis`,
  );
  assert.equal(redisMount.target, '/run/secrets', 'redis secret mount target must be /run/secrets');
  assert.equal(redisMount.read_only, true, 'redis secret mount must be read-only');
  assert.equal(
    redisMount.bind?.create_host_path,
    false,
    'redis bind.create_host_path must be false',
  );

  // Runtime SHA-256 hash over the exact password bytes.
  assert.match(redis, /command:\s*\n\s*-\s*sh\s*\n\s*-\s*-c/);
  assert.match(redis, /sha256sum/);
  assert.match(redis, /printf\s+"%s"\s+"\$\$REDIS_PASSWORD"/);
  assert.match(redis, /user default on #%s ~\* &\* \+@all\\n/);
  assert.match(redis, /case "?\$\$hash"? in/);
  assert.match(redis, /-eq 64/);

  // ACL file lives on a dedicated tmpfs with restrictive permissions.
  assert.match(redis, /tmpfs:\s*\n\s*-\s*\/run\/courtzon-redis:mode=0700/);
  assert.match(redis, /chown redis:redis \/run\/courtzon-redis(?:;|\\n)/);
  assert.match(redis, /chmod 700 \/run\/courtzon-redis/);
  assert.match(redis, /chown redis:redis \/run\/courtzon-redis\/users\.acl(?:;|\\n)/);
  assert.match(redis, /chmod 600 \/run\/courtzon-redis\/users\.acl/);

  // The official image entrypoint must receive redis-server as $1 so its
  // privilege-drop path runs (initialization shell stays root only to prepare
  // the ACL; Redis itself must not run as root).
  assert.match(redis, /exec \/usr\/local\/bin\/docker-entrypoint\.sh redis-server /);
  assert.match(redis, /unset REDIS_PASSWORD;\s*exec \/usr\/local\/bin\/docker-entrypoint\.sh redis-server/);

  // Ownership must be handed to redis before the privilege drop.
  const chownAcl = redis.indexOf('chown redis:redis /run/courtzon-redis/users.acl');
  const execEntrypoint = redis.indexOf('exec /usr/local/bin/docker-entrypoint.sh redis-server');
  assert.ok(chownAcl > -1, 'ACL file must be chowned to redis');
  assert.ok(execEntrypoint > chownAcl, 'ACL handover must happen before the entrypoint exec');
  assert.ok(redis.indexOf('chown redis:redis /run/courtzon-redis;') < chownAcl,
    'ACL directory must be chowned before the ACL file is written');

  // Redis argv only receives the ACL path, never the password or its hash.
  assert.match(redis, /--aclfile \/run\/courtzon-redis\/users\.acl/);
  assert.doesNotMatch(redis, /--requirepass/);
  assert.doesNotMatch(redis, /--aclfile\s+"?\$\{REDIS_PASSWORD/);
  assert.doesNotMatch(redis, /user default on >/);

  // The healthcheck authenticates from the file, not argv.
  assert.match(redis, /REDISCLI_AUTH=/);
  assert.match(redis, /\/run\/secrets\/redis_password/);
  assert.doesNotMatch(redis, /redis-cli\s+-a\s/);

  // Regression guard for the unsafe conditional interpolation.
  assert.doesNotMatch(redis, /\$\{REDIS_PASSWORD:\+/);

  const backend = compose.slice(compose.indexOf('\n  backend:'));
  assert.match(backend, /REDIS_PASSWORD_FILE:\s*\/run\/secrets\/redis_password/);
  assert.doesNotMatch(backend, /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?/);
});

test('production Redis clients are centralised in redis.client.ts', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'tests' || entry.name === 'node_modules' || entry.name === 'dist') continue;
        walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.ts') || entry.name.endsWith('.spec.ts')) continue;
      if (/new\s+\(?\s*Redis\b/.test(readFileSync(full, 'utf8'))) {
        offenders.push(full.slice(ROOT.length + 1).replace(/\\/g, '/'));
      }
    }
  };
  walk(join(ROOT, 'backend', 'src'));
  assert.deepEqual(offenders, ['backend/src/infrastructure/redis/redis.client.ts']);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  PRODUCTION_SECRET_ROOT,
  ROOT,
  SECRET_TARGET,
  environmentOf,
  loadCompose,
  readYaml,
  secretMountsOf,
  serviceNames,
  volumesOf,
} from './helpers/compose-model.mjs';

const CI_COMPOSE = 'docker-compose.ci.yml';
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('CI Compose is isolated, synthetic-only, and never a production override', () => {
  const compose = readYaml(CI_COMPOSE);
  assert.equal(compose.name, 'courtzon-ci');
  assert.deepEqual(serviceNames(compose).sort(), [
    'ci-backend',
    'ci-frontend',
    'ci-mysql',
    'ci-redis',
  ]);

  const text = read(CI_COMPOSE);
  const activeText = text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(text, /\/etc\/courtzon\/secrets/);
  assert.doesNotMatch(text, /create_host_path/);
  assert.doesNotMatch(text, /\benv_file\s*:/);
  assert.doesNotMatch(activeText, /(^|[\s'"])\.env($|[\s'"])/m);
  assert.doesNotMatch(text, /^\s*secrets\s*:/m);
  assert.doesNotMatch(text, /external:\s*true/);
  assert.doesNotMatch(text, /docker\.sock/);
  assert.doesNotMatch(activeText, /\b(?:extends|include)\s*:/);
  assert.doesNotMatch(activeText, /\bnetwork_mode\s*:\s*["']?host\b/);
  assert.doesNotMatch(activeText, /\bprivileged\s*:\s*true\b/);

  const networks = compose.networks ?? {};
  assert.deepEqual(Object.keys(networks).sort(), ['ci-internal']);
  assert.equal(networks['ci-internal']?.internal, true, 'CI network must be internal');
  assert.equal(networks['ci-internal']?.external, undefined, 'CI network must not be external');

  for (const service of serviceNames(compose)) {
    const definition = compose.services[service];
    assert.deepEqual(
      volumesOf(compose, service),
      [],
      `${service} must not mount host/production volumes`,
    );
    assert.equal(
      definition.ports,
      undefined,
      `${service} must not publish host ports (including production ports)`,
    );
    assert.equal(
      definition.network_mode,
      undefined,
      `${service} must not override the isolated CI network mode`,
    );
    assert.ok(!definition.privileged, `${service} must not be privileged`);
    const networkNames = Array.isArray(definition.networks)
      ? definition.networks
      : Object.keys(definition.networks ?? {});
    assert.deepEqual(
      networkNames,
      ['ci-internal'],
      `${service} must attach only to the internal CI network`,
    );
  }
  assert.deepEqual(
    compose.services['ci-backend'].networks?.['ci-internal']?.aliases,
    ['backend'],
    'frontend nginx upstream hostname backend must resolve to ci-backend',
  );
  assert.match(read('frontend/nginx.conf'), /proxy_pass http:\/\/backend:3000/);

  const backend = environmentOf(compose, 'ci-backend');
  assert.equal(backend.NODE_ENV, 'test');
  assert.equal(backend.PAYMENT_GATEWAY_PROVIDER, 'mock');
  assert.equal(backend.CZ_REQUIRE_FILE_SECRETS, '0');
  assert.equal(backend.COURTZON_SKIP_STARTUP_DB_SYNC, '1');
  assert.equal(backend.CZ_SECRET_ENFORCE_ROOT_OWNER, '0');
  assert.equal(backend.CZ_SECRET_BACKUP_ENABLED, '0');
  assert.equal(backend.DB_HOST, 'ci-mysql');
  assert.equal(backend.REDIS_HOST, 'ci-redis');
  assert.equal(backend.DB_TLS_MODE, 'disable');
  assert.equal(backend.APP_URL, 'http://localhost');
  assert.equal(backend.CORS_ORIGINS, 'http://localhost');
  assert.match(String(backend.DB_PASSWORD), /^ci-synthetic-/);
  assert.match(String(backend.REDIS_PASSWORD), /^ci-synthetic-/);
  assert.match(String(backend.SESSION_SECRET), /^ci-synthetic-/);
  assert.match(String(backend.METRICS_TOKEN), /^ci-synthetic-/);
  assert.ok(!Object.keys(backend).some((key) => key.endsWith('_FILE')));
  assert.ok(!Object.keys(backend).some((key) => key.startsWith('PAYMOB_')));

  const mysql = environmentOf(compose, 'ci-mysql');
  assert.equal(mysql.CZ_REQUIRE_FILE_SECRETS, '0');
  assert.equal(mysql.MYSQL_ROOT_PASSWORD_FILE, undefined);
  assert.equal(mysql.MYSQL_DATABASE, 'courtzon_ci');
  assert.match(String(mysql.MYSQL_ROOT_PASSWORD), /^ci-synthetic-/);
  assert.match(String(mysql.MYSQL_PASSWORD), /^ci-synthetic-/);
  assert.deepEqual(
    compose.services['ci-mysql'].command,
    ['mysqld'],
    'ci-mysql must explicitly start mysqld so the wrapper does not exit without starting MySQL',
  );

  const backendHealth = compose.services['ci-backend'].healthcheck;
  assert.ok(backendHealth, 'CI backend must define an explicit healthcheck');
  const healthTest = (backendHealth.test ?? []).join(' ');
  assert.match(healthTest, /\/health\/ready/, 'backend healthcheck must use /health/ready');
  assert.match(healthTest, /statusCode===200/, 'backend healthcheck must require HTTP 200');
  assert.match(healthTest, /j\.status==='ok'/, 'backend healthcheck must require status ok');
  assert.ok(backendHealth.interval && backendHealth.timeout && backendHealth.retries && backendHealth.start_period);

  const frontendDepends = compose.services['ci-frontend'].depends_on ?? {};
  assert.equal(
    frontendDepends['ci-backend']?.condition,
    'service_healthy',
    'frontend must wait for healthy backend',
  );
});

test('CI workflow explicitly uses the CI-only Compose file and isolates cleanup', () => {
  const workflow = read('.github/workflows/ci.yml');
  const workflowLines = workflow.split(/\r?\n/).map((line) => line.trim());
  const composeLines = workflowLines.filter((line) => line.includes('docker compose'));
  assert.ok(composeLines.length >= 5, 'expected explicit Compose validation/build/up/down commands');
  for (const line of composeLines) {
    assert.match(
      line,
      /docker compose -f docker-compose\.ci\.yml /,
      `every CI Compose command must explicitly select docker-compose.ci.yml: ${line}`,
    );
  }

  const commandLine = (pattern) =>
    workflowLines.findIndex((line) => pattern.test(line.replace(/^(?:-\s+)?run:\s*/, '')));
  const validationIndex = commandLine(/^docker compose -f docker-compose\.ci\.yml config --quiet$/);
  const buildIndex = commandLine(/^docker compose -f docker-compose\.ci\.yml build /);
  const upIndex = commandLine(/^docker compose -f docker-compose\.ci\.yml up -d$/);
  assert.ok(validationIndex >= 0, 'workflow must validate the CI Compose config fail-closed');
  assert.ok(buildIndex > validationIndex, 'CI Compose config validation must run before build');
  assert.ok(upIndex > buildIndex, 'CI Compose config validation/build must run before startup');

  assert.match(workflow, /docker compose -f docker-compose\.ci\.yml exec -T ci-backend /);
  assert.match(workflow, /docker compose -f docker-compose\.ci\.yml exec -T ci-frontend /);
  assert.doesNotMatch(workflow, /\bdocker compose up -d\b/);
  assert.doesNotMatch(workflow, /--network[=\s]+host/);
  assert.doesNotMatch(workflow, /docker\.sock|docker system prune|docker volume prune|docker image prune/);
  assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
  assert.doesNotMatch(workflow, /docker compose[^\n]*\|\|\s*true/);
  assert.match(workflow, /docker compose -f docker-compose\.ci\.yml down -v --remove-orphans/);
  assert.match(workflow, /if:\s*always\(\)/);
});

test('Production Compose remains fail-closed and unchanged', () => {
  const production = loadCompose();
  assert.equal(production.name, 'courtzon');
  for (const service of ['mysql', 'redis', 'backend', 'prometheus', 'grafana']) {
    const mounts = secretMountsOf(production, service);
    assert.equal(mounts.length, 1, `${service} must retain one production secret mount`);
    const [mount] = mounts;
    assert.equal(mount.type, 'bind');
    assert.equal(mount.source, `${PRODUCTION_SECRET_ROOT}/${service}`);
    assert.equal(mount.target, SECRET_TARGET);
    assert.equal(mount.read_only, true);
    assert.equal(mount.bind?.create_host_path, false);
  }
  assert.match(read('docker-compose.yml'), /env_file:\s*\n\s*-\s*\.env/);
  assert.match(read('docker-compose.production-like.yml'), /CZ_REQUIRE_FILE_SECRETS:\s*"1"/);
  const preflight = read('scripts/preflight-secret-files.sh');
  assert.match(preflight, /preflight: CZ_REQUIRE_FILE_SECRETS != 1; local mode, skipping/);
});

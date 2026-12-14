import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  EXPECTED_SERVICES,
  PRODUCTION_SECRET_ROOT,
  ROOT,
  SECRET_SERVICES,
  SECRET_TARGET,
  envFileEntriesOf,
  envFileOf,
  environmentOf,
  loadCompose,
  parseShortVolume,
  parseTmpfsEntry,
  readYaml,
  requireBackendModule,
  secretMountsOf,
  serviceNames,
  serviceSecretsOf,
  shortSyntaxSecretMountsOf,
  tmpfsOf,
  unparseableShortVolumesOf,
  volumesFromOf,
  volumesOf,
} from './helpers/compose-model.mjs';

// The managed-secret list is the runtime contract used by the CLI wrappers and
// kept in sync with the shell loader. Importing it avoids duplicating the list.
const { MANAGED_SECRET_KEYS } = await import(
  new URL('../../backend/scripts/secret-env-keys.js', import.meta.url).href
);

const compose = loadCompose();

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// ---------------------------------------------------------------------------
// Static environment allowlist.
//
// LIMITS (deliberate): this table can only prove that a service does not
// receive MORE variables than intended through `environment:`. It cannot prove
// completeness, because the backend also receives `env_file: .env`, whose
// contents are not inspected by tests. Application-required variables that are
// not declared in the Compose contract are therefore supplied externally:
//   - DB_NAME, DB_USER (required by backend/src/config/env.ts:106)
//   - optional/feature settings (PAYMENT_GATEWAY_PROVIDER, STORAGE_PROVIDER,
//     MAIL_*, S3_*, PAYMOB_SANDBOX, ENABLE_API_DOCS, REDIS_DB, LOG_LEVEL,
//     AUTH_TEMPORARY_RESET_ENABLED, BACKUP_RETENTION_*)
// The runtime loader rejects direct secret values, which is covered by
// file-secrets-loader.test.mjs.
// ---------------------------------------------------------------------------
const ENV_ALLOWLIST = {
  mysql: [
    'MYSQL_ROOT_PASSWORD_FILE',
    'MYSQL_ROOT_PASSWORD',
    'MYSQL_DATABASE',
    'MYSQL_USER',
    'MYSQL_PASSWORD',
    'CZ_REQUIRE_FILE_SECRETS',
    'COURTZON_SECRET_ROOT',
  ],
  redis: [
    'REDIS_PASSWORD_FILE',
    'REDIS_PASSWORD',
    'CZ_REQUIRE_FILE_SECRETS',
    'COURTZON_SECRET_ROOT',
  ],
  backend: [
    'NODE_ENV',
    'PORT',
    'DB_HOST',
    'DB_PORT',
    'REDIS_HOST',
    'REDIS_PORT',
    'COURTZON_SECRET_ROOT',
    'SESSION_SECRET_FILE',
    'DB_PASSWORD_FILE',
    'REDIS_PASSWORD_FILE',
    'PAYMOB_API_KEY_FILE',
    'PAYMOB_SECRET_FILE',
    'PAYMOB_HMAC_SECRET_FILE',
    'PAYMOB_PUBLIC_KEY_FILE',
    'PAYMOB_MERCHANT_ID_FILE',
    'METRICS_TOKEN_FILE',
    'S3_SECRET_KEY_FILE',
    'BACKUP_ENCRYPTION_KEY_FILE',
    'DB_BACKUP_PASSWORD_FILE',
    'DB_BACKUP_USER',
    'DB_MIGRATION_USER',
    'DB_MIGRATION_PASSWORD_FILE',
    'API_DOCS_TOKEN_FILE',
    'MAIL_PASS_FILE',
    'SUPER_ADMIN_PASSWORD_FILE',
    'CZ_SECRET_BACKUP_ENABLED',
    'CZ_REQUIRE_FILE_SECRETS',
    'CZ_SECRET_ENFORCE_ROOT_OWNER',
    'APP_URL',
    'CORS_ORIGINS',
    'RELAX_RATE_LIMIT',
    'COURTZON_MIGRATION_ENV',
    'COURTZON_SKIP_STARTUP_DB_SYNC',
    'COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP',
    'SOURCE_COMMIT',
    'BACKUP_DIR',
  ],
  frontend: [],
  prometheus: [],
  grafana: [
    'GF_SECURITY_ADMIN_USER',
    'GF_SECURITY_ADMIN_PASSWORD__FILE',
    'GF_INSTALL_PLUGINS',
  ],
};

// Secret path contract.
//
// SESSION_SECRET/DB_PASSWORD/REDIS_PASSWORD/METRICS_TOKEN are always required
// in production. The PAYMOB_* entries are only required when
// PAYMENT_GATEWAY_PROVIDER=paymob (see backend/src/config/env.ts:126-141); the
// Compose contract declares the paths unconditionally, which is safe because
// the loader only requires them when the provider is enabled.
const REQUIRED_BACKEND_SECRET_FILES = {
  SESSION_SECRET_FILE: 'session_secret',
  DB_PASSWORD_FILE: 'db_password',
  REDIS_PASSWORD_FILE: 'redis_password',
  PAYMOB_API_KEY_FILE: 'paymob_api_key',
  PAYMOB_SECRET_FILE: 'paymob_secret',
  PAYMOB_HMAC_SECRET_FILE: 'paymob_hmac_secret',
  PAYMOB_PUBLIC_KEY_FILE: 'paymob_public_key',
  PAYMOB_MERCHANT_ID_FILE: 'paymob_merchant_id',
  METRICS_TOKEN_FILE: 'metrics_token',
};

// Backup secret paths. The Compose contract only declares the variable; the
// value is supplied by the deployment environment (see T5 below).
const BACKUP_SECRET_FILES = {
  BACKUP_ENCRYPTION_KEY_FILE: 'backup_encryption_key',
  DB_BACKUP_PASSWORD_FILE: 'db_backup_password',
};

// ---------------------------------------------------------------------------
// Guard - no vacuous passes
// ---------------------------------------------------------------------------

test('Contract guard: every expected service exists in the Compose model', () => {
  assert.ok(compose && typeof compose === 'object', 'docker-compose.yml must parse to an object');
  assert.deepEqual(
    [...serviceNames(compose)].sort(),
    [...EXPECTED_SERVICES].sort(),
    `Compose services differ from the contract; expected ${EXPECTED_SERVICES.join(', ')} but found ${serviceNames(compose).join(', ')}`,
  );
});

// ---------------------------------------------------------------------------
// T1 - structural Compose validation (YAML model, never text matching)
// ---------------------------------------------------------------------------

test('T1: each secret-bearing service has exactly one hardened /run/secrets bind', () => {
  for (const service of SECRET_SERVICES) {
    // An unparseable volume must fail closed instead of being treated as absent.
    const unparseable = unparseableShortVolumesOf(compose, service);
    assert.deepEqual(
      unparseable,
      [],
      `${service}: unparseable short volume syntax; refusing to treat it as absent: ${JSON.stringify(unparseable)}`,
    );

    const shortSyntax = shortSyntaxSecretMountsOf(compose, service);
    assert.equal(
      shortSyntax.length,
      0,
      `${service}: ${SECRET_TARGET} must use long bind syntax; found short syntax ${JSON.stringify(shortSyntax)}`,
    );

    const mounts = secretMountsOf(compose, service);
    assert.equal(
      mounts.length,
      1,
      `${service}: expected exactly one long-syntax mount with target ${SECRET_TARGET}, found ${mounts.length}`,
    );

    const mount = mounts[0];
    assert.equal(mount.type, 'bind', `${service}: secret mount "type" must be "bind" (found ${JSON.stringify(mount.type)})`);
    // A literal absolute source also rules out Compose interpolation.
    assert.equal(
      mount.source,
      `${PRODUCTION_SECRET_ROOT}/${service}`,
      `${service}: secret mount source must be the literal production path ${PRODUCTION_SECRET_ROOT}/${service} (found ${JSON.stringify(mount.source)})`,
    );
    assert.equal(mount.target, SECRET_TARGET, `${service}: secret mount target must be ${SECRET_TARGET}`);
    assert.equal(mount.read_only, true, `${service}: secret mount must be read-only`);
    assert.equal(
      mount.bind?.create_host_path,
      false,
      `${service}: bind.create_host_path must be false so a missing host directory fails closed`,
    );
  }
});

test('T1: no service outside the secret set mounts /run/secrets', () => {
  for (const service of serviceNames(compose)) {
    const unparseable = unparseableShortVolumesOf(compose, service);
    assert.deepEqual(
      unparseable,
      [],
      `${service}: unparseable short volume syntax could hide a ${SECRET_TARGET} target: ${JSON.stringify(unparseable)}`,
    );

    if (SECRET_SERVICES.includes(service)) continue;
    const mounts = volumesOf(compose, service).filter((volume) => {
      if (typeof volume === 'string') return parseShortVolume(volume)?.target === SECRET_TARGET;
      return volume?.target === SECRET_TARGET;
    });
    assert.equal(mounts.length, 0, `${service}: must not mount ${SECRET_TARGET}, found ${JSON.stringify(mounts)}`);
  }
});

test('T1: service-level secrets, tmpfs and volumes_from cannot bypass the mount contract', () => {
  for (const service of serviceNames(compose)) {
    // Compose `secrets:` mounts files under /run/secrets/<name> and would add a
    // second source of truth next to the validated per-service bind mount.
    assert.deepEqual(
      serviceSecretsOf(compose, service),
      [],
      `${service}: service-level "secrets:" also mounts under ${SECRET_TARGET} and is not allowed`,
    );
    assert.deepEqual(
      volumesFromOf(compose, service),
      [],
      `${service}: "volumes_from" could import another container's ${SECRET_TARGET}`,
    );
    const secretTmpfs = tmpfsOf(compose, service).filter(
      (entry) => parseTmpfsEntry(entry)?.target === SECRET_TARGET,
    );
    assert.deepEqual(
      secretTmpfs,
      [],
      `${service}: tmpfs entries targeting ${SECRET_TARGET} would shadow the secret mount`,
    );
  }
});

// ---------------------------------------------------------------------------
// T2 - per-service environment allowlists
// ---------------------------------------------------------------------------

test('T2: every service environment key is within its approved allowlist', () => {
  for (const service of serviceNames(compose)) {
    const allowed = new Set(ENV_ALLOWLIST[service] ?? []);
    const unexpected = Object.keys(environmentOf(compose, service)).filter((key) => !allowed.has(key));
    assert.deepEqual(
      unexpected,
      [],
      `${service}: environment keys outside the approved allowlist: ${unexpected.join(', ')}`,
    );
  }
});

test('T2: no service receives a managed secret through a direct environment value', () => {
  const violations = [];
  for (const service of serviceNames(compose)) {
    const environment = environmentOf(compose, service);
    for (const key of MANAGED_SECRET_KEYS) {
      if (!hasOwn(environment, key)) continue;
      const raw = environment[key];
      // mysql/redis keep an intentionally empty local-dev fallback; the value
      // must default to empty and is rejected by the entrypoint in required
      // mode. Any other form is a direct secret value.
      const emptyFallback = '${' + key + ':-}';
      const value = String(raw ?? '');
      if (value !== '' && value !== emptyFallback) violations.push(`${service}.${key}`);
    }
  }
  assert.deepEqual(violations, [], `direct managed secret values are forbidden: ${violations.join(', ')}`);
});

test('T2: local secret fallbacks are opt-in and empty by default', () => {
  for (const [service, key] of [
    ['mysql', 'MYSQL_ROOT_PASSWORD'],
    ['redis', 'REDIS_PASSWORD'],
  ]) {
    const value = environmentOf(compose, service)[key];
    assert.equal(typeof value, 'string', `${service}: ${key} must be declared explicitly`);
    assert.equal(
      value,
      '${' + key + ':-}',
      `${service}: ${key} must default to empty so production cannot fall back to a direct secret (found ${JSON.stringify(value)})`,
    );
  }
});

// ---------------------------------------------------------------------------
// T3 - env_file isolation
// ---------------------------------------------------------------------------

test('T3: env_file is configured for backend only and is required', () => {
  const servicesWithEnvFile = serviceNames(compose).filter((service) => envFileOf(compose, service).length > 0);
  assert.deepEqual(
    servicesWithEnvFile,
    ['backend'],
    `only backend may load a shared env_file; found: ${servicesWithEnvFile.join(', ')}`,
  );
  assert.deepEqual(envFileOf(compose, 'backend'), ['.env'], 'backend env_file must be exactly [".env"]');

  // Static contract only: the file is DECLARED as required. `required: false`
  // would make the file optional at runtime, which the tests cannot verify.
  assert.deepEqual(
    envFileEntriesOf(compose, 'backend'),
    [{ path: '.env', required: true }],
    'backend .env must be declared with default (required) semantics; required:false is not an enforced file',
  );
});

// ---------------------------------------------------------------------------
// T4 - secret path contract
// ---------------------------------------------------------------------------

test('T4: backend secret paths are the in-container /run/secrets/<name> paths', () => {
  const environment = environmentOf(compose, 'backend');
  for (const [variable, filename] of Object.entries(REQUIRED_BACKEND_SECRET_FILES)) {
    assert.ok(hasOwn(environment, variable), `backend: required variable ${variable} is missing`);
    assert.equal(
      environment[variable],
      `${SECRET_TARGET}/${filename}`,
      `${variable} must be ${SECRET_TARGET}/${filename} (found ${JSON.stringify(environment[variable])})`,
    );
  }
});

// ---------------------------------------------------------------------------
// T5 - backup compatibility
// ---------------------------------------------------------------------------

test('T5: backup secret paths are declared but supplied externally, never hardcoded', () => {
  const environment = environmentOf(compose, 'backend');
  const externallySupplied = [];

  for (const [variable, filename] of Object.entries(BACKUP_SECRET_FILES)) {
    assert.ok(hasOwn(environment, variable), `backend: missing ${variable}; backups cannot receive their secret file path`);
    const raw = String(environment[variable] ?? '');
    const literal = `${SECRET_TARGET}/${filename}`;
    const optIn = '${' + variable + ':-}';
    assert.ok(
      raw === literal || raw === optIn,
      `${variable} must be either the literal path ${literal} or the explicit opt-in placeholder ${optIn} (found ${JSON.stringify(raw)})`,
    );
    if (raw === optIn) externallySupplied.push(variable);
  }

  // Static presence is not proof that a file is configured. Today the Compose
  // contract leaves both paths to the deployment environment; if that changes
  // deliberately, update this contract instead of relaxing the assertion.
  assert.deepEqual(
    externallySupplied.sort(),
    Object.keys(BACKUP_SECRET_FILES).sort(),
    'the Compose contract must not claim the backup secret paths are configured; they are supplied externally',
  );
});

test('T5: the shell loader makes backup secrets mandatory when backup is enabled', () => {
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  assert.match(
    loader,
    /BACKUP_ENCRYPTION_KEY\|DB_BACKUP_PASSWORD\)/,
    'the loader must classify BACKUP_ENCRYPTION_KEY and DB_BACKUP_PASSWORD as managed keys',
  );
  assert.match(
    loader,
    /CZ_SECRET_BACKUP_ENABLED:-1/,
    'the loader must default CZ_SECRET_BACKUP_ENABLED to 1 so backup secrets stay required',
  );
});

test('T5: CZ-035 migration identity is optional, managed and separated from the app user', () => {
  const environment = environmentOf(compose, 'backend');
  assert.equal(
    environment.DB_MIGRATION_PASSWORD_FILE,
    '${DB_MIGRATION_PASSWORD_FILE:-}',
    'backend: DB_MIGRATION_PASSWORD_FILE must remain an explicit opt-in path',
  );
  assert.equal(
    environment.DB_MIGRATION_USER,
    '${DB_MIGRATION_USER:-}',
    'backend: DB_MIGRATION_USER must be externally supplied (non-secret)',
  );
  assert.equal(
    MANAGED_SECRET_KEYS.includes('DB_MIGRATION_PASSWORD'),
    true,
    'DB_MIGRATION_PASSWORD is a private credential and must stay managed',
  );
  assert.equal(
    MANAGED_SECRET_KEYS.includes('DB_MIGRATION_USER'),
    false,
    'DB_MIGRATION_USER is a username, not a secret',
  );
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  assert.match(loader, /DB_MIGRATION_PASSWORD\) printf '%s' 'db_migration_password'/);
  const migrate = readFileSync(join(ROOT, 'backend/scripts/migrate.js'), 'utf8');
  assert.match(migrate, /DB_MIGRATION_USER/);
  assert.match(migrate, /DB_MIGRATION_PASSWORD/);
  const entrypoint = readFileSync(join(ROOT, 'backend/docker-entrypoint.sh'), 'utf8');
  assert.match(entrypoint, /unset DB_MIGRATION_PASSWORD_FILE/);
});

test('T5: DB_BACKUP_USER is externally supplied (unverified) and never a managed secret', () => {
  // Classification: a username is non-secret. Its deployment source is NOT
  // established by the repository, therefore it is treated as externally
  // supplied and unverified rather than claimed as configured.
  assert.equal(
    MANAGED_SECRET_KEYS.includes('DB_BACKUP_USER'),
    false,
    'DB_BACKUP_USER is a username, not a secret; classifying it as one would break the credential pair contract',
  );
  assert.ok(
    MANAGED_SECRET_KEYS.includes('DB_BACKUP_PASSWORD'),
    'DB_BACKUP_PASSWORD is a private credential and must stay in the managed secret list',
  );

  const environment = environmentOf(compose, 'backend');
  if (hasOwn(environment, 'DB_BACKUP_USER')) {
    assert.equal(
      typeof environment.DB_BACKUP_USER,
      'string',
      'DB_BACKUP_USER must be a plain non-secret value when declared in Compose',
    );
  }

  const implementation = readFileSync(join(ROOT, 'backend/src/infrastructure/backup/backup.service.ts'), 'utf8');
  assert.match(
    implementation,
    /process\.env\.DB_BACKUP_USER/,
    'the backup implementation must read DB_BACKUP_USER; otherwise the credential requirement is untraceable',
  );
});

// ---------------------------------------------------------------------------
// Wrong-key coverage guard (TypeScript AST; uses the existing backend
// `typescript` devDependency, no new dependency)
// ---------------------------------------------------------------------------

const WRONG_KEY_TEST_NAME = 'rejects a wrong key (GCM authentication failure) and removes the spool';
const DISABLING_MODIFIERS = new Set(['skip', 'todo', 'fixme']);

function calleePath(ts, expression) {
  if (ts.isIdentifier(expression)) return [expression.text];
  if (ts.isPropertyAccessExpression(expression)) {
    return [...calleePath(ts, expression.expression), expression.name.text];
  }
  return [];
}

function hasDisablingOption(ts, callExpression) {
  const options = callExpression.arguments[1];
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some((property) => {
    if (!ts.isPropertyAssignment(property)) return false;
    const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : '';
    if (!DISABLING_MODIFIERS.has(name)) return false;
    return property.initializer.kind !== ts.SyntaxKind.FalseKeyword;
  });
}

function collectNamedTests(ts, sourceFile, testName) {
  const found = [];
  const visit = (node, ancestors) => {
    if (ts.isCallExpression(node)) {
      const path = calleePath(ts, node.expression);
      if (path[0] === 'it' || path[0] === 'test') {
        const first = node.arguments[0];
        const literal =
          first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
            ? first.text
            : null;
        if (literal === testName) found.push({ node, ancestors, path });
      }
    }
    ts.forEachChild(node, (child) => visit(child, [...ancestors, node]));
  };
  visit(sourceFile, []);
  return found;
}

function assertNotDisabled(ts, callExpression, path, label) {
  const disablingModifier = path.find((part) => DISABLING_MODIFIERS.has(part));
  assert.equal(
    disablingModifier,
    undefined,
    `${label} must not be skipped, disabled, or marked todo (found modifier "${disablingModifier}")`,
  );
  assert.equal(hasDisablingOption(ts, callExpression), false, `${label} must not use skip/todo options`);
  const unsupported = path.slice(1).filter((part) => part !== 'only' && part !== 'concurrent');
  assert.deepEqual(unsupported, [], `${label} uses an unsupported modifier: ${unsupported.join(', ')}`);
}

test('T5: encryption key contract and AST-verified wrong-key coverage', () => {
  const implementation = readFileSync(join(ROOT, 'backend/src/infrastructure/backup/backup.service.ts'), 'utf8');
  assert.match(
    implementation,
    /\^\[0-9a-fA-F\]\{64\}\$/,
    'BACKUP_ENCRYPTION_KEY must be validated as exactly 64 hex characters (AES-256 key)',
  );
  assert.match(
    implementation,
    /Buffer\.from\(raw, 'hex'\)/,
    'the validated key must be hex-decoded into bytes (64 hex characters => 32 bytes for AES-256)',
  );
  assert.match(
    implementation,
    /createCipheriv\('aes-256-gcm'/,
    'the backup writer must use AES-256-GCM; a format change would break existing archives',
  );
  assert.match(
    implementation,
    /GCM_MAGIC = Buffer\.from\('CZBAK2'/,
    'the backup writer must emit the CZBAK2 envelope magic',
  );

  const restoreEngine = readFileSync(join(ROOT, 'backend/scripts/restore.js'), 'utf8');
  assert.match(
    restoreEngine,
    /createDecipheriv\('aes-256-gcm'/,
    'the restore engine must decrypt with AES-256-GCM',
  );
  assert.match(
    restoreEngine,
    /setAuthTag\(/,
    'the restore engine must verify the GCM authentication tag (a wrong key must fail)',
  );
  assert.match(
    restoreEngine,
    /GCM_MAGIC = Buffer\.from\('CZBAK2'/,
    'the restore engine must require the CZBAK2 envelope magic',
  );

  // These are static assertions only: they prove algorithm selection, key
  // format/decoding and a shared envelope magic. They do NOT prove that any
  // existing CZBAK2 archive can still be decrypted (no archive is opened), so
  // archive compatibility remains UNVERIFIED.

  // The wrong-key behaviour itself is covered by the restore suite. Verify via
  // AST that the exact test exists and is active (not skipped/todo, not inside
  // a disabled describe block, not commented out).
  const tsApi = requireBackendModule('typescript');
  const specPath = join(ROOT, 'backend/src/infrastructure/backup/__tests__/restore.service.spec.ts');
  const specText = readFileSync(specPath, 'utf8');
  const sourceFile = tsApi.createSourceFile(
    specPath,
    specText,
    tsApi.ScriptTarget.Latest,
    true,
    tsApi.ScriptKind.TS,
  );
  const matches = collectNamedTests(tsApi, sourceFile, WRONG_KEY_TEST_NAME);
  assert.equal(
    matches.length,
    1,
    `expected exactly one active "${WRONG_KEY_TEST_NAME}" test; found ${matches.length} (a commented-out test is not active)`,
  );

  const [{ node, ancestors, path }] = matches;
  assertNotDisabled(tsApi, node, path, 'the wrong-key (GCM) test');
  for (const ancestor of ancestors) {
    if (!tsApi.isCallExpression(ancestor)) continue;
    const ancestorPath = calleePath(tsApi, ancestor.expression);
    if (ancestorPath[0] !== 'describe') continue;
    assertNotDisabled(tsApi, ancestor, ancestorPath, 'the enclosing describe block');
  }
});

// ---------------------------------------------------------------------------
// T6 - Paymob classification (conditionally required credentials)
// ---------------------------------------------------------------------------

test('T6: Paymob public identifiers stay non-secret while private credentials stay managed', () => {
  for (const publicIdentifier of ['PAYMOB_PUBLIC_KEY', 'PAYMOB_MERCHANT_ID']) {
    assert.equal(
      MANAGED_SECRET_KEYS.includes(publicIdentifier),
      false,
      `${publicIdentifier} is a public identifier and must not be treated as a managed secret`,
    );
  }
  for (const privateCredential of ['PAYMOB_API_KEY', 'PAYMOB_SECRET', 'PAYMOB_HMAC_SECRET']) {
    assert.ok(
      MANAGED_SECRET_KEYS.includes(privateCredential),
      `${privateCredential} is a private credential and must stay in the managed secret list`,
    );
  }

  // Evidence: the gateway consumes all five values, and the application only
  // requires them when the Paymob provider is enabled.
  const gateway = readFileSync(join(ROOT, 'backend/src/shared/services/gateway/gateway-factory.ts'), 'utf8');
  for (const variable of [
    'PAYMOB_API_KEY',
    'PAYMOB_SECRET',
    'PAYMOB_PUBLIC_KEY',
    'PAYMOB_MERCHANT_ID',
    'PAYMOB_HMAC_SECRET',
  ]) {
    assert.match(
      gateway,
      new RegExp(`process\\.env\\.${variable}\\b`),
      `gateway-factory must consume ${variable}`,
    );
  }
  const envSource = readFileSync(join(ROOT, 'backend/src/config/env.ts'), 'utf8');
  assert.match(
    envSource,
    /PAYMENT_GATEWAY_PROVIDER === 'paymob'/,
    'Paymob credentials are conditionally required only when the Paymob provider is enabled',
  );

  const environment = environmentOf(compose, 'backend');
  for (const variable of ['PAYMOB_PUBLIC_KEY_FILE', 'PAYMOB_MERCHANT_ID_FILE']) {
    assert.ok(
      hasOwn(environment, variable),
      `backend: ${variable} must remain available (public identifiers are still file-backed)`,
    );
  }
});

// ---------------------------------------------------------------------------
// T7 - monitoring configuration contract
//
// These tests prove the static configuration only. Runtime behaviour when a
// secret file is missing is UNVERIFIED: Prometheus may keep running with a
// failing scrape, and Grafana's startup behaviour on a missing __FILE is not
// documented in this repository. Do not claim runtime proof from these tests.
// ---------------------------------------------------------------------------

test('T7: no Prometheus scrape configuration embeds inline credentials', () => {
  const prometheus = readYaml('monitoring/prometheus.yml');
  const jobs = Array.isArray(prometheus.scrape_configs) ? prometheus.scrape_configs : [];
  assert.ok(jobs.length > 0, 'prometheus must declare at least one scrape_configs entry');

  for (const job of jobs) {
    const name = job?.job_name ?? '<unnamed>';
    assert.equal(job?.authorization?.credentials, undefined, `${name}: inline credentials are forbidden`);
    assert.equal(job?.bearer_token, undefined, `${name}: an embedded bearer_token is forbidden`);
    assert.equal(job?.bearer_token_file, undefined, `${name}: bearer_token_file is not the approved mechanism`);
  }

  const backendJob = jobs.find((job) => job?.job_name === 'courtzon-backend');
  assert.ok(backendJob, 'prometheus must define the courtzon-backend scrape job');
  assert.equal(backendJob.authorization?.type, 'Bearer', 'prometheus must use Bearer authorization for the backend scrape');
  assert.equal(
    backendJob.authorization?.credentials_file,
    `${SECRET_TARGET}/metrics_token`,
    `prometheus credentials_file must be ${SECRET_TARGET}/metrics_token (found ${JSON.stringify(backendJob.authorization?.credentials_file)})`,
  );

  const environment = environmentOf(compose, 'prometheus');
  assert.equal(
    hasOwn(environment, 'METRICS_TOKEN'),
    false,
    'prometheus must never receive METRICS_TOKEN as an environment value',
  );
});

test('T7: grafana reads the admin password only from a mounted file (runtime unverified)', () => {
  const environment = environmentOf(compose, 'grafana');
  assert.equal(
    environment.GF_SECURITY_ADMIN_PASSWORD__FILE,
    `${SECRET_TARGET}/admin_password`,
    `grafana admin password must come from ${SECRET_TARGET}/admin_password (found ${JSON.stringify(environment.GF_SECURITY_ADMIN_PASSWORD__FILE)})`,
  );
  for (const forbidden of ['GF_SECURITY_ADMIN_PASSWORD', 'GRAFANA_PASSWORD']) {
    assert.equal(
      hasOwn(environment, forbidden),
      false,
      `grafana must not receive a plaintext admin password via ${forbidden}`,
    );
  }
});

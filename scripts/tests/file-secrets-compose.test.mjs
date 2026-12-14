import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const compose = readFileSync('docker-compose.yml', 'utf8');
const prometheus = readFileSync('monitoring/prometheus.yml', 'utf8');

function serviceBlock(name) {
  const start = compose.indexOf(`\n  ${name}:`);
  assert.notEqual(start, -1, `service ${name} not found`);
  const rest = compose.slice(start + 1);
  const next = rest.search(/\n  [A-Za-z0-9_-]+:/);
  return next === -1 ? rest : rest.slice(0, next);
}

test('MySQL uses a root password file and no password in argv', () => {
  const mysql = serviceBlock('mysql');
  assert.match(mysql, /MYSQL_ROOT_PASSWORD_FILE:/);
  assert.match(mysql, /MYSQL_PWD=/);
  assert.match(mysql, /\/run\/secrets\/root_password/);
  assert.doesNotMatch(mysql, /-p\$\{MYSQL_ROOT_PASSWORD\}/);
  assert.doesNotMatch(mysql, /--password=/);
});

test('MySQL cannot consume an unmanaged MYSQL_USER/MYSQL_PASSWORD pair', () => {
  const mysql = serviceBlock('mysql');
  assert.match(mysql, /MYSQL_USER:\s*""/);
  assert.match(mysql, /MYSQL_PASSWORD:\s*""/);
});

test('Redis reads the password file and authenticates the healthcheck', () => {
  const redis = serviceBlock('redis');
  assert.match(redis, /REDIS_PASSWORD_FILE:/);
  assert.match(redis, /\/run\/secrets\/redis_password/);
  assert.match(redis, /REDISCLI_AUTH/);
  assert.doesNotMatch(redis, /redis-cli -a/);
  assert.match(redis, /tmpfs:/);
  assert.match(redis, /redis_data:\/data/);
  assert.match(redis, /direct REDIS_PASSWORD is forbidden/);
});

test('Backend receives file paths, not literal secret values', () => {
  const backend = serviceBlock('backend');
  for (const name of [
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
    'API_DOCS_TOKEN_FILE',
    'MAIL_PASS_FILE',
  ]) {
    assert.match(backend, new RegExp(name + ':'));
  }
  assert.match(backend, /CZ_REQUIRE_FILE_SECRETS/);
  assert.match(backend, /COURTZON_SECRET_ROOT:\s*\$\{COURTZON_CONTAINER_SECRET_ROOT:-\/run\/secrets\}/);
  assert.doesNotMatch(backend, /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?/);
});

test('Monitoring ports bind to loopback only', () => {
  const prometheus = serviceBlock('prometheus');
  const grafana = serviceBlock('grafana');
  assert.match(prometheus, /127\.0\.0\.1:\$\{PROMETHEUS_PORT:-9090\}:9090/);
  assert.match(grafana, /127\.0\.0\.1:\$\{GRAFANA_PORT:-3001\}:3000/);
});

test('Optional backend secret paths are opt-in, not literal secret values', () => {
  const backend = serviceBlock('backend');
  for (const name of [
    'S3_SECRET_KEY_FILE',
    'BACKUP_ENCRYPTION_KEY_FILE',
    'DB_BACKUP_PASSWORD_FILE',
    'DB_MIGRATION_PASSWORD_FILE',
    'API_DOCS_TOKEN_FILE',
    'MAIL_PASS_FILE',
    'SUPER_ADMIN_PASSWORD_FILE',
  ]) {
    assert.match(backend, new RegExp(`${name}: \\$\\{${name}:-\\}`));
  }
  assert.match(backend, /CZ_SECRET_BACKUP_ENABLED:/);
});

test('Independent backend commands can reuse the same loader', () => {
  const wrapper = readFileSync('backend/scripts/with-file-secrets.sh', 'utf8');
  assert.match(wrapper, /load-file-secrets\.sh/);
  assert.match(wrapper, /cz_load_file_secrets/);
  assert.match(wrapper, /cz_export_secret_fds/);
  assert.match(wrapper, /cz_unset_managed_secret_values/);
  assert.match(wrapper, /exec "\$@"/);
});

test('Each secret-bearing service gets a read-only per-service mount', () => {
  for (const service of ['mysql', 'redis', 'backend', 'prometheus', 'grafana']) {
    const block = serviceBlock(service);
    assert.match(block, /type:\s*bind/);
    assert.match(block, new RegExp(`source:\\s*/etc/courtzon/secrets/${service}(?:\\s|$)`));
    assert.doesNotMatch(block, /source:\s*\$\{/, 'secret mount source must be a literal host path');
    assert.match(block, /target:\s*\/run\/secrets/);
    assert.match(block, /read_only:\s*true/);
    assert.match(block, /create_host_path:\s*false/);
  }
});

test('Entrypoint hands validated descriptors to the privilege-dropped CLI', () => {
  const entrypoint = readFileSync('backend/docker-entrypoint.sh', 'utf8');
  const loader = readFileSync('backend/scripts/load-file-secrets.sh', 'utf8');
  const secretFile = readFileSync('backend/scripts/secret-file.js', 'utf8');

  assert.match(entrypoint, /cz_export_secret_fds "\$@"/);
  assert.equal(entrypoint.trimEnd().endsWith('exec su-exec appuser:appgroup "$@"'), true);
  assert.match(loader, /cz_export_secret_fds\(\)/);
  assert.match(loader, /CZ_SECRET_FD_/);
  assert.doesNotMatch(loader, /FILE_LOADED/);
  assert.match(secretFile, /readInheritedFd/);
  assert.match(secretFile, /inherited descriptor is outside COURTZON_SECRET_ROOT/);
  assert.match(secretFile, /CZ_SECRET_FD_/);
});

test('Launcher runs preflight before Compose and preserves arguments', () => {
  const launcher = readFileSync('scripts/compose-with-preflight.sh', 'utf8');
  assert.match(launcher, /preflight-secret-files\.sh/);
  assert.match(launcher, /exec docker compose "\$@"/);
  assert.match(launcher, /docker-compose\.production-like\.yml/);
  assert.match(launcher, /COMPOSE_PROFILES/);
  assert.match(launcher, /--profile/);
});

test('Frontend receives no secret mount or file variable', () => {
  const frontend = serviceBlock('frontend');
  assert.doesNotMatch(frontend, /\/run\/secrets/);
  assert.doesNotMatch(frontend, /_FILE:/);
});

test('Prometheus keeps credentials_file and receives no metrics env', () => {
  assert.match(prometheus, /credentials_file:\s*\/run\/secrets\/metrics_token/);
  const block = serviceBlock('prometheus');
  assert.doesNotMatch(block, /METRICS_TOKEN/);
  assert.match(block, /target:\s*\/run\/secrets/);
  assert.match(block, /read_only:\s*true/);
});

test('Grafana uses __FILE and no plaintext admin password', () => {
  const grafana = serviceBlock('grafana');
  assert.match(grafana, /GF_SECURITY_ADMIN_PASSWORD__FILE/);
  assert.doesNotMatch(grafana, /GF_SECURITY_ADMIN_PASSWORD:/);
  assert.doesNotMatch(grafana, /GRAFANA_PASSWORD/);
});

test('MySQL wrapper makes the file authoritative during dual-variable migration', () => {
  const dockerfile = readFileSync('database/Dockerfile', 'utf8');
  const wrapper = readFileSync('database/docker-entrypoint-wrapper.sh', 'utf8');
  assert.match(dockerfile, /courtzon-mysql-entrypoint\.sh/);
  assert.match(dockerfile, /ENTRYPOINT/);
  assert.match(wrapper, /direct MYSQL_ROOT_PASSWORD is forbidden/);
  assert.match(wrapper, /MYSQL_ROOT_PASSWORD_FILE is required when CZ_REQUIRE_FILE_SECRETS=1/);
  assert.match(wrapper, /unset MYSQL_ROOT_PASSWORD/);
  assert.match(wrapper, /exec \/usr\/local\/bin\/docker-entrypoint\.sh/);
});

test('Redis removes exactly one trailing newline in init and healthcheck', () => {
  const redis = serviceBlock('redis');
  assert.match(redis, /cat <&3; printf x/);
  assert.match(redis, /exec 3<"\$\$f"/);
  assert.match(redis, /readlink \/proc\/self\/fd\/3/);
  assert.match(redis, /REDIS_PASSWORD=\$\$\{REDIS_PASSWORD%x\}/);
  assert.match(redis, /printf "\\nx"/);
  assert.match(redis, /p=\$\$\{p%x\}/);
});

test('Redis never reads the secret by pathname after a separate check', () => {
  const redis = serviceBlock('redis');
  assert.doesNotMatch(redis, /cat \/run\/secrets\/redis_password/);
  assert.match(redis, /REDIS_PASSWORD_FILE must not be a symlink/);
  assert.match(redis, /REDIS_PASSWORD_FILE resolved to an unexpected path/);
  assert.match(redis, /REDIS_PASSWORD_FILE is not a regular file/);
});

test('MySQL healthcheck reads the file through one verified descriptor', () => {
  const mysql = serviceBlock('mysql');
  assert.doesNotMatch(mysql, /cat \/run\/secrets\/root_password/);
  assert.match(mysql, /MYSQL_PWD=\$\$\(cat <&3; printf x\)/);
  assert.match(mysql, /readlink \/proc\/self\/fd\/3/);
  assert.match(mysql, /MYSQL_ROOT_PASSWORD_FILE must not be a symlink/);
  assert.match(mysql, /MYSQL_ROOT_PASSWORD_FILE resolved to an unexpected path/);
});

test('Backend enforces root ownership in required mode without widening modes', () => {
  const backend = serviceBlock('backend');
  assert.match(backend, /CZ_SECRET_ENFORCE_ROOT_OWNER:\s*"1"/);
});

test('Healthcheck identity is pinned explicitly for secret-reading services', () => {
  for (const service of ['mysql', 'redis']) {
    const block = serviceBlock(service);
    assert.match(block, /user:\s*"0:0"/);
    assert.match(block, /COURTZON_SECRET_ROOT:\s*\$\{COURTZON_CONTAINER_SECRET_ROOT:-\/run\/secrets\}/);
    assert.doesNotMatch(block, /f=\/run\/secrets\/(?:root|redis)_password/);
  }
});

test('CLI wrappers delegate the secret handoff to buildCliChildEnv', () => {
  for (const rel of ['backend/scripts/migrate.js', 'backend/scripts/seed.js']) {
    const text = readFileSync(rel, 'utf8');
    assert.match(text, /buildCliChildEnv\(/);
    assert.match(text, /--check-secrets-only/);
    assert.match(text, /keys:\s*\[/);
  }
  const migrate = readFileSync('backend/scripts/migrate.js', 'utf8');
  assert.match(migrate, /keys:\s*\[identity\.passwordKey\]/);
  const seed = readFileSync('backend/scripts/seed.js', 'utf8');
  assert.match(seed, /keys:\s*\['DB_PASSWORD'\]/);
  const keys = readFileSync('backend/scripts/secret-env-keys.js', 'utf8');
  assert.match(keys, /CZ_REQUIRE_FILE_SECRETS === '1'/);
  assert.match(keys, /delete env\[key\]/);
  assert.match(keys, /'MYSQL_PWD'/);
});

test('CLI wrappers pass inherited descriptors explicitly to the shell engine', () => {
  for (const rel of ['backend/scripts/migrate.js', 'backend/scripts/seed.js']) {
    const text = readFileSync(rel, 'utf8');
    assert.match(text, /planSecretFdHandoff/);
    assert.match(text, /stdio:\s*handoff\.stdio/);
    assert.match(text, /env:\s*handoff\.env/);
    assert.doesNotMatch(text, /stdio:\s*'inherit'/);
  }
  const planner = readFileSync('backend/scripts/secret-fd-handoff.js', 'utf8');
  assert.match(planner, /FIRST_CHILD_FD = 3/);
  assert.match(planner, /stdio: \['inherit', 'inherit', 'inherit', \.\.\.parentFds\]/);
  assert.match(planner, /validateInheritedFd\(/);
  assert.match(planner, /childFd = FIRST_CHILD_FD \+ parentFds\.length/);

  const secretFile = readFileSync('backend/scripts/secret-file.js', 'utf8');
  assert.match(secretFile, /export function validateInheritedFd/);
  assert.match(secretFile, /export function readInheritedFd/);
});

test('Node and shell managed-secret lists stay in sync', () => {
  const node = readFileSync('backend/scripts/secret-env-keys.js', 'utf8');
  const shell = readFileSync('backend/scripts/load-file-secrets.sh', 'utf8');
  const start = shell.indexOf('cz_reject_direct_secret_environment()');
  const end = shell.indexOf('unset _cz_direct_key _cz_direct_value');
  assert.ok(start > -1 && end > start, 'shell managed-secret block not found');
  const shellBlock = shell.slice(start, end);
  const nodeKeys = [...node.matchAll(/^  '([A-Z0-9_]+)',$/gm)].map((match) => match[1]).sort();
  const shellKeys = [...shellBlock.matchAll(/^\s{4}([A-Z0-9_]+)\s*\\?$/gm)].map((match) => match[1]).sort();
  assert.deepEqual(nodeKeys, shellKeys);
});

test('Local secret directory is ignored', () => {
  const gitignore = readFileSync('.gitignore', 'utf8');
  assert.match(gitignore, /^\.courtzon-secrets\/$/m);
});

test('Redis required-file mode fails closed and keeps the local fallback', () => {
  const redis = serviceBlock('redis');
  assert.match(redis, /CZ_REQUIRE_FILE_SECRETS/);
  assert.match(redis, /REDIS_PASSWORD_FILE is required but missing/);
  assert.match(redis, /REDIS_PASSWORD_FILE is not readable/);
  assert.match(redis, /exit 1/);
  assert.match(redis, /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:-/);
});

test('Production-like override explicitly enables required-file mode', () => {
  const override = readFileSync('docker-compose.production-like.yml', 'utf8');
  for (const service of ['mysql', 'redis', 'backend']) {
    assert.match(override, new RegExp(`\\n  ${service}:`));
  }
  assert.equal((override.match(/CZ_REQUIRE_FILE_SECRETS: "1"/g) || []).length, 3);
});

test('Local Compose keeps the local Redis volume and avoids the production name', () => {
  assert.match(compose, /redis_data:\/data/);
  assert.doesNotMatch(compose, /k10fyzmeoemrg9agnrr90zfk_redis-data/);
});

test('Preflight script covers required services and modes', () => {
  const preflight = readFileSync('scripts/preflight-secret-files.sh', 'utf8');
  for (const name of ['backend', 'mysql', 'redis', 'prometheus', 'grafana']) {
    assert.match(preflight, new RegExp(name));
  }
  assert.match(preflight, /CZ_REQUIRE_FILE_SECRETS/);
  assert.match(preflight, /PREFLIGHT_RESULT=PASS/);
  assert.match(preflight, /check_dir/);
  assert.match(preflight, /check_file/);
  assert.match(preflight, /\[ -L /);
});

test('Persistent volume declarations are preserved', () => {
  assert.match(compose, /mysql_data:\/var\/lib\/mysql/);
  assert.match(compose, /redis_data:\/data/);
});

test('Additional consumers read the variables populated by the loader', () => {
  assert.match(readFileSync('backend/src/modules/upload/infrastructure/s3-storage.provider.ts', 'utf8'), /env\.S3_SECRET_KEY/);
  assert.match(readFileSync('backend/src/infrastructure/backup/backup.service.ts', 'utf8'), /process\.env\.BACKUP_ENCRYPTION_KEY/);
  assert.match(readFileSync('backend/src/infrastructure/backup/backup.service.ts', 'utf8'), /process\.env\.DB_BACKUP_PASSWORD/);
  assert.match(readFileSync('backend/src/shared/services/mailer.service.ts', 'utf8'), /process\.env\.MAIL_PASS/);
  assert.match(readFileSync('backend/src/shared/security/docs-access.ts', 'utf8'), /process\.env\.API_DOCS_TOKEN/);
  assert.match(readFileSync('backend/src/infrastructure/health/version-health.ts', 'utf8'), /process\.env\.API_DOCS_TOKEN/);
  assert.match(readFileSync('backend/src/shared/services/gateway/gateway-factory.ts', 'utf8'), /process\.env\.PAYMOB_HMAC_SECRET/);
});

test('Loader enforces required paths and feature-aware optional secrets', () => {
  const loader = readFileSync('backend/scripts/load-file-secrets.sh', 'utf8');
  assert.match(loader, /cz_secret_key_is_required/);
  assert.match(loader, /cz_reject_direct_secret_environment/);
  assert.match(loader, /is required when CZ_REQUIRE_FILE_SECRETS=1/);
  assert.match(loader, /STORAGE_PROVIDER:-local/);
  assert.match(loader, /MAIL_TRANSPORT:-log/);
  assert.match(loader, /ENABLE_API_DOCS:-false/);
  assert.match(loader, /CZ_SECRET_BACKUP_ENABLED:-1/);
  assert.match(loader, /CZ_BOOTSTRAP_MODE:-0/);
  assert.match(loader, /SUPER_ADMIN_PASSWORD/);
  const legacyEnv = readFileSync('backend/scripts/load-file-env.js', 'utf8');
  assert.doesNotMatch(legacyEnv, /FILE_LOADED/);
  assert.match(legacyEnv, /resolveSecret/);
  assert.doesNotMatch(loader, /FILE_LOADED/);

  const secretFile = readFileSync('backend/scripts/secret-file.js', 'utf8');
  assert.match(secretFile, /lstatSync/);
  assert.match(secretFile, /isSymbolicLink/);
  assert.match(secretFile, /contains CR/);
  assert.match(secretFile, /contains only whitespace/);
  assert.match(secretFile, /CZ_REQUIRE_FILE_SECRETS=1/);
  assert.match(secretFile, /SECRET_FILENAMES/);
  assert.match(secretFile, /COURTZON_SECRET_ROOT/);
  assert.match(secretFile, /O_NOFOLLOW/);
  assert.match(secretFile, /fstatSync/);
  assert.match(secretFile, /closeSync/);
});

test('Preflight uses the shared feature policy', () => {
  const preflight = readFileSync('scripts/preflight-secret-files.sh', 'utf8');
  assert.match(preflight, /load-file-secrets\.sh/);
  assert.match(preflight, /cz_secret_key_is_required/);
  assert.match(preflight, /CZ_PREFLIGHT_FULL_SECRET_SET/);
  assert.match(preflight, /S3_SECRET_KEY_FILE:s3_secret_key:S3_SECRET_KEY/);
  assert.match(preflight, /BACKUP_ENCRYPTION_KEY_FILE:backup_encryption_key:BACKUP_ENCRYPTION_KEY/);
});

test('Bootstrap and independent scripts fail closed without a secret root', () => {
  const bootstrap = readFileSync('backend/scripts/with-bootstrap-secrets.sh', 'utf8');
  assert.match(bootstrap, /CZ_BOOTSTRAP_MODE=1/);
  assert.match(bootstrap, /cz_load_file_secret SUPER_ADMIN_PASSWORD/);
  assert.match(bootstrap, /cz_load_file_secret DB_PASSWORD/);
  assert.match(bootstrap, /cz_export_secret_fds/);
  assert.match(bootstrap, /cz_unset_managed_secret_values/);

  const bootstrapAdmin = readFileSync('backend/scripts/bootstrap-admin.js', 'utf8');
  assert.doesNotMatch(bootstrapAdmin, /loadFileEnv/);
  assert.match(bootstrapAdmin, /resolveBootstrapSecrets/);

  for (const file of [
    'scripts/backup.sh',
    'scripts/backup-cron.sh',
    'scripts/migrate.sh',
    'scripts/seed.sh',
    'scripts/restore.sh',
    'backend/scripts/backup.sh',
  ]) {
    assert.match(readFileSync(file, 'utf8'), /CZ_REQUIRE_FILE_SECRETS=1 requires COURTZON_SECRET_ROOT/);
  }

  for (const file of [
    'backend/scripts/verify-production.mjs',
    'backend/scripts/validate-payment-flow.mjs',
    'backend/scripts/backfill-time-columns.mjs',
    'backend/scripts/final-simulation.mjs',
    'scripts/verify-production.sh',
    'backend/scripts/migrate.js',
    'backend/scripts/seed.js',
  ]) {
    const text = readFileSync(file, 'utf8');
    assert.match(text, /isSecretCheckOnly|SECRET_MODE_OK|check-secrets-only/);
  }

  for (const file of ['backend/scripts/sync-ui-registry.js', 'backend/scripts/sync-translation-keys.js']) {
    const text = readFileSync(file, 'utf8');
    assert.match(text, /loadFileEnv/);
    assert.doesNotMatch(text, /readFileSync\(envPath/);
  }
});

test('Independent backup, migration and restore scripts reuse the loader', () => {
  const backup = readFileSync('scripts/backup.sh', 'utf8');
  const backupCron = readFileSync('scripts/backup-cron.sh', 'utf8');
  const backendBackup = readFileSync('backend/scripts/backup.sh', 'utf8');
  const backendBackupJs = readFileSync('backend/scripts/backup.js', 'utf8');
  const migrate = readFileSync('scripts/migrate.sh', 'utf8');
  const seed = readFileSync('scripts/seed.sh', 'utf8');
  const restore = readFileSync('scripts/restore.sh', 'utf8');

  assert.match(backup, /cz_load_file_secret DB_BACKUP_PASSWORD/);
  assert.match(backupCron, /cz_load_file_secret DB_BACKUP_PASSWORD/);
  assert.match(backupCron, /DB_BACKUP_PASSWORD:\-\$\{DB_PASSWORD/);
  assert.match(backendBackup, /cz_load_file_secret DB_PASSWORD/);
  assert.match(backendBackupJs, /resolveBackupPassword/);
  assert.match(backendBackupJs, /secretMode/);
  assert.match(migrate, /cz_load_file_secret DB_PASSWORD/);
  assert.match(seed, /cz_load_file_secret DB_PASSWORD/);
  assert.match(migrate, /cz_close_inherited_secret_fd DB_PASSWORD/);
  assert.match(seed, /cz_close_inherited_secret_fd DB_PASSWORD/);
  assert.match(restore, /cz_load_file_secret DB_PASSWORD/);
  // F-H1: the wrapper exports the non-secret file paths to the Node engine.
  assert.match(restore, /export DB_PASSWORD_FILE BACKUP_ENCRYPTION_KEY_FILE/);
  // F-M1: the encryption key is resolved by the Node engine only for encrypted
  // formats, so the wrapper must not load it unconditionally.
  assert.doesNotMatch(restore, /cz_load_file_secret BACKUP_ENCRYPTION_KEY/);

  for (const text of [backup, backupCron, backendBackup, migrate, seed, restore, backendBackupJs]) {
    assert.doesNotMatch(text, /--password=|-p\$\{/);
  }
});

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { resolveBackupPassword } from './backup-secret-mode.js';
import { buildMysqlChildEnv, createMysqlOptionFile } from './mysql-credentials.js';

// CZ-035-B: the DB password is resolved from its file at the point of
// consumption. A forged environment marker is not trusted.
const secretMode = resolveBackupPassword(process.env);
if (!secretMode.ok) {
  console.error(secretMode.error);
  process.exit(1);
}
if (secretMode.value) {
  process.env.DB_PASSWORD = secretMode.value;
}
if (process.argv.includes('--check-secrets-only')) {
  console.log('SECRET_MODE_OK');
  process.exit(0);
}

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || '3306';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASS = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'courtzon_v3';
const BACKUP_DIR = process.env.BACKUP_DIR || './backups';

const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const filename = `${DB_NAME}_${timestamp}.sql.gz`;
const filepath = join(BACKUP_DIR, filename);

if (!existsSync(BACKUP_DIR)) {
  mkdirSync(BACKUP_DIR, { recursive: true });
}

const dumpArgs = [
  `--host=${DB_HOST}`,
  `--port=${DB_PORT}`,
  `--user=${DB_USER}`,
  '--skip-ssl',
  '--single-transaction',
  '--routines',
  '--triggers',
  '--events',
  DB_NAME,
].filter(Boolean);

let credentials;
try {
  // CZ-035-B (F-M3): authentication reaches mariadb-dump through a protected
  // temporary option file. The dump child never receives MYSQL_PWD, DB_PASSWORD,
  // BACKUP_ENCRYPTION_KEY or CZ_SECRET_FD_* in its environment, and the
  // password is never placed on the command line.
  if (DB_PASS) {
    credentials = createMysqlOptionFile(DB_PASS);
  }
  const args = credentials
    ? [`--defaults-extra-file=${credentials.path}`, ...dumpArgs]
    : dumpArgs;

  const rawOutput = execFileSync('mariadb-dump', args, {
    env: buildMysqlChildEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
  }).toString();

  // Strip VIRTUAL generated column org_id_normalized from roles INSERTs
  // (MySQL 8.0 rejects explicit values for VIRTUAL generated columns on restore)
  const cleaned = rawOutput.replace(
    /(?<=INSERT INTO `roles` VALUES\s*)(.*?)(?=;)/gs,
    (valuesBlock) => valuesBlock.replace(/,\d+\)/g, ',DEFAULT)')
  );

  const output = gzipSync(cleaned);
  writeFileSync(filepath, output);
  console.log(`Backup created: ${filepath} (${(output.length / 1024 / 1024).toFixed(2)} MB)`);
} catch (err) {
  console.error('Backup failed:', err.message);
  process.exitCode = 1;
} finally {
  credentials?.cleanup();
}

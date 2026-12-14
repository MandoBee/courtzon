import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  futimesSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { X509Certificate, createCipheriv, createHash, randomBytes } from 'node:crypto';
import { createModuleLogger } from '../../shared/utils/logger.js';
import {
  buildDumpChildEnv,
  createDumpOptionFile,
  type DumpCredentialFile,
} from './dump-credentials.js';

const log = createModuleLogger('backup');

const BACKUP_DIR = process.env.BACKUP_DIR
  ? resolve(process.env.BACKUP_DIR)
  : join(process.cwd(), 'backups');

const GCM_MAGIC = Buffer.from('CZBAK2', 'ascii');
const GCM_NONCE_BYTES = 12;
const GCM_TAG_BYTES = 16;
const BACKUP_EXTENSION = '.sql.gz.enc2';

// On-disk format (the nonce and ciphertext are authenticated by GCM; the magic
// is only a format discriminator):
//   "CZBAK2" (6 bytes) | nonce (12 bytes) | AES-256-GCM ciphertext | tag (16 bytes)
// The plaintext is the gzip stream of the mysqldump output.

const S3_MIN_PART = 5 * 1024 * 1024;
const S3_BASE_PART = 8 * 1024 * 1024;
const S3_MAX_PART = 5 * 1024 * 1024 * 1024;
const S3_MAX_PARTS = 10_000;
const S3_MAX_OBJECT = 5 * 1024 * 1024 * 1024 * 1024; // 5 TiB
const S3_MAX_ATTEMPTS = 3;

const MIN_FREE_BYTES = 256 * 1024 * 1024;
const LOCK_HEARTBEAT_MS = 60_000;
const CHILD_CLOSE_TIMEOUT_MS = 5_000;
const STREAM_CLOSE_TIMEOUT_MS = 2_000;

/**
 * Conservative size ceiling. It is far above any expected CourtZon dump and
 * far below the 5 TiB S3 object limit. Override with BACKUP_MAX_BYTES when a
 * larger dump is legitimate; the limit is enforced while streaming.
 */
export const DEFAULT_MAX_BACKUP_BYTES = 64 * 1024 * 1024 * 1024; // 64 GiB
const MIN_MAX_BACKUP_BYTES = 1 * 1024 * 1024; // 1 MiB
const MAX_MAX_BACKUP_BYTES = 1024 * 1024 * 1024 * 1024; // 1 TiB

// Legacy fixed lock path from the old check-then-unlink protocol. It is only
// inspected for fail-closed migration detection; this implementation never
// creates, modifies, or deletes it.
const LEGACY_LOCK_PATH = join(BACKUP_DIR, '.courtzon-backup.lock');
// Persistent lock state directory. It is intentionally never removed: lock
// ownership entries and release markers are immutable/append-only by
// generation, so releasing a lock never performs a pathname unlink.
const LOCK_STATE_DIR = join(BACKUP_DIR, '.courtzon-backup-lock');
const LOCK_GENERATION_WIDTH = 12;
const LOCK_TOKEN_BYTES = 16;

export interface BackupIdentity {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

export interface RetentionSettings {
  count: number;
  days: number;
}

export interface S3Config {
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  region: string;
}

interface LockPayload {
  version?: 2;
  generation: number;
  pid: number;
  token: string;
  startedAt: string;
  processStartTime: string | null;
}

interface LockReleaseMarker {
  version?: 2;
  generation: number;
  token: string;
  releasedAt: string;
}

export interface BackupLockHandle {
  isOwned(): boolean;
  onLost(callback: () => void): () => void;
  /** Safe release: removes the lock file only when it is still ours. */
  release(): void;
  /** Unsafe release: closes the descriptor but deliberately keeps the lock file. */
  abandon(): void;
}

export interface BackupResult {
  localPath: string;
  localSha256: string | null;
  sidecarPath: string | null;
  /**
   * Local artifact integrity:
   *   'ok'       — the SHA-256 sidecar was written and fsynced.
   *   'degraded' — the encrypted artifact is finalized but its sidecar is
   *                missing, so checksum verification is not available.
   */
  integrity: 'ok' | 'degraded';
  s3: 'skipped' | 'succeeded' | 'partial' | 'failed';
  s3Error?: string;
  /**
   * CZ-035-B (G4-03) credential-file lifecycle:
   *   not-created — no database password / no option file
   *   removed     — the 0700 directory was CONFIRMED absent (lstat ENOENT)
   *   retained    — deletion failed or could not be confirmed; manual cleanup
   *   preserved   — child closure was not confirmed (failure path only)
   */
  credentialCleanup: 'not-created' | 'removed' | 'retained' | 'preserved';
}

export class BackupConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupConfigurationError';
  }
}

export class BackupLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupLockError';
  }
}

export class S3ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S3ConfigError';
  }
}

export class S3UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S3UploadError';
  }
}

export class BackupSizeLimitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BackupSizeLimitError';
  }
}

/**
 * Thrown when child/stream closure could not be confirmed. The temporary file
 * and the lock must NOT be removed automatically in this case.
 */
export class BackupCleanupUnsafeError extends Error {
  readonly tmpPath: string;

  constructor(message: string, tmpPath: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BackupCleanupUnsafeError';
    this.tmpPath = tmpPath;
  }
}

export class BackupRetentionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BackupRetentionError';
  }
}

/** Raised when the configured database TLS policy cannot be applied safely. */
export class BackupTlsPolicyError extends BackupConfigurationError {
  constructor(message: string) {
    super(message);
    this.name = 'BackupTlsPolicyError';
  }
}

/** Exact validation only: 64 hex characters. No trimming or normalization. */
export function validateEncryptionKey(raw: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new BackupConfigurationError(
      'BACKUP_ENCRYPTION_KEY must match /^[0-9a-fA-F]{64}$/ (64 hex characters)',
    );
  }
  return Buffer.from(raw, 'hex');
}

function getEncryptionKey(): Buffer {
  const raw = process.env.BACKUP_ENCRYPTION_KEY;
  if (!raw) {
    throw new BackupConfigurationError(
      'BACKUP_ENCRYPTION_KEY is required: AES-256-GCM is the only supported backup format',
    );
  }
  const requestedFormat = (process.env.BACKUP_ENCRYPTION_FORMAT || 'gcm').toLowerCase();
  if (requestedFormat !== 'gcm') {
    throw new BackupConfigurationError(
      `BACKUP_ENCRYPTION_FORMAT="${requestedFormat}" is not supported; only AES-256-GCM ("gcm") is allowed`,
    );
  }
  return validateEncryptionKey(raw);
}

function parseIntegerEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new BackupConfigurationError(`${name} must be a non-negative integer (received "${raw}")`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new BackupConfigurationError(`${name} must be between ${min} and ${max} (received "${raw}")`);
  }
  return value;
}

export function parseRetentionSettings(env: NodeJS.ProcessEnv): RetentionSettings {
  return {
    count: parseIntegerEnv(env, 'BACKUP_RETENTION_COUNT', 30, 1, 10_000),
    days: parseIntegerEnv(env, 'BACKUP_RETENTION_DAYS', 0, 0, 3650),
  };
}

/** Strictly validated backup size ceiling; enforced while streaming. */
export function parseMaxBackupBytes(env: NodeJS.ProcessEnv): number {
  return parseIntegerEnv(
    env,
    'BACKUP_MAX_BYTES',
    DEFAULT_MAX_BACKUP_BYTES,
    MIN_MAX_BACKUP_BYTES,
    MAX_MAX_BACKUP_BYTES,
  );
}

/** Strict validation: only "0" or "1" (undefined/empty means disabled). */
export function parseS3Required(raw: string | undefined): boolean {
  if (raw === undefined || raw === '') return false;
  if (raw !== '0' && raw !== '1') {
    throw new BackupConfigurationError('S3_REQUIRED must be "0" or "1"');
  }
  return raw === '1';
}

/** Fully absent => null (local-only). Partially configured => S3ConfigError. */
export function parseS3Config(env: NodeJS.ProcessEnv): S3Config | null {
  const values = {
    S3_BUCKET: env.S3_BUCKET,
    S3_ACCESS_KEY: env.S3_ACCESS_KEY,
    S3_SECRET_KEY: env.S3_SECRET_KEY,
    S3_ENDPOINT: env.S3_ENDPOINT,
  };
  const missing = Object.entries(values)
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length === 4) return null;
  if (missing.length > 0) {
    throw new S3ConfigError(`Incomplete S3 configuration — missing: ${missing.join(', ')}`);
  }

  return {
    bucket: values.S3_BUCKET as string,
    accessKeyId: values.S3_ACCESS_KEY as string,
    secretAccessKey: values.S3_SECRET_KEY as string,
    endpoint: values.S3_ENDPOINT as string,
    region: env.S3_REGION || 'auto',
  };
}

/** Strict boolean for BACKUP_REQUIRE_SIDECAR: only "0"/"1" (default OFF). */
export function parseRequireSidecar(raw: string | undefined): boolean {
  if (raw === undefined || raw === '') return false;
  if (raw !== '0' && raw !== '1') {
    throw new BackupConfigurationError('BACKUP_REQUIRE_SIDECAR must be "0" or "1"');
  }
  return raw === '1';
}

// ── Dump client TLS (mirrors backend/scripts/db-tls.js) ─────────────────────
// The TypeScript build cannot import backend/scripts/db-tls.js (it lives
// outside `rootDir: src`), so the same policy table and validation rules are
// implemented here and covered by unit tests. Keep the two in sync.

export type BackupTlsMode = 'disable' | 'require' | 'verify-ca';
export type DatabaseEnvironmentClass = 'local' | 'non-local' | 'unknown';

export const BACKUP_TLS_MODES: readonly BackupTlsMode[] = Object.freeze([
  'disable',
  'require',
  'verify-ca',
]);

export interface BackupTlsPolicy {
  mode: BackupTlsMode;
  environment: DatabaseEnvironmentClass;
  cliArgs: string[];
  warnings: string[];
}

/** Trim + lowercase only; internal whitespace is preserved so typos are rejected. */
function normalizeDbTlsValue(value: string | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Classify the deployment environment — mirrors `classifyDatabaseEnvironment`
 * in db-tls.js: COURTZON_MIGRATION_ENV wins, then NODE_ENV; both unset is
 * `unknown` and is never treated as local.
 */
export function classifyBackupDatabaseEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseEnvironmentClass {
  const migrationEnv = normalizeDbTlsValue(env.COURTZON_MIGRATION_ENV);
  if (migrationEnv) return migrationEnv === 'local' ? 'local' : 'non-local';

  const nodeEnv = normalizeDbTlsValue(env.NODE_ENV);
  if (!nodeEnv) return 'unknown';

  return nodeEnv === 'development' || nodeEnv === 'test' ? 'local' : 'non-local';
}

function validateBackupCaCertificate(caPath: string): void {
  let stats;
  try {
    stats = statSync(caPath);
  } catch {
    throw new BackupTlsPolicyError(
      `DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH does not exist or is not accessible: ${caPath}`,
    );
  }
  if (!stats.isFile()) {
    throw new BackupTlsPolicyError(
      `DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not a regular file: ${caPath}`,
    );
  }

  let pem: string;
  try {
    pem = readFileSync(caPath, 'utf8');
  } catch {
    throw new BackupTlsPolicyError(
      `DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not readable: ${caPath}`,
    );
  }
  if (!pem.includes('BEGIN CERTIFICATE')) {
    throw new BackupTlsPolicyError(
      `DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not a PEM certificate file: ${caPath}`,
    );
  }
  try {
    // Throws on malformed DER/base64 payloads: a PEM header alone is not enough.
    new X509Certificate(pem);
  } catch {
    throw new BackupTlsPolicyError(
      `DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH contains an invalid certificate: ${caPath}`,
    );
  }
}

/**
 * Resolve the dump client TLS policy. Fails closed: a non-local (or
 * unclassified) deployment must state DB_TLS_MODE explicitly, and verify-ca
 * requires a readable, valid PEM CA at DB_TLS_CA_PATH.
 */
export function resolveBackupTlsPolicy(env: NodeJS.ProcessEnv = process.env): BackupTlsPolicy {
  const environment = classifyBackupDatabaseEnvironment(env);
  const raw = normalizeDbTlsValue(env.DB_TLS_MODE);

  let mode: BackupTlsMode;
  if (!raw) {
    if (environment === 'local') {
      mode = 'disable';
    } else if (environment === 'non-local') {
      throw new BackupTlsPolicyError(
        'DB_TLS_MODE is not set. Non-local deployments must choose an explicit ' +
          'database TLS policy: disable, require or verify-ca ' +
          '(COURTZON_MIGRATION_ENV/NODE_ENV report a non-local environment). ' +
          'Refusing to fall back to plaintext.',
      );
    } else {
      throw new BackupTlsPolicyError(
        'DB_TLS_MODE is not set and the deployment environment cannot be ' +
          'classified (COURTZON_MIGRATION_ENV and NODE_ENV are both unset). ' +
          'Set DB_TLS_MODE explicitly to one of: disable, require, verify-ca. ' +
          'Refusing to infer local plaintext from missing environment variables.',
      );
    }
  } else if (!BACKUP_TLS_MODES.includes(raw as BackupTlsMode)) {
    throw new BackupTlsPolicyError(
      `Invalid DB_TLS_MODE "${raw}". Expected one of: ${BACKUP_TLS_MODES.join(', ')}.`,
    );
  } else {
    mode = raw as BackupTlsMode;
  }

  let caPath: string | null = null;
  if (mode === 'verify-ca') {
    caPath = typeof env.DB_TLS_CA_PATH === 'string' ? env.DB_TLS_CA_PATH.trim() : '';
    if (!caPath) {
      throw new BackupTlsPolicyError(
        'DB_TLS_MODE=verify-ca requires DB_TLS_CA_PATH to point at the PEM CA ' +
          'certificate used to sign the MySQL server certificate.',
      );
    }
    if (/\s/.test(caPath)) {
      throw new BackupTlsPolicyError(
        'DB_TLS_CA_PATH must not contain whitespace: the dump client and the ' +
          'other database clients must resolve the identical path.',
      );
    }
    validateBackupCaCertificate(caPath);
  }

  const warnings: string[] = [];
  if (mode === 'disable' && environment !== 'local') {
    warnings.push(
      'WARNING: DB_TLS_MODE=disable is explicitly set in a non-local ' +
        'environment — the mysqldump connection is NOT encrypted.',
    );
  }

  const cliArgs = mode === 'disable'
    ? ['--skip-ssl']
    : mode === 'require'
      // --ssl requests TLS; MariaDB's client verifies by default, so identity
      // verification must be disabled explicitly for "encrypted only".
      ? ['--ssl', '--skip-ssl-verify-server-cert']
      : ['--ssl', `--ssl-ca=${caPath}`, '--ssl-verify-server-cert'];

  return { mode, environment, cliArgs, warnings };
}

/** Secret-free one-line description safe to log. */
export function describeBackupTlsPolicy(policy: BackupTlsPolicy): string {
  if (policy.mode === 'disable') return 'disable (plaintext)';
  if (policy.mode === 'require') {
    return 'require (encrypted; server certificate not verified)';
  }
  return 'verify-ca (encrypted; CA + hostname verified)';
}

function getBackupIdentity(): BackupIdentity {
  const isProduction = process.env.NODE_ENV === 'production';
  const user = process.env.DB_BACKUP_USER;
  const password = process.env.DB_BACKUP_PASSWORD;

  if (Boolean(user) !== Boolean(password)) {
    throw new BackupConfigurationError(
      'DB_BACKUP_USER and DB_BACKUP_PASSWORD must be configured together; ' +
      'the backup user is never paired with the application password',
    );
  }

  if (isProduction && (!user || !password)) {
    throw new BackupConfigurationError(
      'DB_BACKUP_USER and DB_BACKUP_PASSWORD are required in production; ' +
      'the application DB credentials are never used as a fallback',
    );
  }

  return {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || '3306',
    user: user || process.env.DB_USER || 'courtzon_app',
    password: password || process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'courtzon_v3',
  };
}

/**
 * Preflight checks only. The free-space probe is a sanity check, not a
 * guarantee that the dump will fit; ENOSPC during streaming still fails the
 * job (and the temporary file is removed only after closure is confirmed).
 */
function assertBackupDirectoryReady(): void {
  if (resolve(BACKUP_DIR) === resolve('/')) {
    throw new BackupConfigurationError('BACKUP_DIR must not be the filesystem root');
  }

  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
  } catch (error: any) {
    throw new BackupConfigurationError(`Cannot create backup directory ${BACKUP_DIR}: ${error.message}`);
  }

  try {
    const stat = statfsSync(BACKUP_DIR);
    const free = Number(stat.bavail) * Number(stat.bsize);
    if (Number.isFinite(free) && free < MIN_FREE_BYTES) {
      throw new BackupConfigurationError(
        `Insufficient free space in ${BACKUP_DIR}: ${free} bytes available, ` +
        `at least ${MIN_FREE_BYTES} required`,
      );
    }
  } catch (error) {
    if (error instanceof BackupConfigurationError) throw error;
    log.warn({ err: error }, 'Could not determine free disk space; continuing');
  }

  const probe = join(BACKUP_DIR, `.cz-write-probe-${process.pid}-${Date.now()}`);
  try {
    writeFileSync(probe, 'ok', { mode: 0o600 });
  } catch (error: any) {
    throw new BackupConfigurationError(
      `Backup directory is not writable: ${BACKUP_DIR}: ${error.message}`,
    );
  } finally {
    try { if (existsSync(probe)) unlinkSync(probe); } catch { /* ignore */ }
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: any) {
    return error?.code === 'EPERM';
  }
}

export interface BackupLockFs {
  closeSync(fd: number): void;
  fsyncSync(fd: number): void;
  futimesSync(fd: number, atime: Date, mtime: Date): void;
  linkSync(existingPath: string, newPath: string): void;
  lstatSync(path: string): { isDirectory(): boolean };
  mkdirSync(path: string, options?: { mode?: number }): void;
  openSync(path: string, flags: string, mode?: number): number;
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(path: string): string[];
  writeSync(fd: number, data: string): number;
}

export interface BackupLockOptions {
  /** Test seam only; production uses the real Node.js filesystem operations. */
  fs?: Partial<BackupLockFs>;
}

const defaultLockFs: BackupLockFs = {
  closeSync: (fd) => closeSync(fd),
  fsyncSync: (fd) => fsyncSync(fd),
  futimesSync: (fd, atime, mtime) => futimesSync(fd, atime, mtime),
  linkSync: (existingPath, newPath) => linkSync(existingPath, newPath),
  lstatSync: (path) => lstatSync(path),
  mkdirSync: (path, options) => { mkdirSync(path, options); },
  openSync: (path, flags, mode) => (
    mode === undefined ? openSync(path, flags) : openSync(path, flags, mode)
  ),
  readFileSync: (path, encoding) => readFileSync(path, encoding),
  readdirSync: (path) => readdirSync(path),
  writeSync: (fd, data) => writeSync(fd, data),
};

function generationLabel(generation: number): string {
  return String(generation).padStart(LOCK_GENERATION_WIDTH, '0');
}

function lockFilePath(generation: number): string {
  return join(LOCK_STATE_DIR, `gen-${generationLabel(generation)}.lock`);
}

function releaseMarkerPath(generation: number): string {
  return join(LOCK_STATE_DIR, `gen-${generationLabel(generation)}.release`);
}

function parseLockPayload(raw: unknown, expectedGeneration: number): LockPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<LockPayload>;
  if (!Number.isInteger(candidate.pid) || (candidate.pid as number) <= 0) return null;
  if (typeof candidate.token !== 'string' || candidate.token.length === 0) return null;
  if (candidate.generation !== expectedGeneration) return null;
  if (typeof candidate.startedAt !== 'string') return null;
  if (candidate.processStartTime !== null && typeof candidate.processStartTime !== 'string') {
    return null;
  }
  return candidate as LockPayload;
}

function parseReleaseMarker(
  raw: unknown,
  expectedGeneration: number,
): LockReleaseMarker | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<LockReleaseMarker>;
  if (typeof candidate.token !== 'string' || candidate.token.length === 0) return null;
  if (candidate.generation !== expectedGeneration) return null;
  if (typeof candidate.releasedAt !== 'string') return null;
  return candidate as LockReleaseMarker;
}

function closeLockDescriptor(fs: BackupLockFs, fd: number, context: string): void {
  try {
    fs.closeSync(fd);
  } catch (error) {
    log.error(
      { err: error, fd, context },
      'Could not close a backup lock descriptor; the descriptor may remain open until process exit',
    );
  }
}

function ensureLockStateDirectory(fs: BackupLockFs): void {
  try {
    fs.lstatSync(LEGACY_LOCK_PATH);
    throw new BackupLockError(
      `Legacy backup lock file exists at ${LEGACY_LOCK_PATH}. This lock format is no longer used; ` +
        'confirm that no backup is running and recover manually before removing it.',
    );
  } catch (error) {
    if (error instanceof BackupLockError) throw error;
    if ((error as any)?.code !== 'ENOENT') {
      throw new BackupLockError(
        `Cannot inspect legacy backup lock ${LEGACY_LOCK_PATH}: ${(error as any)?.message ?? String(error)}`,
      );
    }
  }

  try {
    fs.mkdirSync(LOCK_STATE_DIR, { mode: 0o700 });
  } catch (error) {
    if ((error as any)?.code !== 'EEXIST') {
      throw new BackupLockError(
        `Cannot create backup lock state directory ${LOCK_STATE_DIR}: ${(error as any)?.message ?? String(error)}`,
      );
    }
  }

  let stat: { isDirectory(): boolean };
  try {
    stat = fs.lstatSync(LOCK_STATE_DIR);
  } catch (error) {
    throw new BackupLockError(
      `Cannot stat backup lock state directory ${LOCK_STATE_DIR}: ${(error as any)?.message ?? String(error)}`,
    );
  }
  if (!stat.isDirectory()) {
    throw new BackupLockError(
      `Backup lock state path must be a real directory: ${LOCK_STATE_DIR}`,
    );
  }
}

/**
 * Scans the persistent generation state. Older generations must already be
 * released; the highest generation determines whether a backup is active,
 * stale/manual-recovery, or cleanly released (next generation = max + 1).
 * No lock entry is deleted or overwritten here.
 */
function nextGenerationFromState(fs: BackupLockFs): number {
  let entries: string[];
  try {
    entries = fs.readdirSync(LOCK_STATE_DIR);
  } catch (error) {
    throw new BackupLockError(
      `Cannot inspect backup lock state directory ${LOCK_STATE_DIR}: ${(error as any)?.message ?? String(error)}`,
    );
  }

  const locks: Array<{ generation: number; path: string }> = [];
  for (const name of entries) {
    const match = /^gen-(\d{12})\.lock$/.exec(name);
    if (!match) continue;
    const generation = Number(match[1]);
    if (!Number.isSafeInteger(generation) || generation <= 0) continue;
    locks.push({ generation, path: join(LOCK_STATE_DIR, name) });
  }
  locks.sort((a, b) => a.generation - b.generation);
  if (locks.length === 0) return 1;

  for (let index = 0; index < locks.length; index += 1) {
    const { generation, path: lockPath } = locks[index];
    let rawPayload: unknown;
    try {
      rawPayload = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    } catch {
      throw new BackupLockError(
        `Backup lock is unreadable or invalid. Manual recovery required: ${lockPath}`,
      );
    }
    const payload = parseLockPayload(rawPayload, generation);
    if (!payload) {
      throw new BackupLockError(
        `Backup lock is unreadable or invalid. Manual recovery required: ${lockPath}`,
      );
    }

    const markerPath = releaseMarkerPath(generation);
    let markerRaw: string | null = null;
    try {
      markerRaw = fs.readFileSync(markerPath, 'utf8');
    } catch (error) {
      if ((error as any)?.code !== 'ENOENT') {
        throw new BackupLockError(
          `Backup lock release marker is unreadable. Manual recovery required: ${markerPath}`,
        );
      }
    }
    if (markerRaw !== null) {
      let markerParsed: unknown;
      try {
        markerParsed = JSON.parse(markerRaw);
      } catch {
        throw new BackupLockError(
          `Backup lock release marker is invalid. Manual recovery required: ${markerPath}`,
        );
      }
      const marker = parseReleaseMarker(markerParsed, generation);
      if (!marker) {
        throw new BackupLockError(
          `Backup lock release marker is invalid. Manual recovery required: ${markerPath}`,
        );
      }
      if (marker.token !== payload.token) {
        throw new BackupLockError(
          `Backup lock release marker does not match the lock token. Manual recovery required: ${markerPath}`,
        );
      }
      continue;
    }

    if (index !== locks.length - 1) {
      throw new BackupLockError(
        `Unreleased backup lock generation ${generation} exists with a newer generation. ` +
          `Manual recovery required: ${lockPath}`,
      );
    }

    if (isProcessAlive(payload.pid)) {
      const currentStart = readProcessStartTime(payload.pid);
      const reused = Boolean(
        payload.processStartTime && currentStart && payload.processStartTime !== currentStart,
      );
      throw new BackupLockError(
        reused
          ? `Backup lock belongs to a dead process whose PID was reused. Manual recovery required: ${lockPath}`
          : `Another backup is already running (pid ${payload.pid}). ` +
            `If this is incorrect, manual recovery is required: ${lockPath}`,
      );
    }

    throw new BackupLockError(
      `Stale backup lock from dead pid ${payload.pid}. Automatic removal is disabled. ` +
        `Verify that no backup is running, then remove: ${lockPath}`,
    );
  }

  return locks[locks.length - 1].generation + 1;
}

/** Linux-only PID-reuse detection; returns null when /proc is unavailable. */
function readProcessStartTime(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const closing = stat.lastIndexOf(')');
    if (closing < 0) return null;
    const fields = stat.slice(closing + 2).trim().split(/\s+/);
    return fields[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * Exclusive lock with append-only generation state and heartbeat.
 *
 * Ownership protocol (no lock-protocol pathname deletion):
 * - State lives in a persistent directory. Each acquisition creates the next
 *   immutable generation entry via an atomic hard link from a fully written
 *   candidate file (linkSync fails atomically with EEXIST on a concurrent win).
 * - Ownership is the (generation path, random token) pair in the lock payload;
 *   inode/device identity and token checks never authorize an unlink.
 * - Release only creates a generation-specific release marker containing the
 *   owner token (open 'wx' + write + fsync). It never unlinks or renames any
 *   lock entry, so a replacement lock can never be deleted by this process.
 * - Acquisition treats a generation as released only when the release marker
 *   exists, is valid, and its token matches the lock payload token. A marker
 *   left by an old owner can therefore never release a replacement lock with
 *   a different token.
 * - Stale locks are NEVER deleted automatically. If the owner PID is dead (or
 *   reused), the job fails closed with an explicit manual-recovery message.
 * - Candidate, lock, and release entries are intentionally retained. Their
 *   metadata is small and bounded per backup; no unsafe cleanup is performed.
 * - The descriptor stays open for the backup lifetime; heartbeat updates the
 *   lock inode via futimesSync(fd). Write/fsync failures occur on the candidate
 *   before any generation entry exists, so they cannot mutate or delete a
 *   concurrent lock.
 */
export function acquireBackupLock(options: BackupLockOptions = {}): BackupLockHandle {
  const fs: BackupLockFs = { ...defaultLockFs, ...(options.fs ?? {}) };
  ensureLockStateDirectory(fs);
  const generation = nextGenerationFromState(fs);
  const token = randomBytes(LOCK_TOKEN_BYTES).toString('hex');
  const payload: LockPayload = {
    version: 2,
    generation,
    pid: process.pid,
    token,
    startedAt: new Date().toISOString(),
    processStartTime: readProcessStartTime(process.pid),
  };

  const candidatePath = join(LOCK_STATE_DIR, `.candidate-${token}`);
  let fd: number;
  try {
    fd = fs.openSync(candidatePath, 'wx', 0o600);
  } catch (error: any) {
    throw new BackupLockError(
      `Cannot create backup lock candidate ${candidatePath}: ${error?.message ?? String(error)}`,
    );
  }
  try {
    fs.writeSync(fd, JSON.stringify(payload));
    fs.fsyncSync(fd);
  } catch (error) {
    closeLockDescriptor(fs, fd, 'candidate write failure');
    throw error;
  }

  const ownedPath = lockFilePath(generation);
  try {
    // Atomic exclusive publication: linkSync fails with EEXIST if another
    // process already created this generation.
    fs.linkSync(candidatePath, ownedPath);
  } catch (error: any) {
    closeLockDescriptor(fs, fd, 'concurrent acquisition race');
    if (error?.code === 'EEXIST') {
      throw new BackupLockError(
        `Another backup acquired the lock concurrently. If this is incorrect, ` +
          `manual recovery is required: ${ownedPath}`,
      );
    }
    throw new BackupLockError(
      `Cannot create backup lock ${ownedPath}: ${error?.message ?? String(error)}`,
    );
  }
  const lostCallbacks = new Set<() => void>();
  let lost = false;
  let state: 'active' | 'released' | 'abandoned' = 'active';
  let descriptorClosed = false;

  const closeDescriptor = (): void => {
    if (descriptorClosed) return;
    descriptorClosed = true;
    closeLockDescriptor(fs, fd, 'lock handle');
  };

  const verifyOwnership = (): boolean => {
    try {
      const raw = JSON.parse(fs.readFileSync(ownedPath, 'utf8')) as unknown;
      const current = parseLockPayload(raw, generation);
      return current !== null && current.token === token;
    } catch {
      return false;
    }
  };

  const markLost = (): void => {
    if (lost) return;
    lost = true;
    for (const callback of lostCallbacks) {
      try { callback(); } catch { /* ignore */ }
    }
  };

  const heartbeat = setInterval(() => {
    if (state !== 'active' || lost) return;
    if (!verifyOwnership()) {
      markLost();
      return;
    }
    try {
      const now = new Date();
      fs.futimesSync(fd, now, now);
    } catch {
      markLost();
    }
  }, LOCK_HEARTBEAT_MS);

  return {
    isOwned(): boolean {
      if (state !== 'active' || lost) return false;
      if (!verifyOwnership()) {
        markLost();
        return false;
      }
      return true;
    },
    onLost(callback: () => void): () => void {
      lostCallbacks.add(callback);
      return () => { lostCallbacks.delete(callback); };
    },
    abandon(): void {
      clearInterval(heartbeat);
      if (state !== 'active') return;
      state = 'abandoned';
      closeDescriptor();
      log.error(
        { lock: ownedPath },
        'Backup lock deliberately preserved for manual recovery; remove it only after confirming that no backup process is still writing',
      );
    },
    release(): void {
      clearInterval(heartbeat);
      if (state !== 'active') return;
      const markerPath = releaseMarkerPath(generation);
      try {
        if (!verifyOwnership()) {
          log.error(
            { lock: ownedPath },
            'Backup lock ownership changed; leaving lock for manual recovery',
          );
          state = 'abandoned';
          return;
        }

        // Build and fsync the release marker in a candidate file, then publish
        // it atomically with linkSync. A failed write/fsync never exposes a
        // partial/invalid marker at the canonical release path.
        const markerCandidatePath = join(LOCK_STATE_DIR, `.release-candidate-${token}`);
        let markerFd: number;
        try {
          markerFd = fs.openSync(markerCandidatePath, 'wx', 0o600);
        } catch (error: any) {
          log.error(
            { err: error, lock: ownedPath, marker: markerPath },
            'Could not create backup lock release marker candidate; lock remains unreleased for manual recovery',
          );
          state = 'abandoned';
          return;
        }
        try {
          const marker: LockReleaseMarker = {
            version: 2,
            generation,
            token,
            releasedAt: new Date().toISOString(),
          };
          fs.writeSync(markerFd, JSON.stringify(marker));
          fs.fsyncSync(markerFd);
        } catch (error) {
          log.error(
            { err: error, lock: ownedPath, marker: markerPath },
            'Could not persist backup lock release marker; lock remains unreleased for manual recovery',
          );
          state = 'abandoned';
          return;
        } finally {
          closeLockDescriptor(fs, markerFd, 'release marker candidate');
        }

        try {
          fs.linkSync(markerCandidatePath, markerPath);
          state = 'released';
        } catch (error: any) {
          if (error?.code === 'EEXIST') {
            let existingRaw: unknown = null;
            try {
              existingRaw = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
            } catch {
              existingRaw = null;
            }
            const existing = parseReleaseMarker(existingRaw, generation);
            if (existing && existing.token === token) {
              // Repeated release of the same lock generation is idempotent.
              state = 'released';
              return;
            }
            log.error(
              { lock: ownedPath, marker: markerPath },
              'Existing release marker does not belong to this lock; leaving lock unreleased for manual recovery',
            );
            state = 'abandoned';
            return;
          }
          log.error(
            { err: error, lock: ownedPath, marker: markerPath },
            'Could not publish backup lock release marker; lock remains unreleased for manual recovery',
          );
          state = 'abandoned';
        }
      } catch (error) {
        log.error(
          { err: error, lock: ownedPath },
          'Failed to release backup lock; leaving it for manual recovery',
        );
        state = 'abandoned';
      } finally {
        closeDescriptor();
      }
    },
  };
}

/**
 * Temporary files (`*.tmp-*`) inside BACKUP_DIR may be deliberate recovery
 * artifacts preserved after unsafe child/stream cleanup. They are NEVER
 * deleted automatically by this service; this scan only reports them so an
 * operator can inspect/recover them manually.
 *
 * Manual recovery: confirm that no mysqldump process is still writing, copy
 * the artefact if it is needed, then remove it and the preserved lock by hand.
 */
export function reportPreservedTemporaryFiles(dir: string = BACKUP_DIR): string[] {
  const preserved: string[] = [];
  try {
    for (const file of readdirSync(dir)) {
      if (file.includes('.tmp-')) preserved.push(join(dir, file));
    }
  } catch {
    return preserved;
  }

  if (preserved.length > 0) {
    log.error(
      { files: preserved },
      'Preserved temporary backup artifacts found. They are NOT deleted automatically: inspect/recover them manually, then remove them only after confirming that no mysqldump process is still writing',
    );
  }
  return preserved;
}

/**
 * Waits for the real child `close` event. `isClosed` must be fed by a
 * persistent `close` listener registered at spawn time. `exitCode`,
 * `signalCode` and `destroyed` are never treated as proof of closure.
 * The flag is re-checked after listener registration to close the race where
 * `close` is emitted between the first check and `once()`.
 */
export function awaitChildClose(
  child: Pick<ChildProcess, 'once' | 'removeListener'>,
  isClosed: () => boolean,
  timeoutMs: number,
): Promise<boolean> {
  if (isClosed()) return Promise.resolve(true);
  return new Promise((resolvePromise) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    function finish(closed: boolean): void {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      child.removeListener('close', onClose);
      resolvePromise(closed);
    }

    function onClose(): void {
      finish(true);
    }

    timer = setTimeout(() => finish(false), timeoutMs);
    child.once('close', onClose);
    if (isClosed()) finish(true);
  });
}

/**
 * Destroys a stream and waits for its real `close` event. `error` and
 * `destroyed` are not closure; only `closed === true` (set when `close` fires)
 * or the `close` event itself count.
 */
export function awaitStreamClose(stream: any, timeoutMs: number): Promise<boolean> {
  if (!stream) return Promise.resolve(true);
  if (stream.closed === true) return Promise.resolve(true);
  return new Promise((resolvePromise) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    function finish(closed: boolean): void {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      stream.removeListener('close', onClose);
      resolvePromise(closed);
    }

    function onClose(): void {
      finish(true);
    }

    // An 'error' event is not proof of closure; keep a listener so a late
    // error cannot crash the process, then wait for 'close' or the timeout.
    stream.on('error', () => undefined);
    stream.once('close', onClose);
    timer = setTimeout(() => finish(false), timeoutMs);
    try {
      if (stream.destroyed !== true) stream.destroy();
    } catch {
      finish(false);
      return;
    }
    if (stream.closed === true) finish(true);
  });
}

/**
 * Cleanup may only proceed when every writer is provably closed. If closure
 * is unconfirmed, the temporary file and the lock must be preserved.
 */
export function shouldPreserveArtifacts(childClosed: boolean, streamsClosed: boolean): boolean {
  return !childClosed || !streamsClosed;
}

/**
 * Streaming size ceiling. Counts the bytes written to the final artifact
 * (header + ciphertext + tag) and aborts the pipeline as soon as the
 * configured maximum is exceeded.
 */
export function createBackupSizeLimiter(maxBytes: number, initialBytes = 0): Transform {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new BackupConfigurationError(`Invalid BACKUP_MAX_BYTES value: ${maxBytes}`);
  }
  if (!Number.isSafeInteger(initialBytes) || initialBytes < 0) {
    throw new BackupConfigurationError(`Invalid initial backup size: ${initialBytes}`);
  }

  let total = initialBytes;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > maxBytes) {
        callback(new BackupSizeLimitError(
          `Backup exceeds BACKUP_MAX_BYTES (${maxBytes} bytes); mysqldump output aborted`,
        ));
        return;
      }
      callback(null, chunk);
    },
  });
}

export function buildDumpArgs(
  db: BackupIdentity,
  tlsCliArgs: string[] = [],
  optionFilePath?: string,
): string[] {
  return [
    // MySQL/MariaDB require --defaults-extra-file to be the FIRST argument.
    ...(optionFilePath ? [`--defaults-extra-file=${optionFilePath}`] : []),
    '--single-transaction',
    '--routines',
    '--triggers',
    '--events',
    ...tlsCliArgs,
    `--host=${db.host}`,
    `--port=${db.port}`,
    `--user=${db.user}`,
    db.database,
  ];
}

interface DumpStreamOutcome {
  credentialCleanup: 'not-created' | 'removed' | 'retained' | 'preserved';
}

async function streamDumpToFile(
  tmpPath: string,
  db: BackupIdentity,
  tlsCliArgs: string[],
  key: Buffer,
  lock: BackupLockHandle,
  maxBackupBytes: number,
): Promise<DumpStreamOutcome> {
  const nonce = randomBytes(GCM_NONCE_BYTES);
  const header = Buffer.concat([GCM_MAGIC, nonce]);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);

  if (!lock.isOwned()) {
    throw new BackupLockError('Backup lock ownership lost before the dump started');
  }

  let child: ChildProcess | null = null;
  const outcome: DumpStreamOutcome = { credentialCleanup: 'not-created' };
  // CZ-035-B (G4-03): the credential file may be removed only after the child
  // is CONFIRMED closed. It starts true because no child exists yet.
  let credentials: DumpCredentialFile | null = null;
  let credentialsSafeToRemove = true;
  let gzip: ReturnType<typeof createGzip> | null = null;
  let out: ReturnType<typeof createWriteStream> | null = null;
  let closed = false;
  let removeLostListener: (() => void) | null = null;

  try {
    writeFileSync(tmpPath, header, { mode: 0o600 });

    // CZ-035-B (G4-03): the password goes through a 0600 option file, never
    // MYSQL_PWD, and the child receives only the explicit non-secret allowlist
    // instead of the backend process environment.
    if (db.password) {
      credentials = createDumpOptionFile(db.password);
      // Pessimistic until cleanup is confirmed; an early throw keeps this.
      outcome.credentialCleanup = 'retained';
    }

    child = spawn('mysqldump', buildDumpArgs(db, tlsCliArgs, credentials?.path), {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildDumpChildEnv(),
    });

    const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolvePromise, reject) => {
        child!.once('error', reject);
        child!.once('close', (code, signal) => {
          closed = true;
          resolvePromise({ code, signal });
        });
      },
    );
    // Avoid unhandled rejection if the pipeline fails before Promise.all runs.
    exitPromise.catch(() => { /* handled below */ });

    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 16384) stderr += chunk.toString();
    });

    removeLostListener = lock.onLost(() => {
      if (child && !closed) {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
    });

    gzip = createGzip();
    out = createWriteStream(tmpPath, { flags: 'a', mode: 0o600 });
    const limiter = createBackupSizeLimiter(
      maxBackupBytes,
      GCM_MAGIC.length + GCM_NONCE_BYTES + GCM_TAG_BYTES,
    );

    const streams: any[] = [child.stdout!, gzip, cipher, limiter, out];
    const [exit] = await Promise.all([exitPromise, pipeline(streams)]);

    if (exit.code !== 0 || exit.signal) {
      throw new Error(
        `mysqldump failed (code=${exit.code ?? 'null'}, signal=${exit.signal ?? 'none'}): ${stderr.trim()}`,
      );
    }

    // The tag is only valid after the cipher finalizes (pipeline resolved).
    const tag = cipher.getAuthTag();
    if (tag.length !== GCM_TAG_BYTES) {
      throw new Error(`Unexpected GCM authentication tag length: ${tag.length}`);
    }
    appendFileSync(tmpPath, tag);

    return outcome;
  } catch (error) {
    let childClosed = child === null || closed;
    if (child !== null && !closed) {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      childClosed = await awaitChildClose(child, () => closed, CHILD_CLOSE_TIMEOUT_MS);
      if (!childClosed) {
        log.error({ pid: child.pid }, 'mysqldump child did not close within the timeout');
      }
    }

    // CZ-035-B (G4-03): the credential file may still be needed by a live child.
    credentialsSafeToRemove = childClosed;

    const closedResults = await Promise.all([
      awaitStreamClose(out, STREAM_CLOSE_TIMEOUT_MS),
      awaitStreamClose(gzip, STREAM_CLOSE_TIMEOUT_MS),
      awaitStreamClose(cipher, STREAM_CLOSE_TIMEOUT_MS),
      awaitStreamClose(child?.stdout ?? null, STREAM_CLOSE_TIMEOUT_MS),
    ]);
    const streamsClosed = closedResults.every(Boolean);

    if (shouldPreserveArtifacts(childClosed, streamsClosed)) {
      if (!credentialsSafeToRemove && credentials) {
        // Path only. The directory is 0700 and client.cnf is 0600; its content
        // is never read, logged or returned.
        log.error(
          {
            event: 'backup.credential_directory_preserved',
            credentialDirectory: credentials.directory,
            childPid: child?.pid ?? null,
          },
          'mysqldump closure was not confirmed; the protected credential directory was preserved. ' +
            'After confirming that no mysqldump process is still running, remove that directory manually',
        );
      }

      throw new BackupCleanupUnsafeError(
        'Backup cleanup is unsafe ' +
          `(mysqldump closed=${childClosed}, streams closed=${streamsClosed}). ` +
          `The temporary file and the lock were preserved for manual recovery: ${tmpPath}` +
          (!credentialsSafeToRemove && credentials
            ? `. The protected credential directory was also preserved: ${credentials.directory}`
            : ''),
        tmpPath,
        { cause: error },
      );
    }

    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch (cleanupError) {
      log.warn({ err: cleanupError, tmpPath }, 'Could not remove the temporary backup file');
    }
    throw error;
  } finally {
    if (removeLostListener) removeLostListener();

    if (credentials) {
      if (!credentialsSafeToRemove) {
        // BackupCleanupUnsafeError path: the child may still need the file.
        outcome.credentialCleanup = 'preserved';
      } else {
        const cleanup = credentials.cleanup();
        if (cleanup.ok) {
          outcome.credentialCleanup = 'removed';
        } else {
          // Never fail the backup because of this. The artifact may already be
          // valid; the 0700 directory is the only residual. Safe metadata only.
          outcome.credentialCleanup = 'retained';
          log.error(
            {
              event: 'backup.credential_cleanup_failed',
              credentialDirectory: credentials.directory,
              errorCode: cleanup.errorCode ?? null,
              errorName: cleanup.errorName ?? null,
            },
            'The mysqldump credential directory could not be confirmed removed. ' +
              'The backup artifact is unaffected; the directory is 0700 and the option file 0600. ' +
              'Remove it manually only after confirming that no mysqldump process is running',
          );
        }
      }
    }
  }
}

/** Dynamic part size keeps the 10,000-part limit up to the 5 TiB object limit. */
export function computeS3PartSize(size: number): number {
  if (!Number.isFinite(size) || size <= 0) {
    throw new BackupConfigurationError('Invalid backup size for S3 upload');
  }
  if (size > S3_MAX_OBJECT) {
    throw new BackupConfigurationError('Backup exceeds the 5 TiB S3 object limit');
  }

  if (size <= S3_BASE_PART) return S3_BASE_PART;

  const neededBytes = Math.ceil(size / S3_MAX_PARTS);
  const neededMiB = Math.ceil(neededBytes / (1024 * 1024));
  const partSize = Math.max(S3_BASE_PART, neededMiB * 1024 * 1024);

  if (partSize > S3_MAX_PART) {
    throw new BackupConfigurationError('Backup requires S3 parts larger than 5 GiB');
  }
  if (Math.ceil(size / partSize) > S3_MAX_PARTS) {
    throw new BackupConfigurationError('Backup exceeds the 10,000-part S3 limit');
  }
  if (partSize < S3_MIN_PART) {
    throw new BackupConfigurationError('S3 part size is below the 5 MiB minimum');
  }
  return partSize;
}

async function uploadToS3(s3Config: S3Config, filepath: string, filename: string): Promise<void> {
  const {
    S3Client,
    CreateMultipartUploadCommand,
    UploadPartCommand,
    CompleteMultipartUploadCommand,
    AbortMultipartUploadCommand,
  } = await import('@aws-sdk/client-s3');

  const s3 = new S3Client({
    region: s3Config.region,
    endpoint: s3Config.endpoint,
    credentials: {
      accessKeyId: s3Config.accessKeyId,
      secretAccessKey: s3Config.secretAccessKey,
    },
    forcePathStyle: true,
  });

  const key = `backups/${filename}`;
  const size = statSync(filepath).size;
  const partSize = computeS3PartSize(size);

  const created = await s3.send(new CreateMultipartUploadCommand({
    Bucket: s3Config.bucket,
    Key: key,
  }));
  const uploadId = created.UploadId;
  if (!uploadId) throw new S3UploadError('S3 did not return an UploadId');

  const parts: { ETag: string; PartNumber: number }[] = [];
  try {
    let partNumber = 1;
    for (let start = 0; start < size; start += partSize) {
      const end = Math.min(start + partSize, size);
      const result = await s3.send(new UploadPartCommand({
        Bucket: s3Config.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
        Body: createReadStream(filepath, { start, end: end - 1 }),
        ContentLength: end - start,
      }));
      if (!result.ETag) throw new S3UploadError(`S3 part ${partNumber} returned no ETag`);
      parts.push({ ETag: result.ETag, PartNumber: partNumber });
      partNumber += 1;
    }

    if (parts.length > S3_MAX_PARTS) throw new S3UploadError('S3 multipart exceeded 10,000 parts');

    await s3.send(new CompleteMultipartUploadCommand({
      Bucket: s3Config.bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts },
    }));
    log.info({ bucket: s3Config.bucket, key, parts: parts.length, partSize }, 'Backup uploaded to S3/R2');
  } catch (error) {
    await s3.send(new AbortMultipartUploadCommand({
      Bucket: s3Config.bucket,
      Key: key,
      UploadId: uploadId,
    })).catch((abortError) => log.error({ err: abortError }, 'Failed to abort multipart upload'));
    throw error;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

const TRANSIENT_S3_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'TimeoutError',
  'RequestTimeout',
  'RequestTimeoutException',
  'ThrottlingException',
  'TooManyRequestsException',
  'SlowDown',
  'InternalError',
  'ServiceUnavailable',
]);

/**
 * Configuration/authorization errors are permanent: they must not be retried.
 * Only network failures, throttling and 5xx responses are retried.
 */
export function isTransientS3Error(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    name?: unknown;
    statusCode?: unknown;
    $retryable?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  if (error instanceof BackupConfigurationError || error instanceof S3ConfigError) return false;

  const code = typeof candidate.code === 'string'
    ? candidate.code
    : typeof candidate.name === 'string'
      ? candidate.name
      : '';
  if (TRANSIENT_S3_CODES.has(code)) return true;

  const status = candidate.$metadata?.httpStatusCode ?? candidate.statusCode;
  if (typeof status === 'number' && (status === 429 || status >= 500)) return true;

  if (candidate.$retryable === true || candidate.$retryable === 'true') return true;
  return false;
}

/** Bounded transient retry for a single object; never retries the whole backup job. */
async function uploadWithRetry(s3Config: S3Config, filepath: string, filename: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= S3_MAX_ATTEMPTS; attempt += 1) {
    try {
      await uploadToS3(s3Config, filepath, filename);
      return;
    } catch (error) {
      lastError = error;
      if (!isTransientS3Error(error)) throw error;
      if (attempt < S3_MAX_ATTEMPTS) await sleep(attempt * 1000);
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new S3UploadError('S3 upload failed');
}

export interface S3ArtifactUploadOptions {
  s3Config: S3Config;
  finalPath: string;
  filename: string;
  sidecarPath: string | null;
  s3Required: boolean;
  /** Injected for tests; production passes `uploadWithRetry`. */
  upload?: (s3Config: S3Config, filepath: string, filename: string) => Promise<void>;
}

export interface S3ArtifactUploadOutcome {
  s3: 'succeeded' | 'partial' | 'failed';
  s3Error?: string;
}

/**
 * Upload the encrypted artifact and, when present, its SHA-256 sidecar.
 *
 * Status is never overstated: if the artifact uploads but the sidecar upload
 * fails the outcome is `partial`. A failure to upload the artifact is
 * `failed`; the caller decides whether `S3_REQUIRED=1` must abort the job.
 * Artifact-upload failures are returned (not thrown) so the caller can run
 * retention/cleanup first. The only thrown error is the sidecar failure when
 * `S3_REQUIRED=1`, which must fail the job.
 */
export async function uploadArtifactsToS3(
  options: S3ArtifactUploadOptions,
): Promise<S3ArtifactUploadOutcome> {
  const {
    s3Config,
    finalPath,
    filename,
    sidecarPath,
    s3Required,
    upload = uploadWithRetry,
  } = options;

  try {
    await upload(s3Config, finalPath, filename);
  } catch (error) {
    return {
      s3: 'failed',
      s3Error: error instanceof Error ? error.message : String(error),
    };
  }

  if (!sidecarPath) return { s3: 'succeeded' };

  try {
    await upload(s3Config, sidecarPath, `${filename}.sha256`);
    return { s3: 'succeeded' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (s3Required) {
      throw new S3UploadError(`Sidecar upload failed and S3_REQUIRED=1: ${message}`);
    }
    return { s3: 'partial', s3Error: message };
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(filePath), new Writable({
    write(chunk, _encoding, callback) {
      hash.update(chunk);
      callback();
    },
  }));
  return hash.digest('hex');
}

export interface ArtifactSidecarResult {
  sha256: string | null;
  sidecarPath: string | null;
  integrity: 'ok' | 'degraded';
}

/**
 * Hash the finalized artifact and write its mode-0600 SHA-256 sidecar.
 *
 * The artifact is never removed here. When `requireSidecar` is false a sidecar
 * failure yields `integrity: 'degraded'` so callers cannot mistake it for full
 * integrity; when true the failure is raised after the artifact was finalized.
 */
export async function writeArtifactSidecar(
  finalPath: string,
  requireSidecar: boolean,
): Promise<ArtifactSidecarResult> {
  try {
    const sha256 = await sha256File(finalPath);
    const sidecarPath = `${finalPath}.sha256`;
    writeFileSync(sidecarPath, `${sha256}  ${basename(finalPath)}\n`, { mode: 0o600 });
    fsyncFile(sidecarPath);
    return { sha256, sidecarPath, integrity: 'ok' };
  } catch (error) {
    log.error({ err: error }, 'Backup saved but the SHA-256 sidecar could not be written');
    if (requireSidecar) {
      // The finalized encrypted artifact is deliberately preserved: a sidecar
      // failure must never destroy a valid backup.
      throw new BackupConfigurationError(
        'BACKUP_REQUIRE_SIDECAR=1 but the SHA-256 sidecar could not be written: ' +
          (error instanceof Error ? error.message : String(error)),
      );
    }
    return { sha256: null, sidecarPath: null, integrity: 'degraded' };
  }
}

function fsyncFile(filePath: string): void {
  // 'r+' (not 'r'): Windows requires a writable handle for FlushFileBuffers.
  const fd = openSync(filePath, 'r+');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function fsyncDirectory(dir: string): void {
  if (process.platform === 'win32') return;
  let fd: number | null = null;
  try {
    fd = openSync(dir, 'r');
    fsyncSync(fd);
  } catch (error) {
    log.warn({ err: error, dir }, 'Directory fsync is not supported here');
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
  }
}

interface BackupFileEntry {
  name: string;
  path: string;
  mtimeMs: number;
}

/**
 * Lists regular GCM backup candidates directly inside BACKUP_DIR. Listing uses
 * name, entry type and mtime only: contents are NOT decrypted or authenticated
 * here, so each entry is a candidate, not a cryptographically validated backup.
 * Legacy CBC/plaintext files, subdirectories, symlinks and anything outside
 * the directory are never candidates for deletion.
 */
function listGcmBackupFiles(): BackupFileEntry[] {
  const entries = readdirSync(BACKUP_DIR, { withFileTypes: true });
  const files: BackupFileEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (basename(entry.name) !== entry.name) continue;
    if (!entry.name.startsWith('courtzon_') || !entry.name.endsWith(BACKUP_EXTENSION)) continue;

    const path = join(BACKUP_DIR, entry.name);
    try {
      const stats = lstatSync(path);
      if (!stats.isFile()) continue;
      files.push({ name: entry.name, path, mtimeMs: stats.mtimeMs });
    } catch {
      /* vanished between readdir and lstat: leave it alone */
    }
  }

  return files.sort((a, b) => {
    const delta = b.mtimeMs - a.mtimeMs;
    return delta !== 0 ? delta : b.name.localeCompare(a.name);
  });
}

function assertLockOwnedForDeletion(lock: BackupLockHandle, target: string): void {
  if (!lock.isOwned()) {
    throw new BackupLockError(`Refusing to delete ${target}: backup lock ownership was lost`);
  }
}

export interface RetentionFileOperations {
  /** Test seam only; production always uses fs.unlinkSync. */
  unlink(filePath: string): void;
}

const defaultRetentionFileOperations: RetentionFileOperations = {
  unlink: (filePath) => unlinkSync(filePath),
};

function unlinkForRetention(
  lock: BackupLockHandle,
  filePath: string,
  kind: 'sidecar' | 'backup',
  operations: RetentionFileOperations,
): void {
  // Ownership is checked immediately before every unlink.
  assertLockOwnedForDeletion(lock, filePath);
  try {
    operations.unlink(filePath);
  } catch (error: any) {
    if (error?.code === 'ENOENT') return;
    throw new BackupRetentionError(
      `Failed to prune ${kind} ${filePath}: ${error?.message ?? String(error)}`,
      { cause: error },
    );
  }
}

/**
 * Deletes the sidecar first so a failure leaves the backup file untouched. If
 * the backup file cannot be deleted after its sidecar was already pruned, the
 * partial result is reported explicitly. Lock ownership is checked before
 * every unlink.
 */
function pruneBackupCandidate(
  lock: BackupLockHandle,
  file: BackupFileEntry,
  operations: RetentionFileOperations,
): void {
  const sidecarPath = `${file.path}.sha256`;

  try {
    unlinkForRetention(lock, sidecarPath, 'sidecar', operations);
  } catch (error) {
    if (error instanceof BackupRetentionError) {
      throw new BackupRetentionError(
        `${error.message}. The corresponding backup file was preserved: ${file.path}`,
        { cause: error },
      );
    }
    throw error;
  }

  try {
    unlinkForRetention(lock, file.path, 'backup', operations);
  } catch (error) {
    if (error instanceof BackupRetentionError) {
      throw new BackupRetentionError(
        `Sidecar ${sidecarPath} was pruned, but the backup file remains on disk ` +
          `(${file.path}): ${error.message}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Retention: keep the newest eligible candidate and the newest N GCM backup
 * candidates, optionally sparing anything younger than D days.
 *
 * Eligibility is name/type/mtime based only; retention never decrypts or
 * authenticates backup contents. The newest eligible candidate is always
 * preserved. Sidecars are removed before their backup file, lock ownership is
 * checked before every unlink, and failures are surfaced - never silently
 * reported as success. Legacy CBC/plaintext files are never touched.
 *
 * Known limitation (deliberate): "newest" is an mtime ordering, NOT proof that
 * the artifact decrypts or authenticates. A corrupt newest artifact does not
 * prevent older copies from being pruned once they fall outside the count/day
 * window, because verifying every candidate would require decrypting it under
 * the backup lock. Integrity-aware pruning is a larger redesign and is NOT
 * implemented here; operators must monitor backup age/size and run restore
 * drills rather than rely on retention as a validity check.
 */
export async function pruneOldBackups(
  lock: BackupLockHandle,
  retention: RetentionSettings,
  operations: RetentionFileOperations = defaultRetentionFileOperations,
): Promise<{ pruned: number }> {
  let files: BackupFileEntry[];
  try {
    files = listGcmBackupFiles();
  } catch (error: any) {
    throw new BackupRetentionError(
      `Cannot list backups in ${BACKUP_DIR}: ${error?.message ?? String(error)}`,
      { cause: error },
    );
  }

  if (files.length === 0) return { pruned: 0 };

  const keep = new Set(files.slice(0, retention.count).map((file) => file.name));
  const cutoff = retention.days > 0
    ? Date.now() - retention.days * 24 * 60 * 60 * 1000
    : null;
  let pruned = 0;

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    // The newest eligible candidate (by mtime) is always preserved. This is a
    // retention-safety decision, not a cryptographic validation of the file.
    if (index === 0) continue;
    if (keep.has(file.name)) continue;
    if (cutoff !== null && file.mtimeMs >= cutoff) continue;

    pruneBackupCandidate(lock, file, operations);
    pruned += 1;
    log.info(
      { file: file.name, sidecar: `${file.name}.sha256` },
      'Pruned old GCM backup sidecar and backup file',
    );
  }

  return { pruned };
}

export async function pruneIfOwned(
  lock: BackupLockHandle,
  retention: RetentionSettings,
): Promise<{ pruned: number }> {
  if (!lock.isOwned()) {
    throw new BackupLockError('Refusing to prune: backup lock ownership was lost');
  }
  return pruneOldBackups(lock, retention);
}

/** Retention is best-effort only when the job is already failing. */
async function pruneAfterFailure(lock: BackupLockHandle, retention: RetentionSettings): Promise<void> {
  try {
    await pruneIfOwned(lock, retention);
  } catch (error) {
    log.error({ err: error }, 'Retention pruning also failed after the primary backup failure');
  }
}

async function performBackup(): Promise<BackupResult> {
  const key = getEncryptionKey();
  const retention = parseRetentionSettings(process.env);
  const maxBackupBytes = parseMaxBackupBytes(process.env);
  const s3Required = parseS3Required(process.env.S3_REQUIRED);
  const requireSidecar = parseRequireSidecar(process.env.BACKUP_REQUIRE_SIDECAR);
  const db = getBackupIdentity();
  const tls = resolveBackupTlsPolicy(process.env);
  for (const warning of tls.warnings) log.warn(warning);
  log.info(
    { mode: tls.mode, environment: tls.environment },
    `Dump client TLS policy: ${describeBackupTlsPolicy(tls)}`,
  );

  assertBackupDirectoryReady();

  const lock = acquireBackupLock();
  let tmpPath = '';
  let preserveArtifacts = false;

  try {
    reportPreservedTemporaryFiles();

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const suffix = randomBytes(3).toString('hex');
    const filename = `courtzon_${timestamp}_${suffix}${BACKUP_EXTENSION}`;
    const finalPath = join(BACKUP_DIR, filename);
    tmpPath = `${finalPath}.tmp-${process.pid}-${Date.now()}`;

    log.info({ database: db.database, dir: BACKUP_DIR }, 'Starting encrypted database backup');

    const dumpOutcome = await streamDumpToFile(
      tmpPath,
      db,
      tls.cliArgs,
      key,
      lock,
      maxBackupBytes,
    );

    if (!lock.isOwned()) {
      throw new BackupLockError(
        'Backup lock ownership lost before finalization; aborting to avoid concurrent backups',
      );
    }

    const writtenBytes = statSync(tmpPath).size;
    if (writtenBytes <= GCM_MAGIC.length + GCM_NONCE_BYTES + GCM_TAG_BYTES) {
      throw new Error(`Backup stream produced an empty payload (${writtenBytes} bytes)`);
    }
    if (writtenBytes > maxBackupBytes) {
      throw new BackupSizeLimitError(
        `Backup exceeds BACKUP_MAX_BYTES (${maxBackupBytes} bytes): ${writtenBytes} bytes written`,
      );
    }

    fsyncFile(tmpPath);

    if (!lock.isOwned()) {
      throw new BackupLockError(
        'Backup lock ownership lost before rename; aborting to avoid concurrent backups',
      );
    }

    renameSync(tmpPath, finalPath);
    tmpPath = '';
    fsyncDirectory(BACKUP_DIR);

    const sidecar = await writeArtifactSidecar(finalPath, requireSidecar);
    const localSha256 = sidecar.sha256;
    const sidecarPath = sidecar.sidecarPath;
    const integrity = sidecar.integrity;

    const result: BackupResult = {
      localPath: finalPath,
      localSha256,
      sidecarPath,
      integrity,
      s3: 'skipped',
      credentialCleanup: dumpOutcome.credentialCleanup,
    };
    log.info(
      { path: finalPath, sha256: localSha256, integrity },
      'Encrypted backup created locally',
    );

    let s3Config: S3Config | null;
    try {
      s3Config = parseS3Config(process.env);
    } catch (error) {
      await pruneAfterFailure(lock, retention);
      throw error;
    }

    if (!s3Config) {
      if (s3Required) {
        await pruneAfterFailure(lock, retention);
        throw new S3ConfigError('S3_REQUIRED=1 but no S3 configuration is present');
      }
      log.info('S3 upload skipped — no S3 configuration');
    } else {
      let outcome: S3ArtifactUploadOutcome;
      try {
        outcome = await uploadArtifactsToS3({
          s3Config,
          finalPath,
          filename,
          sidecarPath,
          s3Required,
        });
      } catch (error) {
        // Only thrown for a required sidecar upload failure.
        result.s3 = 'partial';
        result.s3Error = error instanceof Error ? error.message : String(error);
        await pruneAfterFailure(lock, retention);
        throw error;
      }

      result.s3 = outcome.s3;
      result.s3Error = outcome.s3Error;

      if (outcome.s3 === 'failed') {
        log.error({ error: outcome.s3Error }, 'S3 upload failed — local backup retained');
        if (s3Required) {
          await pruneAfterFailure(lock, retention);
          throw new S3UploadError(
            `S3 upload failed and S3_REQUIRED=1: ${outcome.s3Error}`,
          );
        }
      } else if (outcome.s3 === 'partial') {
        log.error(
          { error: outcome.s3Error },
          'S3 sidecar upload failed — offsite artifact has no checksum; local artifact and sidecar retained',
        );
      }
    }

    try {
      await pruneIfOwned(lock, retention);
    } catch (error) {
      throw new BackupRetentionError(
        `Backup ${finalPath} was created, but retention pruning failed: ` +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    }
    return result;
  } catch (error) {
    if (error instanceof BackupCleanupUnsafeError) {
      preserveArtifacts = true;
    }
    log.error(error, 'Database backup failed');
    throw error;
  } finally {
    if (preserveArtifacts) {
      lock.abandon();
      log.error(
        { lock: LOCK_STATE_DIR, tmpPath },
        'Backup failed closed: mysqldump may still be writing. The lock state and the temporary file were preserved. ' +
          'Manual recovery: confirm mysqldump has stopped, inspect/recover the temporary file, then remove it and the lock by hand',
      );
    } else {
      lock.release();
      if (tmpPath) {
        try { if (existsSync(tmpPath)) unlinkSync(tmpPath); } catch { /* ignore */ }
      }
    }
  }
}

/**
 * BullMQ handler contract: `(data) => Promise<void>`.
 * The detailed result is logged here; the queue contract is preserved.
 */
export async function runDatabaseBackup(): Promise<void> {
  const result = await performBackup();
  log.info(
    {
      localPath: result.localPath,
      localSha256: result.localSha256,
      sidecarPath: result.sidecarPath,
      integrity: result.integrity,
      s3: result.s3,
      s3Error: result.s3Error,
      credentialCleanup: result.credentialCleanup,
    },
    'Backup job finished',
  );

  if (result.credentialCleanup === 'retained') {
    // Operational error, not a backup failure: throwing here would mark the
    // BullMQ job failed and could trigger a duplicate backup. The detailed
    // directory path was already logged as backup.credential_cleanup_failed.
    log.error(
      {
        event: 'backup.credential_cleanup_incomplete',
        localPath: result.localPath,
      },
      'Backup completed but the mysqldump credential directory was retained; manual cleanup is required',
    );
  }
}

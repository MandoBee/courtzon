import { isNoDbMode } from '../../config/no-db-mode.js';
import { getPool } from '../../database/mysql.js';
import { getRedisClient } from '../redis/redis.client.js';
import { createModuleLogger } from '../../shared/utils/logger.js';
import {
  getDiagnosticHealth,
  type DiagnosticHealthStatus,
} from './diagnostic-health.service.js';
import { freemem, totalmem } from 'node:os';
import { accessSync, constants } from 'node:fs';
import { join } from 'node:path';

const log = createModuleLogger('health');
const startTime = Date.now();

/**
 * Public health responses expose stable codes instead of raw driver errors.
 * Keep a safe, bounded internal record of each component failure transition so
 * the original error class is still observable without logging credentials,
 * hosts, ports or filesystem paths embedded in `err.message`.
 */
type HealthComponent = 'database' | 'redis' | 'storage';
const lastObservedFailure = new Map<HealthComponent, string>();

function safeDiagnosticToken(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const token = value.trim();
  return /^[A-Za-z0-9_.-]{1,64}$/.test(token) ? token : undefined;
}

function observeComponentFailure(component: HealthComponent, error?: unknown): void {
  const errorName = safeDiagnosticToken((error as { name?: unknown } | undefined)?.name);
  const errorCode = safeDiagnosticToken((error as { code?: unknown } | undefined)?.code);
  const signature = `${errorName ?? ''}|${errorCode ?? ''}`;
  if (lastObservedFailure.get(component) === signature) return;
  lastObservedFailure.set(component, signature);
  log.warn(
    { component, errorName, errorCode },
    'Health component failure; detailed error withheld from public responses',
  );
}

function observeComponentRecovery(component: HealthComponent): void {
  lastObservedFailure.delete(component);
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  service: string;
  uptime: number;
  timestamp: string;
  checks: {
    database: { status: string; latencyMs?: number; error?: string };
    redis: { status: string; latencyMs?: number; error?: string };
    memory: { status: string; usagePercent: number; freeMb: number; totalMb: number };
  };
}

export type AppHealthStatus = HealthStatus | DiagnosticHealthStatus;

export { isDiagnosticHealthStatus } from './diagnostic-health.service.js';

async function checkDatabase(): Promise<{ status: string; latencyMs?: number; error?: string }> {
  if (isNoDbMode()) {
    return { status: 'disabled', error: 'COURTZON_NO_DB_MODE=1' };
  }
  const start = Date.now();
  try {
    const pool = getPool();
    const [rows] = await pool.execute<any[]>('SELECT 1 AS ok');
    if (rows?.[0]?.ok !== 1) {
      observeComponentFailure('database');
      return { status: 'error', error: 'Unexpected response', latencyMs: Date.now() - start };
    }
    observeComponentRecovery('database');
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch (err: any) {
    observeComponentFailure('database', err);
    return { status: 'down', error: err.message, latencyMs: Date.now() - start };
  }
}

async function checkRedis(): Promise<{ status: string; latencyMs?: number; error?: string }> {
  const start = Date.now();
  try {
    const redis = getRedisClient();
    const result = await redis.ping();
    if (result !== 'PONG') {
      observeComponentFailure('redis');
      return { status: 'error', error: 'Unexpected response', latencyMs: Date.now() - start };
    }
    observeComponentRecovery('redis');
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch (err: any) {
    observeComponentFailure('redis', err);
    return { status: 'down', error: err.message, latencyMs: Date.now() - start };
  }
}

function checkMemory(): { status: string; usagePercent: number; freeMb: number; totalMb: number } {
  const free = freemem();
  const total = totalmem();
  const usagePercent = ((total - free) / total) * 100;
  return {
    status: usagePercent > 90 ? 'warning' : 'ok',
    usagePercent: Math.round(usagePercent * 100) / 100,
    freeMb: Math.round(free / 1024 / 1024),
    totalMb: Math.round(total / 1024 / 1024),
  };
}

export async function getHealth(): Promise<AppHealthStatus> {
  if (isNoDbMode()) {
    return getDiagnosticHealth();
  }

  const [db, redis, memory] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    Promise.resolve(checkMemory()),
  ]);

  const allOk = db.status === 'ok' && redis.status === 'ok';
  const anyDown = db.status === 'down' || redis.status === 'down';

  return {
    status: anyDown ? 'down' : allOk ? 'ok' : 'degraded',
    service: 'courtzon-v2-backend',
    uptime: Math.floor((Date.now() - startTime) / 1000),
    timestamp: new Date().toISOString(),
    checks: { database: db, redis, memory },
  };
}

export async function healthDatabase(): Promise<{
  status: string; database: string; tables: number; latencyMs?: number; error?: string;
  mode?: 'no-database';
}> {
  if (isNoDbMode()) {
    return {
      status: 'disabled',
      database: 'not-connected',
      tables: 0,
      error: 'COURTZON_NO_DB_MODE=1',
      mode: 'no-database',
    };
  }

  const start = Date.now();
  try {
    const pool = getPool();
    const [rows] = await pool.execute<any[]>('SELECT 1 AS ok');
    if (rows?.[0]?.ok !== 1) {
      observeComponentFailure('database');
      return { status: 'error', database: 'disconnected', tables: 0, latencyMs: Date.now() - start, error: 'Unexpected response' };
    }
    const [tables] = await pool.execute<any[]>('SHOW TABLES');
    const dbName = process.env.DB_NAME || 'courtzon_v3';
    observeComponentRecovery('database');
    return { status: 'ok', database: 'connected', tables: tables.length, latencyMs: Date.now() - start };
  } catch (err: any) {
    observeComponentFailure('database', err);
    return { status: 'down', database: 'disconnected', tables: 0, latencyMs: Date.now() - start, error: err.message };
  }
}

export async function healthRedis(): Promise<{
  status: string; connected: boolean; latencyMs?: number; error?: string;
}> {
  const start = Date.now();
  try {
    const redis = getRedisClient();
    const result = await redis.ping();
    if (result !== 'PONG') {
      observeComponentFailure('redis');
      return { status: 'error', connected: false, latencyMs: Date.now() - start, error: 'Unexpected response' };
    }
    observeComponentRecovery('redis');
    return { status: 'ok', connected: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    observeComponentFailure('redis', err);
    return { status: 'down', connected: false, latencyMs: Date.now() - start, error: err.message };
  }
}

export async function healthStorage(): Promise<{
  status: string; uploadDir: string; writable: boolean; freeDiskMb: number; error?: string;
}> {
  try {
    const { statfsSync } = await import('node:fs');
    const uploadDir = join(import.meta.dirname, '..', '..', '..', 'uploads');
    accessSync(uploadDir, constants.F_OK);
    let writable = true;
    try {
      accessSync(uploadDir, constants.W_OK);
    } catch {
      writable = false;
    }
    let freeDiskMb = 0;
    try {
      const s = statfsSync(uploadDir);
      freeDiskMb = Math.round((s.bsize * s.bavail) / (1024 * 1024));
    } catch { /* statfs may not be available */ }
    observeComponentRecovery('storage');
    return {
      status: writable ? 'ok' : 'degraded',
      uploadDir,
      writable,
      freeDiskMb,
    };
  } catch (err: any) {
    observeComponentFailure('storage', err);
    return {
      status: 'down',
      uploadDir: '',
      writable: false,
      freeDiskMb: 0,
      error: err.message,
    };
  }
}

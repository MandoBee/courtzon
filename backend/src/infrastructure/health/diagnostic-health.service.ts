// ============================================================================
// CZ-022 — pure diagnostic health response.
//
// Deliberately independent of database/mysql.ts, redis.client.ts and config/env.ts.
// Importing this module can never create a pool, open a socket or execute SQL.
// ============================================================================
import { freemem, totalmem } from 'node:os';

export const NO_DB_MODE_LABEL = 'no-database' as const;

export interface DiagnosticHealthStatus {
  status: 'degraded';
  service: 'courtzon-v2-backend-diagnostic';
  mode: typeof NO_DB_MODE_LABEL;
  ready: false;
  uptime: number;
  timestamp: string;
  checks: {
    database: { status: 'disabled'; error: string };
    redis: { status: 'disabled'; error: string };
    memory: {
      status: string;
      usagePercent: number;
      freeMb: number;
      totalMb: number;
    };
  };
}

const startedAt = Date.now();

function memoryCheck(): DiagnosticHealthStatus['checks']['memory'] {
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

export function getDiagnosticHealth(): DiagnosticHealthStatus {
  return {
    status: 'degraded',
    service: 'courtzon-v2-backend-diagnostic',
    mode: NO_DB_MODE_LABEL,
    ready: false,
    uptime: Math.floor((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
    checks: {
      database: {
        status: 'disabled',
        error: 'COURTZON_NO_DB_MODE=1 - database access is disabled',
      },
      redis: {
        status: 'disabled',
        error: 'COURTZON_NO_DB_MODE=1 - external services are not started',
      },
      memory: memoryCheck(),
    },
  };
}

export function isDiagnosticHealthStatus(value: unknown): value is DiagnosticHealthStatus {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { mode?: unknown }).mode === NO_DB_MODE_LABEL
  );
}

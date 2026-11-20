import mysql from 'mysql2/promise';

import { assertNotNoDbMode } from '../config/no-db-mode.js';
import { env } from '../config/env.js';
import { resolveDbTlsPolicy } from '../../scripts/db-tls.js';

let pool: mysql.Pool;

const DEFAULT_ACQUIRE_TIMEOUT_MS = 10000;

export function createPool(overrides?: {
  host?: string; port?: number; user?: string; password?: string; database?: string;
  connectionLimit?: number;
}): mysql.Pool {
  assertNotNoDbMode('creating a MySQL pool');

  // Same database TLS policy as the migration runner (scripts/migrate.sh,
  // backend/scripts/migrate.js): DB_TLS_MODE = disable | require | verify-ca.
  // Throws DbTlsPolicyError — never silently connects in an implicit mode.
  const dbTls = resolveDbTlsPolicy();
  pool = mysql.createPool({
    host: overrides?.host || env.DB_HOST,
    port: overrides?.port || Number(env.DB_PORT),
    user: overrides?.user || env.DB_USER,
    password: overrides?.password || env.DB_PASSWORD,
    database: overrides?.database || env.DB_NAME,
    connectionLimit: overrides?.connectionLimit ?? 10,
    charset: 'utf8mb4',
    timezone: '+00:00',
    ...dbTls.mysql2,
  });
  return pool;
}

export function getPool(): mysql.Pool {
  assertNotNoDbMode('acquiring the MySQL pool');
  if (!pool) {
    return createPool();
  }
  return pool;
}

export async function acquireConnection(
  target?: mysql.Pool,
  timeoutMs: number = DEFAULT_ACQUIRE_TIMEOUT_MS,
): Promise<mysql.PoolConnection> {
  assertNotNoDbMode('acquiring a MySQL connection');

  const pool = target ?? getPool();
  return new Promise<mysql.PoolConnection>((resolve, reject) => {
    const inner = pool.getConnection();
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Database pool acquire timeout after ${timeoutMs}ms (connectionLimit=${pool.config.connectionLimit})`));
    }, timeoutMs);

    inner.then((conn) => {
      if (settled) {
        conn.release();
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(conn);
    }).catch((err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    (pool as any) = undefined;
  }
}
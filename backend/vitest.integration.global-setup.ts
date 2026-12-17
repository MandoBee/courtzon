import mysql from 'mysql2/promise';
import {
  assertDisposableIntegrationTarget,
  assertExternalDisposableConfig,
  deriveSharedFixtureDatabaseName,
  resolveIntegrationServicesMode,
  verifyExternalDisposableMarker,
} from '../e2e/helpers/cleanup-guard.js';

/**
 * Vitest global setup for the integration project (TEST-ONLY infrastructure).
 *
 * Owner decision 2026-12-16 (OI-09, Amendment A1-R1): integration tests run
 * against an explicitly authorized DISPOSABLE ISOLATED MySQL/Redis environment
 * provisioned fresh for the run. P10-F04 adds the explicit external disposable
 * services mode: configuration comes only from COURTZON_INTEGRATION_* vars,
 * the disposable MySQL marker is positively verified before any modifying SQL,
 * and no production/.env credentials are accepted.
 *
 * The shared disposable database is initialized from the authoritative baseline
 * and seeds before the run. Its platform accounting periods only cover past
 * months, so this fixture deterministically opens a PLATFORM accounting period
 * (organisation_id IS NULL) covering the current business date when one does
 * not exist. The row lives only in the disposable database.
 */

interface IntegrationDbTarget {
  host: string;
  port: number;
}

let conn: mysql.Connection | null = null;

/** Current business date (YYYY-MM-DD) in a timezone. `en-CA` renders ISO order. */
function businessDateIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now);
}

export async function setup(): Promise<void> {
  const mode = resolveIntegrationServicesMode(process.env);
  let host: string;
  let port: number;
  let database: string;
  let user: string;
  let password: string;

  if (mode === 'external-disposable') {
    const external = assertExternalDisposableConfig(process.env);
    // Positive disposable identification before any modifying operation.
    const verifier = await mysql.createConnection({
      host: external.db.host,
      port: external.db.port,
      user: external.db.user,
      password: external.db.password,
    });
    try {
      await verifyExternalDisposableMarker(verifier, external.runToken);
    } finally {
      await verifier.end().catch(() => undefined);
    }
    host = external.db.host;
    port = external.db.port;
    database = deriveSharedFixtureDatabaseName(external.runToken);
    user = external.db.user;
    password = external.db.password;
  } else {
    host = String(process.env.DB_HOST ?? '').trim();
    port = Number(process.env.DB_PORT ?? '');
    database = String(process.env.DB_NAME ?? '').trim();
    user = String(process.env.DB_USER ?? '').trim();
    password = process.env.DB_PASSWORD ?? '';
    assertDisposableIntegrationTarget({ host, port, database }, process.env);
    if (!user) {
      throw new Error('[integration-global-setup] DB_USER is required for the disposable test database.');
    }
  }

  const target: IntegrationDbTarget = { host, port };
  try {
    conn = await mysql.createConnection({ host: target.host, port: target.port, user, password, database });
  } catch (err) {
    console.warn(
      `[integration-global-setup] disposable test DB unavailable — skipping accounting-period fixture (${(err as Error).message})`,
    );
    conn = null;
    return;
  }

  // Mirror the Accounting Engine's platform-timezone resolution
  // (shared/utils/business-date.ts: system_settings.timezone, default Africa/Cairo).
  const [rows] = await conn.execute(
    "SELECT `value` FROM system_settings WHERE `key` = 'timezone' LIMIT 1",
  );
  const timezone = ((rows as any[])[0]?.value as string | undefined)?.trim() || 'Africa/Cairo';
  const businessDate = businessDateIn(timezone);

  // Reuse an existing OPEN platform period that already covers the date.
  const [existing] = await conn.execute(
    `SELECT id FROM accounting_periods
      WHERE organisation_id IS NULL AND status = 'open'
        AND ? BETWEEN start_date AND end_date
      ORDER BY id LIMIT 1`,
    [businessDate],
  );
  if ((existing as any[]).length) {
    console.log(
      `[integration-global-setup] disposable platform open accounting period for ${businessDate} already present (#${(existing as any[])[0].id}) — nothing created`,
    );
    return;
  }

  const [year, month] = businessDate.split('-').map(Number);
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10); // last day of month
  const [res] = await conn.execute(
    `INSERT INTO accounting_periods (organisation_id, fiscal_year, period_number, start_date, end_date, status)
     VALUES (NULL, ?, ?, ?, ?, 'open')`,
    [year, month, start, end],
  );
  const createdPeriodId = Number((res as any).insertId);
  console.log(
    `[integration-global-setup] created platform open accounting period #${createdPeriodId} for ${businessDate} (${start} → ${end}) in the disposable test database`,
  );
}

export async function teardown(): Promise<void> {
  if (!conn) return;
  // No destructive cleanup: the disposable database is discarded with its
  // isolated container/network after the run; no persistent database is touched.
  try {
    await conn.end();
  } catch {
    /* ignore */
  }
  conn = null;
}

import mysql from 'mysql2/promise';
import { assertDisposableIntegrationTarget } from '../e2e/helpers/cleanup-guard.js';

/**
 * Vitest global setup for the integration project (TEST-ONLY infrastructure).
 *
 * Owner decision 2026-12-16 (OI-09, Amendment A1-R1): integration tests run
 * against an explicitly authorized DISPOSABLE ISOLATED MySQL/Redis environment
 * provisioned fresh for the run (for example a per-run container/service on the
 * isolated test network or Testcontainers). The previous persistent local
 * `courtzon_v3` strategy is superseded for integration runs.
 *
 * The shared disposable database is initialized from the authoritative baseline
 * and seeds before the run. Its platform accounting periods only cover past
 * months, so this fixture deterministically opens a PLATFORM accounting period
 * (organisation_id IS NULL) covering the current business date when one does
 * not exist. The row lives only in the disposable database; the entire database
 * is discarded after the run (no cleanup of a persistent development database).
 *
 * Safety guarantees:
 *   - Requires `COURTZON_INTEGRATION_DISPOSABLE_DB=1` and refuses production
 *     runtime/migration environments (assertDisposableIntegrationTarget).
 *   - Uses DB_* from the test environment; credentials are never hard-coded and
 *     the connection target must pass the explicit loopback:3307/courtzon_v3
 *     allowlist inside the disposable environment.
 *   - No accounting business logic, migrations, or seeds are modified.
 *   - If the shared disposable DB is unavailable (e.g. a Testcontainers-only
 *     filtered run), the fixture is skipped without failing the run.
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
  const host = String(process.env.DB_HOST ?? '').trim();
  const port = Number(process.env.DB_PORT ?? '');
  const database = String(process.env.DB_NAME ?? '').trim();
  const user = String(process.env.DB_USER ?? '').trim();
  const password = process.env.DB_PASSWORD ?? '';

  assertDisposableIntegrationTarget({ host, port, database }, process.env);

  if (!user) {
    throw new Error('[integration-global-setup] DB_USER is required for the disposable test database.');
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

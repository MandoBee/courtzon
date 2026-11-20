// ============================================================================
// CZ-022 — explicit no-database diagnostic mode entrypoint.
//
// This file is intentionally dependency-light. ESM static imports are evaluated
// before any module body runs, so the normal runtime (which creates a MySQL
// pool on import and registers database-backed workers) must be loaded ONLY by
// a dynamic import after the flag has been checked. `COURTZON_NO_DB_MODE=1`
// loads the diagnostic server, whose import graph contains no database module.
// ============================================================================
import { isNoDbMode } from './config/no-db-mode.js';

async function main(): Promise<void> {
  if (isNoDbMode()) {
    const { startDiagnosticServer } = await import('./diagnostic-server.js');
    await startDiagnosticServer();
    return;
  }

  const { startNormalServer } = await import('./normal-server.js');
  await startNormalServer();
}

main().catch((error: unknown) => {
  console.error('[courtzon] startup failed', error);
  process.exit(1);
});

// ============================================================================
// CZ-022 — import-time fail-closed guard for the normal application runtime.
//
// This module must be the FIRST import of app.ts and normal-server.ts. ESM
// evaluates imported modules in declaration order, so throwing here prevents
// every subsequent database-dependent import from being evaluated at all.
// ============================================================================
import { assertNotNoDbMode } from './no-db-mode.js';

assertNotNoDbMode('importing the normal application runtime');

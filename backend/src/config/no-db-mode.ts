// ============================================================================
// CZ-022 — pure, side-effect-free detector for the explicit diagnostic mode.
//
// No imports. No environment schema. No database, Redis, logger or clock.
// Only the exact string "1" enables the mode; unset, "0", "true", "01",
// whitespace and any other value keep normal startup behaviour.
// ============================================================================

export const NO_DB_MODE_ENV_VAR = 'COURTZON_NO_DB_MODE';
export const NO_DB_MODE_ENABLED_VALUE = '1';

export function isNoDbMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[NO_DB_MODE_ENV_VAR] === NO_DB_MODE_ENABLED_VALUE;
}

export function assertNotNoDbMode(operation: string, env: NodeJS.ProcessEnv = process.env): void {
  if (isNoDbMode(env)) {
    throw new Error(
      `[COURTZON_NO_DB_MODE] ${operation} is forbidden. ` +
      'The application is running in diagnostic no-database mode.',
    );
  }
}

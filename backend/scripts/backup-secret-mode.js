/**
 * CZ-035-B — backup credential resolution.
 *
 * No loaded-marker trust. The DB password is read from DB_PASSWORD_FILE when
 * configured; required mode rejects direct-only configuration.
 */
import { resolveSecret } from './secret-file.js';

export function resolveBackupPassword(env = {}) {
  try {
    if (env.CZ_REQUIRE_FILE_SECRETS === '1' && !env.COURTZON_SECRET_ROOT) {
      throw new Error('COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1');
    }
    const value = resolveSecret(env, 'DB_PASSWORD', { required: true });
    return {
      ok: true,
      value: value ?? '',
      mode: env.DB_PASSWORD_FILE ? 'file' : value ? 'direct-legacy' : 'none',
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      value: null,
      mode: 'invalid',
      error: error instanceof Error ? error.message : 'DB_PASSWORD secret validation failed',
    };
  }
}

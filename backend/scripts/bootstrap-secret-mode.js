/**
 * CZ-035-B — one-time Super Admin bootstrap secret resolution.
 *
 * Reads DB_PASSWORD_FILE and SUPER_ADMIN_PASSWORD_FILE at the point of
 * consumption. No loaded-marker trust.
 */
import { resolveSecret } from './secret-file.js';

export function resolveBootstrapSecrets(env = {}) {
  try {
    if (env.CZ_REQUIRE_FILE_SECRETS === '1' && !env.COURTZON_SECRET_ROOT) {
      throw new Error('COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1');
    }
    const dbPassword = resolveSecret(env, 'DB_PASSWORD', { required: true });
    const adminPassword = resolveSecret(env, 'SUPER_ADMIN_PASSWORD', { required: true });
    return {
      ok: true,
      dbPassword: dbPassword ?? '',
      adminPassword: adminPassword ?? '',
      mode: env.SUPER_ADMIN_PASSWORD_FILE ? 'file' : 'direct-legacy',
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      dbPassword: null,
      adminPassword: null,
      mode: 'invalid',
      error: error instanceof Error ? error.message : 'bootstrap secret validation failed',
    };
  }
}

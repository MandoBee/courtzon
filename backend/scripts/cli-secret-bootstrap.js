/**
 * CZ-035-B — shared CLI secret validation.
 *
 * Every sensitive CLI entrypoint calls this before opening a database, Redis,
 * Paymob or other external connection. It reads configured files directly and
 * never trusts a loaded-marker environment variable.
 */
import { resolveSecret } from './secret-file.js';

export function applyCliSecrets(env, specs) {
  if (env.CZ_REQUIRE_FILE_SECRETS === '1' && !env.COURTZON_SECRET_ROOT) {
    throw new Error('COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1');
  }
  for (const spec of specs) {
    const value = resolveSecret(env, spec.key, { required: spec.required !== false });
    if (value !== undefined) {
      env[spec.key] = value;
    }
  }
}

export function isSecretCheckOnly(argv = process.argv) {
  return argv.includes('--check-secrets-only');
}

export function exitSecretCheckOnly() {
  console.log('SECRET_MODE_OK');
  process.exit(0);
}

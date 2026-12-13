/**
 * Load KEY=VALUE pairs from optional .env files (local scripts / fallback).
 * Runtime Docker uses process.env from compose `env_file` — no file required.
 *
 * CZ-035-B: required file-secret mode must never read an arbitrary host .env.
 * Local scripts keep the legacy fallback only when required mode is disabled.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolveSecret } from './secret-file.js';

export function loadFileEnv(paths) {
  const merged = {};
  if (process.env.CZ_REQUIRE_FILE_SECRETS === '1') {
    if (!process.env.COURTZON_SECRET_ROOT) {
      throw new Error('COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1');
    }
    // Read the DB file itself; never trust a caller-controlled loaded marker.
    const value = resolveSecret(process.env, 'DB_PASSWORD', { required: true });
    if (value !== undefined) {
      process.env.DB_PASSWORD = value;
    }
    return merged;
  }
  for (const envPath of paths) {
    if (!existsSync(envPath)) continue;
    try {
      const envContent = readFileSync(envPath, 'utf8');
      for (const line of envContent.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        merged[key] = val;
      }
    } catch {
      /* skip unreadable path */
    }
  }
  return merged;
}

export function envFrom(fileEnv, key, fallback) {
  return process.env[key] ?? fileEnv[key] ?? fallback;
}

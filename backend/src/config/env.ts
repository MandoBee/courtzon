import { z } from "zod";
import { createModuleLogger } from "../shared/utils/logger.js";
import { isStrongProductionToken } from "../shared/security/token-strength.js";
import { isRedisPasswordConfigured } from "./redis-auth.js";

const log = createModuleLogger('env');

const isProd = process.env.NODE_ENV === 'production';

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce.number().int().positive().default(3000),

  REDIS_HOST: z.string().min(1),

  REDIS_PORT: z.coerce.number().int().positive(),

  REDIS_PASSWORD: z.string().optional(),

  REDIS_DB: z.coerce.number().int().min(0).default(0),

  DB_HOST: z.string().min(1),

  DB_PORT: z.coerce.number().int().positive(),

  DB_USER: z.string().min(1),

  DB_PASSWORD: z.string(),

  DB_NAME: z.string().min(1),

  APP_URL: z.string().optional().default('http://localhost:5173'),

  CORS_ORIGINS: z.string().optional(),

  JWT_SECRET: z.string().optional(),

  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters")
    .refine(
      (val) => !isProd || val !== 'dev-cookie-secret-change-in-production',
      "SESSION_SECRET must not be the default dev value in production"
    )
    .optional(),

  SUPER_ADMIN_EMAIL: z.string().email().optional(),
  SUPER_ADMIN_PASSWORD: z.string().min(8).optional(),

  STORAGE_PROVIDER: z.enum(['local', 's3', 'r2']).optional().default('local'),

  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_PUBLIC_URL: z.string().optional(),

  PAYMENT_GATEWAY_PROVIDER: z.enum(['mock', 'paymob', 'fawry']).optional().default('mock'),

  PAYMOB_API_KEY: z.string().optional(),
  PAYMOB_SECRET: z.string().optional(),
  PAYMOB_PUBLIC_KEY: z.string().optional(),
  PAYMOB_MERCHANT_ID: z.string().optional(),
  PAYMOB_HMAC_SECRET: z.string().optional(),
  // Must be set explicitly in production when PAYMENT_GATEWAY_PROVIDER=paymob:
  // no schema default, so a missing value is detectable (see the guard below).
  // `true` = test configuration, `false` = live configuration; this is
  // configuration state only, never proof of credential scope.
  PAYMOB_SANDBOX: z.string().optional(),
  // Optional explicit base URL override. Gateway only allows https://accept.paymob.com.
  PAYMOB_BASE_URL: z.string().url().optional(),

  WEBHOOK_BASE_URL: z.string().optional(),

  MAIL_TRANSPORT: z.string().optional(),
  MAIL_HOST: z.string().optional(),
  MAIL_PORT: z.string().optional(),
  MAIL_USER: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_FROM: z.string().optional(),

  LOG_LEVEL: z.string().optional(),
  // Explicit opt-in gate for the unauthenticated temporary password reset routes.
  // These routes are secured by default (disabled) and require BOTH this env flag
  // AND the auth.temporary_password_reset_enabled DB feature flag to be enabled.
  AUTH_TEMPORARY_RESET_ENABLED: z.string().optional(),
  RELAX_RATE_LIMIT: z.string().optional(),
  ENABLE_API_DOCS: z.string().optional(),
  METRICS_TOKEN: z.string().optional(),
  API_DOCS_TOKEN: z.string().optional(),
  BACKUP_ENCRYPTION_KEY: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  log.error({ errors: parsed.error.flatten().fieldErrors }, "Invalid environment variables");
  process.exit(1);
}

if (isProd) {
  const required = ['SESSION_SECRET', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'] as const;
  for (const key of required) {
    if (!parsed.data[key as keyof typeof parsed.data]) {
      log.error(`${key} is required in production`);
      process.exit(1);
    }
  }
  if (!isRedisPasswordConfigured(parsed.data.REDIS_PASSWORD)) {
    // CZ-035-B: production must never talk to an unauthenticated Redis.
    // Missing, empty, or whitespace-only values abort startup (fail closed).
    log.error('REDIS_PASSWORD is required in production');
    process.exit(1);
  }
  if (parsed.data.PAYMENT_GATEWAY_PROVIDER === 'mock') {
    log.error("PAYMENT_GATEWAY_PROVIDER must not be 'mock' in production");
    process.exit(1);
  }
  // Do not rely on PAYMOB_SANDBOX default to prove credential scope. In production,
  // if using Paymob, require explicit PAYMOB_SANDBOX to be set to avoid accidental
  // misconfiguration. This does not change hosts and does not validate keys.
  if (parsed.data.PAYMENT_GATEWAY_PROVIDER === 'paymob') {
    const sandboxValue = parsed.data.PAYMOB_SANDBOX;
    if (sandboxValue === undefined || sandboxValue.trim() === '') {
      log.error("PAYMOB_SANDBOX must be explicitly set when using PAYMOB in production");
      process.exit(1);
    }
    // All five variables are actually consumed by the gateway (auth, intention,
    // checkout widget, integration id, webhook HMAC). Presence is checked here;
    // values are never logged and credential scope is not inferred.
    const requiredPaymobKeys = [
      'PAYMOB_API_KEY',
      'PAYMOB_SECRET',
      'PAYMOB_PUBLIC_KEY',
      'PAYMOB_MERCHANT_ID',
      'PAYMOB_HMAC_SECRET',
    ] as const;
    for (const key of requiredPaymobKeys) {
      if (!parsed.data[key]?.trim()) {
        log.error(`${key} is required in production when PAYMENT_GATEWAY_PROVIDER=paymob`);
        process.exit(1);
      }
    }
  }
  // SEC-001: /metrics is always registered. In production it must not be reachable
  // without an explicit token, so require a strong METRICS_TOKEN at startup.
  // The token value is never logged.
  if (!isStrongProductionToken(parsed.data.METRICS_TOKEN)) {
    log.error("METRICS_TOKEN must be set to a strong, non-placeholder value of at least 32 characters in production");
    process.exit(1);
  }
  // SEC-002: API docs are disabled by default in production. When explicitly enabled,
  // require a dedicated, strong API_DOCS_TOKEN. No fallback to METRICS_TOKEN.
  const enableApiDocs = parsed.data.ENABLE_API_DOCS === 'true';
  if (enableApiDocs && !isStrongProductionToken(parsed.data.API_DOCS_TOKEN)) {
    log.error("API_DOCS_TOKEN must be set to a strong, non-placeholder value of at least 32 characters when ENABLE_API_DOCS=true in production");
    process.exit(1);
  }
}

export const env = parsed.data;

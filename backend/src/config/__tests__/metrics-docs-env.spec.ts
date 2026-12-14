import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const STRONG_METRICS_TOKEN = 'metrics-token-1234567890abcdef123456';
const STRONG_API_DOCS_TOKEN = 'api-docs-token-1234567890abcdef12345';
const SHORT_TOKEN_31 = '1234567890123456789012345678901';
const STRONG_TOKEN_32 = '12345678901234567890123456789012';

const BASE_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  SESSION_SECRET: 'test-session-secret-at-least-32-characters-long',
  DB_HOST: 'mysql',
  DB_PORT: '3306',
  DB_NAME: 'courtzon_test',
  DB_USER: 'root',
  DB_PASSWORD: 'test-only-password',
  REDIS_HOST: 'redis',
  REDIS_PORT: '6379',
  // CZ-035-B: production requires an authenticated Redis.
  REDIS_PASSWORD: 'test-only-redis-password',
  PAYMENT_GATEWAY_PROVIDER: 'fawry',
  METRICS_TOKEN: STRONG_METRICS_TOKEN,
  API_DOCS_TOKEN: STRONG_API_DOCS_TOKEN,
};

const MANAGED_KEYS = [
  ...Object.keys(BASE_ENV),
  'METRICS_TOKEN',
  'API_DOCS_TOKEN',
  'ENABLE_API_DOCS',
  'PAYMOB_SANDBOX',
  'PAYMENT_GATEWAY_PROVIDER',
  'NODE_ENV',
];

async function loadEnvModule(overrides: Record<string, string | undefined> = {}) {
  vi.resetModules();
  for (const key of MANAGED_KEYS) delete process.env[key];
  for (const [k, v] of Object.entries({ ...BASE_ENV, ...overrides })) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return import('../env.js');
}

describe('SEC-001/SEC-002 env config guards', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = {};
    for (const key of MANAGED_KEYS) savedEnv[key] = process.env[key];
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`ENV_EXIT_${code}`);
    }) as never);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    for (const key of MANAGED_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key] as string;
    }
    vi.resetModules();
  });

  it('SEC-001: refuses production startup when METRICS_TOKEN is missing', async () => {
    await expect(loadEnvModule({ METRICS_TOKEN: undefined })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('SEC-001: refuses production startup when METRICS_TOKEN is blank', async () => {
    await expect(loadEnvModule({ METRICS_TOKEN: '   ' })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it.each(['your-metrics-token', 'change-me', 'changeme', 'replace-me', 'YOUR-METRICS-TOKEN'])(
    'SEC-001: refuses production startup when METRICS_TOKEN is known placeholder %j',
    async (token) => {
      await expect(loadEnvModule({ METRICS_TOKEN: token })).rejects.toThrow('ENV_EXIT_1');
      expect(exitSpy).toHaveBeenCalledWith(1);
    },
  );

  it('SEC-001: rejects 31-character METRICS_TOKEN in production', async () => {
    await expect(loadEnvModule({ METRICS_TOKEN: SHORT_TOKEN_31 })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('SEC-001: accepts 32-character METRICS_TOKEN in production', async () => {
    const mod = await loadEnvModule({ METRICS_TOKEN: STRONG_TOKEN_32 });
    expect(mod.env.METRICS_TOKEN).toBe(STRONG_TOKEN_32);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('SEC-001: does not require METRICS_TOKEN outside production', async () => {
    const mod = await loadEnvModule({ NODE_ENV: 'development', METRICS_TOKEN: undefined, API_DOCS_TOKEN: undefined });
    expect(mod.env.METRICS_TOKEN).toBeUndefined();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('CZ-035-B: refuses production startup when REDIS_PASSWORD is missing', async () => {
    await expect(loadEnvModule({ REDIS_PASSWORD: undefined })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('CZ-035-B: refuses production startup when REDIS_PASSWORD is blank', async () => {
    await expect(loadEnvModule({ REDIS_PASSWORD: '   ' })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('CZ-035-B: accepts a password containing shell-special characters', async () => {
    const password = 'p@ss;$(id)`id`"\'\\ x';
    const mod = await loadEnvModule({ REDIS_PASSWORD: password });
    expect(mod.env.REDIS_PASSWORD).toBe(password);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('SEC-002: requires API_DOCS_TOKEN when ENABLE_API_DOCS=true in production', async () => {
    await expect(loadEnvModule({ ENABLE_API_DOCS: 'true', API_DOCS_TOKEN: undefined })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('SEC-002: rejects blank/placeholder API_DOCS_TOKEN when docs enabled in production', async () => {
    await expect(loadEnvModule({ ENABLE_API_DOCS: 'true', API_DOCS_TOKEN: '  ' })).rejects.toThrow('ENV_EXIT_1');
    exitSpy.mockClear();
    await expect(loadEnvModule({ ENABLE_API_DOCS: 'true', API_DOCS_TOKEN: ' YOUR-API-DOCS-TOKEN ' })).rejects.toThrow('ENV_EXIT_1');
  });

  it('SEC-002: rejects 31-character API_DOCS_TOKEN when docs enabled in production', async () => {
    await expect(loadEnvModule({ ENABLE_API_DOCS: 'true', API_DOCS_TOKEN: SHORT_TOKEN_31 })).rejects.toThrow('ENV_EXIT_1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('SEC-002: accepts 32-character API_DOCS_TOKEN when docs enabled in production', async () => {
    const mod = await loadEnvModule({ ENABLE_API_DOCS: 'true', API_DOCS_TOKEN: STRONG_TOKEN_32 });
    expect(mod.env.API_DOCS_TOKEN).toBe(STRONG_TOKEN_32);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('SEC-002: does not require API_DOCS_TOKEN when docs disabled in production', async () => {
    const mod = await loadEnvModule({ ENABLE_API_DOCS: 'false', API_DOCS_TOKEN: undefined });
    expect(mod.env.API_DOCS_TOKEN).toBeUndefined();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('SEC-002: accepts independent strong tokens and does not allow substitution', async () => {
    const mod = await loadEnvModule({ ENABLE_API_DOCS: 'true', METRICS_TOKEN: STRONG_METRICS_TOKEN, API_DOCS_TOKEN: STRONG_API_DOCS_TOKEN });
    expect(mod.env.METRICS_TOKEN).toBe(STRONG_METRICS_TOKEN);
    expect(mod.env.API_DOCS_TOKEN).toBe(STRONG_API_DOCS_TOKEN);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('SEC-002: METRICS_TOKEN cannot substitute for required API_DOCS_TOKEN when docs enabled', async () => {
    await expect(loadEnvModule({ ENABLE_API_DOCS: 'true', METRICS_TOKEN: STRONG_METRICS_TOKEN, API_DOCS_TOKEN: undefined })).rejects.toThrow('ENV_EXIT_1');
  });
});

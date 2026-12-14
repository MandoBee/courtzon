/**
 * CZ-035-B — Redis connection options builder.
 *
 * Extracted from redis.client.ts so authentication behaviour can be unit
 * tested without importing config/env.ts (which validates the whole
 * environment and exits the process on invalid production values).
 */

export interface RedisConnectionConfig {
  REDIS_HOST: string;
  REDIS_PORT: number;
  REDIS_PASSWORD?: string;
  REDIS_DB: number;
}

export interface RedisConnectionOptions {
  host: string;
  port: number;
  password?: string;
  db: number;
  retryStrategy: (times: number) => number;
  maxRetriesPerRequest: null;
}

/**
 * Builds the ioredis options used by every Redis consumer in the backend
 * (queues, workers, event subscribers, caches, locks, health checks).
 *
 * `password` is forwarded verbatim for any non-empty string, including
 * shell-special characters. An empty/undefined value omits AUTH, which is
 * only reachable in non-production environments: production fails closed in
 * config/env.ts.
 */
export function buildRedisConnectionOptions(
  config: RedisConnectionConfig,
): RedisConnectionOptions {
  return {
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    password: config.REDIS_PASSWORD ? config.REDIS_PASSWORD : undefined,
    db: config.REDIS_DB,
    retryStrategy: (times: number) => Math.min(times * 100, 3000),
    maxRetriesPerRequest: null,
  };
}

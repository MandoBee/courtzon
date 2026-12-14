import Redis from "ioredis";

/**
 * CZ-035-B: honours the same Redis environment as the application so the
 * helper keeps working when the local Docker Redis requires a password.
 * Testcontainers-based suites should not use this helper (their Redis is
 * passwordless); they connect to the mapped port with an explicit client.
 */
export async function createRedisTestClient(): Promise<any> {
  const client = new (Redis as any)({
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: Number(process.env.REDIS_PORT || "6379"),
    password: process.env.REDIS_PASSWORD || undefined,
  });

  await client.ping();

  return client;
}

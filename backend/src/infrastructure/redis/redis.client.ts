import Redis from "ioredis";
import { createModuleLogger } from "../../shared/utils/logger.js";
import { env } from "../../config/env.js";
import { buildRedisConnectionOptions } from "./redis-options.js";

const log = createModuleLogger('redis');

let redisClient: any = null;

export function getRedisClient(): any {
  if (redisClient) {
    return redisClient;
  }

  redisClient = new (Redis as any)(buildRedisConnectionOptions(env));

  redisClient.on("error", (error: unknown) => {
    log.error(error, "Redis connection error");
  });

  return redisClient;
}

export async function closeRedisClient(): Promise<void> {
  if (!redisClient) {
    return;
  }

  await redisClient.quit();

  redisClient = null;
}
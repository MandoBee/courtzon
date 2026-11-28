import { rateLimitRepository, type RateLimitConnection } from '../infrastructure/repositories/rate-limiter.repository.js';

interface RateLimitConfig {
  maxCount: number;
  windowSeconds: number;
}

const DEFAULT_CONFIGS: Record<string, RateLimitConfig> = {
  bookings: { maxCount: 10, windowSeconds: 60 },
  payments: { maxCount: 10, windowSeconds: 60 },
  reminders: { maxCount: 5, windowSeconds: 300 },
  system: { maxCount: 20, windowSeconds: 60 },
  marketplace: { maxCount: 15, windowSeconds: 60 },
  security: { maxCount: 3, windowSeconds: 300 },
  default: { maxCount: 30, windowSeconds: 60 },
};

function getConfig(categorySlug: string): RateLimitConfig {
  return DEFAULT_CONFIGS[categorySlug] ?? DEFAULT_CONFIGS.default;
}

export async function checkRateLimit(
  userId: number,
  categorySlug: string,
  conn?: RateLimitConnection,
): Promise<{ allowed: boolean; retryAfter?: number; remaining?: number }> {
  const config = getConfig(categorySlug);
  const now = new Date();
  const windowStart = new Date(now.getTime() - config.windowSeconds * 1000);

  const rows = await rateLimitRepository.sumWindowCount(userId, categorySlug, windowStart, conn);

  const total = rows[0]?.total ?? 0;
  const remaining = config.maxCount - total;

  if (remaining <= 0) {
    const retryAfter = await getEarliestWindowExpiry(userId, categorySlug, config.windowSeconds, conn);
    return { allowed: false, retryAfter: Math.max(1, retryAfter), remaining: 0 };
  }

  return { allowed: true, remaining };
}

async function getEarliestWindowExpiry(
  userId: number,
  categorySlug: string,
  windowSeconds: number,
  conn?: RateLimitConnection,
): Promise<number> {
  const rows = await rateLimitRepository.findEarliestWindow(userId, categorySlug, conn);
  if (!rows.length) return windowSeconds;

  const windowStart = rows[0].window_start as Date;
  const expiresAt = new Date(windowStart.getTime() + windowSeconds * 1000);
  return Math.ceil((expiresAt.getTime() - Date.now()) / 1000);
}

export async function incrementRateLimit(
  userId: number,
  categorySlug: string,
  eventName: string = 'default',
  conn?: RateLimitConnection,
): Promise<void> {
  const config = getConfig(categorySlug);
  const now = new Date();
  const windowStart = new Date(now.getTime() - (now.getTime() % (config.windowSeconds * 1000)));

  await rateLimitRepository.incrementCount(userId, categorySlug, eventName, windowStart, conn);
}

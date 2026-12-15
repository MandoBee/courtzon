import { createModuleLogger } from '../../../shared/utils/logger.js';
import { queueService } from '../../../infrastructure/queue/queue.service.js';
import { toMySqlDateTime } from '../../../shared/utils/mysql-date.js';
import { digestRepository } from '../infrastructure/repositories/digest.repository.js';

const log = createModuleLogger('digest-scheduler');

export type DigestFrequency = 'hourly' | 'daily' | 'weekly';

export interface DigestJob {
  frequency: DigestFrequency;
}

/** UTC period bucket for queue/notification idempotency (hourly/daily/weekly). */
export function digestPeriodKey(frequency: DigestFrequency, now: Date): string {
  const iso = now.toISOString();
  if (frequency === 'hourly') return iso.slice(0, 13); // YYYY-MM-DDTHH
  if (frequency === 'daily') return iso.slice(0, 10); // YYYY-MM-DD
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayOfWeek = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - (dayOfWeek - 1));
  return monday.toISOString().slice(0, 10); // UTC Monday date
}

export async function processDigest(frequency: DigestFrequency): Promise<void> {
  const now = new Date();

  // Pure millisecond arithmetic — never mutate local date/hour components
  // before formatting UTC. (Local getters resolve to UTC inside the container,
  // but relying on that coupling silently corrupts the window if the container
  // ever runs with a non-UTC TZ.)
  const lookbackMs = frequency === 'hourly' ? 3_600_000 : frequency === 'daily' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
  const since = new Date(now.getTime() - lookbackMs);
  const periodKey = digestPeriodKey(frequency, now);

  const rows = await digestRepository.listUnreadDigestUsers(toMySqlDateTime(since));

  for (const row of rows) {
    const userId = Number(row.user_id);
    const idempotencyKey = `digest-${frequency}-${periodKey}-${userId}`;
    try {
      // Payload MUST match ProcessNotificationDigestJob: the digest worker renders
      // `count` and files under `categorySlug`. A different shape silently produced
      // "undefined" digests filed under an undefined category.
      // Deterministic jobId/idempotencyKey prevents overlapping/concurrent runs
      // from enqueueing or creating duplicate digests for the same period.
      await queueService.add('process_notification_digest', {
        userId,
        categorySlug: 'system',
        eventName: 'system:digest',
        windowId: 0,
        count: Number(row.notification_count),
        idempotencyKey,
      }, { jobId: idempotencyKey, attempts: 3, backoff: { type: 'fixed', delay: 5000 } });
    } catch (err) {
      log.error({ err, userId: row.user_id }, 'digest.enqueue_failed');
    }
  }

  log.info({ frequency, users: rows.length }, 'digest.processed');
}

export async function handleHourlyDigest(): Promise<void> {
  await processDigest('hourly');
}

export async function handleDailyDigest(): Promise<void> {
  await processDigest('daily');
}

export async function handleWeeklyDigest(): Promise<void> {
  await processDigest('weekly');
}

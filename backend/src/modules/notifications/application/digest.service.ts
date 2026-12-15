import type mysql from 'mysql2/promise';
import { queueService } from '../../../infrastructure/queue/queue.service.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { digestRepository } from '../infrastructure/repositories/digest.repository.js';

const log = createModuleLogger('digest');

const DIGEST_WINDOW_SECONDS = 300;

export async function accumulateDigest(
  userId: number,
  categorySlug: string,
  eventName: string,
  conn?: mysql.PoolConnection,
): Promise<boolean> {
  const now = new Date();
  const windowClosesAt = new Date(now.getTime() + DIGEST_WINDOW_SECONDS * 1000);

  const existing = await digestRepository.findOpenWindow(userId, categorySlug, eventName, conn);

  if (existing.length) {
    await digestRepository.incrementWindow((existing[0] as any).id, conn);
    return true;
  }

  await digestRepository.insertWindow(userId, categorySlug, eventName, windowClosesAt, conn);

  return true;
}

export async function processDueDigests(): Promise<void> {
  const windows = await digestRepository.listDueWindows();

  for (const w of windows) {
    const windowId = Number((w as any).id);
    const idempotencyKey = `digest-window-${windowId}`;
    try {
      await queueService.add('process_notification_digest', {
        userId: (w as any).user_id,
        categorySlug: (w as any).category_slug,
        eventName: (w as any).event_name,
        windowId,
        count: (w as any).count,
        idempotencyKey,
      }, { delay: 0, attempts: 3, jobId: idempotencyKey });

      await digestRepository.markAggregated((w as any).id);
    } catch (err) {
      log.error({ err, windowId: (w as any).id }, 'Failed to process digest window');
    }
  }
}

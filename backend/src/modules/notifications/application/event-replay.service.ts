import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { dispatchToUser } from './dispatcher.service.js';
import { notificationReplayRepository } from '../infrastructure/repositories/notification-replay.repository.js';

const log = createModuleLogger('event-replay');

export interface ReplayOptions {
  eventName: string;
  from: Date;
  to: Date;
  limit?: number;
  replayedBy?: number;
  reason?: string;
}

export async function replayEvent(options: ReplayOptions): Promise<{ affected: number }> {
  const limit = options.limit || 1000;

  const rows = await notificationReplayRepository.listByEvent(
    options.eventName,
    options.from,
    options.to,
    limit,
  );

  let affected = 0;

  for (const row of rows as any[]) {
    try {
      const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      if (payload.userId) {
        await dispatchToUser({
          userId: payload.userId,
          eventName: options.eventName,
          categorySlug: getCategorySlug(options.eventName),
          data: payload,
          digestable: false,
        });
        affected++;
      }
    } catch (err: any) {
      log.error({ err, replayId: row.id }, 'Failed to replay event');
    }
  }

  log.info({ eventName: options.eventName, affected }, 'Event replay complete');
  return { affected };
}

export async function storeReplayEvent(
  eventName: string,
  payload: any,
  options: { replayedBy?: number; reason?: string; affectedUsers?: number },
): Promise<number> {
  return await notificationReplayRepository.insertEvent(eventName, payload, options);
}

export async function getReplayLogs(
  limit: number = 50,
  offset: number = 0,
): Promise<any[]> {
  return await notificationReplayRepository.listLogs(limit, offset);
}

function getCategorySlug(event: string): string {
  if (event.startsWith('booking')) return 'bookings';
  if (event.startsWith('payment') || event.startsWith('wallet')) return 'payments';
  if (event.startsWith('marketplace')) return 'marketplace';
  if (event.startsWith('tournament')) return 'tournament';
  return 'system';
}

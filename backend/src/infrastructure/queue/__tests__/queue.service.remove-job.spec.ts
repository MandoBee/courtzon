import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-001 — queue removal result contract.
 *
 * BullMQ Queue#remove returns 0 (without throwing) when a job is locked/active.
 * The service must expose that outcome instead of logging a false success.
 * No Redis connection is opened: BullMQ and the Redis client are mocked.
 */
const mocks = vi.hoisted(() => ({
  remove: vi.fn(),
  add: vi.fn(),
  addBulk: vi.fn(),
  close: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('bullmq', () => ({
  Queue: class {
    add = mocks.add;
    addBulk = mocks.addBulk;
    remove = mocks.remove;
    close = mocks.close;
  },
}));
vi.mock('../../redis/redis.client.js', () => ({
  getRedisClient: () => ({}),
}));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    info: mocks.info,
    warn: mocks.warn,
    error: mocks.error,
    debug: mocks.debug,
  }),
}));

const { queueService } = await import('../queue.service.js');

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockClear());
});

describe('CZ-001 — queueService.removeJob result contract', () => {
  it('reports 1 and logs success when BullMQ removes the job', async () => {
    mocks.remove.mockResolvedValueOnce(1);

    await expect(queueService.removeJob('send_notification_batch', 'job-1')).resolves.toBe(1);
    expect(mocks.remove).toHaveBeenCalledWith('job-1');
    expect(mocks.info).toHaveBeenCalled();
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it('reports 0 and warns when BullMQ does not remove the job', async () => {
    mocks.remove.mockResolvedValueOnce(0);

    await expect(queueService.removeJob('send_notification_batch', 'job-1')).resolves.toBe(0);
    expect(mocks.remove).toHaveBeenCalledWith('job-1');
    expect(mocks.info).not.toHaveBeenCalled();
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'job-1', result: 0 }),
      expect.stringContaining('Job not removed'),
    );
  });

  it('propagates a queue removal exception', async () => {
    const error = new Error('redis unavailable');
    mocks.remove.mockRejectedValueOnce(error);

    await expect(queueService.removeJob('send_notification_batch', 'job-1')).rejects.toBe(error);
    expect(mocks.info).not.toHaveBeenCalled();
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Round 2.10I/J — scheduler registration contract (source-level, no Redis).
 *
 * When automated Paymob outbound is disabled the two polling repeat jobs must
 * not be registered. `saga_repair` (and every unrelated schedule) must stay
 * registered because its local cleanup still has to run.
 */
describe('scheduled Paymob polling registration', () => {
  const source = readFileSync(
    new URL('../../normal-server.ts', import.meta.url),
    'utf8',
  );

  it('guards the two polling repeat jobs with the isolation flag', () => {
    const guardIdx = source.indexOf('if (isAutomatedPaymobOutboundDisabled())');
    const syncIdx = source.indexOf("queueService.add('sync_pending_payments'");
    const expireIdx = source.indexOf("queueService.add('expire_stale_payments'");

    expect(guardIdx).toBeGreaterThan(-1);
    expect(syncIdx).toBeGreaterThan(guardIdx);
    expect(expireIdx).toBeGreaterThan(guardIdx);
  });

  it('keeps saga_repair registered outside the polling guard', () => {
    const guardIdx = source.indexOf('if (isAutomatedPaymobOutboundDisabled())');
    const sagaIdx = source.indexOf("queueService.add('saga_repair'");

    expect(sagaIdx).toBeGreaterThan(-1);
    expect(sagaIdx).toBeLessThan(guardIdx);
  });

  it('keeps unrelated schedules registered', () => {
    for (const job of [
      'cancel_expired_bookings',
      'cancel_abandoned_orders',
      'auto_complete_bookings',
      'database_backup',
    ]) {
      expect(source).toContain(`queueService.add('${job}'`);
    }
  });
});

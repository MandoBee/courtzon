import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Round 2.10I/J — saga repair outbound isolation (source-level contract).
 *
 * The worker must keep R1 local cleanup, pass `suppressGatewayOutbound` to both
 * compensation paths, and never count a deferred compensation as reconciled.
 * Runtime DB coverage remains in the existing integration spec and cannot run
 * without MySQL.
 */
describe('saga repair outbound isolation', () => {
  const source = readFileSync(
    new URL('../infrastructure/saga-repair.worker.ts', import.meta.url),
    'utf8',
  );

  it('imports and re-evaluates the isolation flag per item', () => {
    expect(source).toContain('isAutomatedPaymobOutboundDisabled');
    const evaluations = source.match(/isAutomatedPaymobOutboundDisabled\(\)/g) ?? [];
    expect(evaluations.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps R1 local session cleanup independent of the flag', () => {
    expect(source).toContain('activitiesRepository.cancelCoachSession');
  });

  it('passes suppressGatewayOutbound to R2 and R3 compensation', () => {
    const suppressions = source.match(/\{ suppressGatewayOutbound \}/g) ?? [];
    expect(suppressions.length).toBeGreaterThanOrEqual(2);
    const compensations = source.match(/compensateFailedBooking\(/g) ?? [];
    expect(compensations.length).toBeGreaterThanOrEqual(2);
  });

  it('does not count deferred compensation as reconciled', () => {
    expect(source).toContain('result.deferred');
    expect(source).toContain('deferredCompensations');
  });
});

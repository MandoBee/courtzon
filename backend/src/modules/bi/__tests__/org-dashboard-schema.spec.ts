import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-009 regression: the organisation BI dashboard must use the production
 * schema. `payment_transactions` has no `status`, `organisation_id` or
 * `branch_id`; organisation/branch scoping goes through `bookings`. `users`
 * has no `last_name`, and `resources` has no `organisation_id` (only branch_id).
 * SAFETY: getPool is mocked; no database or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));

import { biPresentationRepository } from '../infrastructure/repositories/bi-presentation.repository.js';

const sqlCalls = () => mocks.query.mock.calls.map((call) => String(call[0]).replace(/\s+/g, ' ').trim());

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue([[]]);
});

describe('CZ-009 organisation dashboard schema compatibility', () => {
  it('scopes revenue to the organisation through bookings with payment_status = paid', async () => {
    await biPresentationRepository.getOrganisationDashboard(35);

    const calls = sqlCalls();
    expect(calls).toHaveLength(12);

    for (const index of [0, 1, 2, 6]) {
      expect(calls[index], `query ${index}`).toContain('JOIN bookings b ON b.id = pt.booking_id');
      expect(calls[index], `query ${index}`).toContain("pt.payment_status = 'paid'");
      expect(calls[index], `query ${index}`).toContain('b.organisation_id = ?');
    }
  });

  it('qualifies users.created_at in the organisation user-growth join', async () => {
    await biPresentationRepository.getOrganisationDashboard(35);

    const userGrowth = sqlCalls()[8];
    expect(userGrowth).toContain("DATE_FORMAT(u.created_at, '%Y-%m')");
    expect(userGrowth).toContain('GROUP BY DATE_FORMAT(u.created_at');
    expect(userGrowth).toContain('o.id = ?');
    expect(userGrowth).not.toContain('DATE_FORMAT(created_at');
  });

  it('uses branch revenue through bookings, full_name, and resources through branches', async () => {
    await biPresentationRepository.getOrganisationDashboard(35);

    const calls = sqlCalls();
    const branches = calls[9];
    expect(branches).toContain('JOIN bookings bk ON bk.id = pt.booking_id');
    expect(branches).toContain('bk.branch_id = b.id');
    expect(branches).toContain("pt.payment_status = 'paid'");

    const coaches = calls[10];
    expect(coaches).toContain('u.full_name AS coach_name');
    expect(coaches).not.toContain('last_name');

    const courts = calls[11];
    expect(courts).toContain('JOIN branches b ON b.id = r.branch_id');
    expect(courts).toContain('b.organisation_id = ?');
  });

  it('contains none of the known non-existent columns', async () => {
    await biPresentationRepository.getOrganisationDashboard(35);
    const all = sqlCalls().join('\n');

    expect(all).not.toMatch(/status\s*=\s*'completed'/);
    expect(all).not.toContain('pt.branch_id');
    expect(all).not.toContain('last_name');
    expect(all).not.toContain('r.organisation_id');
    expect(all).not.toContain('payment_transactions.status');
  });

  it('exports revenue through payment_status = paid', async () => {
    await biPresentationRepository.getReport('revenue', {});

    const sql = sqlCalls()[0];
    expect(sql).toContain("payment_status = 'paid'");
    expect(sql).not.toMatch(/status\s*=\s*'completed'/);
  });
});

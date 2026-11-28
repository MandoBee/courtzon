/**
 * C4 — Organisation membership cash purchase, confirmation and renewal.
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3, scenario C4.
 * LOCAL ONLY. Card endpoints are excluded (no Paymob call). The matrix phrase
 * "expired plan blocked" conflicts with the implemented P2 rule (active and
 * expired subscriptions are both renewable); this spec therefore proves the
 * real activation gate — a DRAFT version cannot be purchased — and proves
 * cash renewal from an active subscription.
 * Fixtures are INSERT-only; rows are left behind (no cleanup).
 */
import { test, expect } from '@playwright/test';
import {
  api,
  credentials,
  db,
  loginContext,
  marker,
  sleep,
  unwrapId,
  LOGIN_GAP_MS,
} from './p6-helpers';

const ORG_ID = 1001130;

function versionBody(status: 'active' | 'draft', amount: number) {
  return {
    status,
    durationType: 'monthly',
    durationPeriods: 1,
    renewalModel: 'anniversary',
    initialChargeType: 'full',
    graceDays: 0,
    branchScope: 'ALL',
    branchIds: [],
    allowedPaymentMethods: ['cash', 'card'],
    currency: 'EGP',
    installmentsEnabled: false,
    components: [
      { code: 'ACCESS', name: 'Court access', amount, quantity: 1, isRequired: true, sortOrder: 0 },
    ],
  };
}

async function createPlan(admin: any, tag: string, status: 'active' | 'draft'): Promise<{ planId: number; versionId: number }> {
  const created = await api<any>(admin, 'POST', `/org/${ORG_ID}/membership/plans`, {
    name: tag,
    code: `CZP6${Date.now().toString().slice(-8)}${status === 'draft' ? 'D' : 'A'}`,
    description: tag,
    category: 'general',
    isPublic: true,
    version: versionBody(status, 100),
  });
  expect([200, 201], `create ${status} plan`).toContain(created.status);
  const planId = Number(created.data?.planId ?? created.data?.plan_id);
  const versionId = Number(created.data?.versionId ?? created.data?.version_id);
  expect(planId, 'plan id').toBeGreaterThan(0);
  expect(versionId, 'version id').toBeGreaterThan(0);
  return { planId, versionId };
}

test.describe('C4 — local membership cash lifecycle', () => {
  test('blocks draft purchase, activates a cash subscription and renews it with cash', async () => {
    const env = credentials();
    const admin = await loginContext(env, 'SUPER_ADMIN');
    await sleep(LOGIN_GAP_MS);
    const player = await loginContext(env, 'ORG_ADMIN');

    const tag = marker('C4');
    const draft = await createPlan(admin, `${tag}-DRAFT`, 'draft');
    const live = await createPlan(admin, `${tag}-ACTIVE`, 'active');

    const blocked = await api<any>(player, 'POST', `/organisations/${ORG_ID}/membership/subscriptions`, {
      planVersionId: draft.versionId,
      paymentMethod: 'cash',
    });
    expect(blocked.status, 'draft version must not be purchasable').toBeGreaterThanOrEqual(400);

    const purchased = await api<any>(player, 'POST', `/organisations/${ORG_ID}/membership/subscriptions`, {
      planVersionId: live.versionId,
      paymentMethod: 'cash',
    });
    expect([200, 201], 'cash purchase').toContain(purchased.status);
    const subscriptionId = unwrapId(purchased.data);
    expect(purchased.data?.paymentId ?? purchased.data?.payment_id, 'payment row').toBeTruthy();
    expect(subscriptionId, 'subscription id').toBeGreaterThan(0);

    const [pending] = await db<any[]>(
      'SELECT id, status, organisation_id, user_id, plan_version_id FROM membership_subscriptions WHERE id = ?',
      [subscriptionId],
    );
    expect(pending, 'subscription row').toBeTruthy();
    expect(pending.status).toBe('pending');
    expect(Number(pending.organisation_id)).toBe(ORG_ID);
    expect(Number(pending.plan_version_id)).toBe(live.versionId);

    const confirmed = await api(admin, 'POST', `/org/${ORG_ID}/membership/subscriptions/${subscriptionId}/confirm-cash`, {});
    expect(confirmed.status, 'confirm cash').toBe(200);
    const [active] = await db<any[]>('SELECT status FROM membership_subscriptions WHERE id = ?', [subscriptionId]);
    expect(active.status).toBe('active');

    const renewed = await api<any>(admin, 'POST', `/org/${ORG_ID}/membership/subscriptions/${subscriptionId}/renew`, {
      paymentMethod: 'cash',
    });
    expect(renewed.status, 'cash renewal').toBe(200);
    const renewalId = unwrapId(renewed.data);
    expect(renewalId, 'renewal id').toBeGreaterThan(0);
    expect(renewalId).not.toBe(subscriptionId);

    const [renewal] = await db<any[]>(
      'SELECT id, status, organisation_id, plan_version_id FROM membership_subscriptions WHERE id = ?',
      [renewalId],
    );
    expect(renewal, 'renewal row').toBeTruthy();
    expect(Number(renewal.organisation_id)).toBe(ORG_ID);

    const confirmedRenewal = await api(admin, 'POST', `/org/${ORG_ID}/membership/subscriptions/${renewalId}/confirm-cash`, {});
    expect(confirmedRenewal.status, 'confirm renewal cash').toBe(200);
    const [renewalActive] = await db<any[]>('SELECT status FROM membership_subscriptions WHERE id = ?', [renewalId]);
    expect(renewalActive.status).toBe('active');
  });
});

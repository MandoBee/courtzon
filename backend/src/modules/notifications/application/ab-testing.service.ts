import { createModuleLogger } from '../../../shared/utils/logger.js';
import { abTestingRepository } from '../infrastructure/repositories/ab-testing.repository.js';

const log = createModuleLogger('ab-testing');

export async function selectVariant(
  eventName: string,
  categorySlug: string,
  userId: number,
): Promise<{
  templateId?: number;
  variant?: 'A' | 'B';
  testId?: number;
}> {
  const tests = await abTestingRepository.findActiveTest(eventName, categorySlug);

  if (!tests.length) return {};

  const test = tests[0] as any;

  const bucket = userId % 100;
  const variant: 'A' | 'B' = bucket < test.traffic_split ? 'A' : 'B';
  const templateId = variant === 'A' ? test.template_id_a : test.template_id_b;

  return { templateId, variant, testId: test.id };
}

export async function recordAbResult(
  testId: number,
  notificationId: number,
  userId: number,
  variant: 'A' | 'B',
  templateId: number,
  templateVersion?: number,
): Promise<void> {
  try {
    await abTestingRepository.insertResult(
      testId, notificationId, userId, variant, templateId, templateVersion || null,
    );
  } catch (err: any) {
    log.error({ err, testId }, 'Failed to record A/B result');
  }
}

export async function recordAbAction(
  notificationId: number,
  action: string,
): Promise<void> {
  try {
    await abTestingRepository.recordAction(notificationId, action);
  } catch (err: any) {
    log.error({ err, notificationId }, 'Failed to record A/B action');
  }
}

export async function getAbTestResults(
  testId: number,
): Promise<{
  variantA: { sent: number; opened: number; clicked: number };
  variantB: { sent: number; opened: number; clicked: number };
}> {
  const rows = await abTestingRepository.getResultCounts(testId);

  const result = {
    variantA: { sent: 0, opened: 0, clicked: 0 },
    variantB: { sent: 0, opened: 0, clicked: 0 },
  };

  for (const row of rows as any[]) {
    const target = row.variant === 'A' ? result.variantA : result.variantB;
    if (!row.action || row.action === 'sent') target.sent += row.cnt;
    else if (row.action === 'delivered' || row.action === 'read') target.opened += row.cnt;
    else if (row.action === 'clicked') target.clicked += row.cnt;
  }

  return result;
}

export async function createAbTest(
  testKey: string,
  eventName: string,
  categorySlug: string,
  templateIdA: number,
  templateIdB: number,
  trafficSplit: number = 50,
  startsAt?: Date,
  endsAt?: Date,
  createdBy?: number,
): Promise<number> {
  const id = await abTestingRepository.insertTest(
    testKey, templateIdA, templateIdB, categorySlug, eventName, trafficSplit,
    startsAt || null, endsAt || null, createdBy || null,
  );
  log.info({ testKey, id }, 'A/B test created');
  return id;
}

export async function getAbTests(
  activeOnly: boolean = false,
): Promise<any[]> {
  return await abTestingRepository.listTests(activeOnly);
}

export async function toggleAbTest(testId: number, active: boolean): Promise<void> {
  await abTestingRepository.setActive(testId, active);
}

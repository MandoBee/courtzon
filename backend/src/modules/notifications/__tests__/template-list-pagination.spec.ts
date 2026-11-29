import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-LIVE-03 — GET /admin/templates pagination regression.
 * mysql2's query() quotes string placeholders, producing invalid
 * `LIMIT '20' OFFSET '0'` SQL. These tests lock pagination as numbers.
 */
const db = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));

import { templateManagementService } from '../application/template-management.service.js';

beforeEach(() => {
  db.execute.mockReset();
  db.query.mockReset();
  db.execute.mockImplementation(async (sql: string) =>
    String(sql).includes('COUNT(*)') ? [[{ total: 42 }]] : [[]],
  );
  db.query.mockImplementation(async () => [[{ id: 7, name: 'Welcome' }]]);
});

describe('CZ-LIVE-03 template list pagination', () => {
  it('passes numeric LIMIT and OFFSET for a later page', async () => {
    const result = await templateManagementService.list({ page: 3, limit: 7 });

    expect(result).toMatchObject({ total: 42, page: 3, limit: 7 });
    expect(result.data).toHaveLength(1);

    const call = db.query.mock.calls[0] as [string, unknown[]];
    expect(String(call[0])).toContain('LIMIT ? OFFSET ?');
    expect(call[1]).toEqual([7, 14]);
    expect(call[1].slice(-2).every((value) => typeof value === 'number')).toBe(true);
  });

  it('keeps search and status filters while paginating numerically', async () => {
    await templateManagementService.list({
      q: 'book',
      status: 'published',
      page: 2,
      limit: 5,
    });

    const call = db.query.mock.calls[0] as [string, unknown[]];
    expect(call[1]).toEqual(['%book%', '%book%', '%book%', 'published', 5, 5]);
  });
});

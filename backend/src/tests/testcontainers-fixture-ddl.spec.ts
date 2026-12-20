import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Static regression guard for RC-2 local Testcontainers fixtures.
 *
 * The fixtures intentionally define small shadow schemas instead of importing
 * the full production baseline. Every column they exercise must match the
 * authoritative baseline definitions, normalized only for irrelevant SQL
 * formatting (keyword case, whitespace, COLLATE/COMMENT clauses, quoted numeric
 * defaults and explicit NULL defaults).
 *
 * No database, Docker, network or filesystem writes are performed here.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = resolve(__dirname, '..', '..');
const REPO_ROOT = resolve(BACKEND_ROOT, '..');

function readBackendFile(relativePath: string): string {
  return readFileSync(join(BACKEND_ROOT, relativePath), 'utf8');
}

function readRepoFile(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

interface ParsedTable {
  columns: Map<string, string>;
  primaryKeyOnId: boolean;
}

function parseTableBody(body: string): ParsedTable {
  const parts: string[] = [];
  let buffer = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (quote) {
      buffer += char;
      if (char === quote && body[i - 1] !== '\\') quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      buffer += char;
      continue;
    }
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;

    if (char === ',' && depth === 0) {
      parts.push(buffer);
      buffer = '';
    } else {
      buffer += char;
    }
  }
  if (buffer.trim()) parts.push(buffer);

  const columns = new Map<string, string>();
  let primaryKeyOnId = false;

  for (const rawPart of parts) {
    const part = rawPart.replace(/\s+/g, ' ').trim();
    if (!part) continue;

    if (/^PRIMARY\s+KEY\s*\(\s*`?id`?\s*\)$/i.test(part)) {
      primaryKeyOnId = true;
      continue;
    }

    const columnMatch = /^`?([a-z_][a-z0-9_]*)`?\s+([\s\S]+)$/i.exec(part);
    if (!columnMatch) continue;
    const columnName = columnMatch[1].toLowerCase();
    if (['primary', 'unique', 'key', 'index', 'constraint', 'foreign', 'check'].includes(columnName)) {
      continue;
    }
    columns.set(columnName, columnMatch[2].trim());
  }

  return { columns, primaryKeyOnId };
}

function extractTable(source: string, marker: string, label: string): ParsedTable {
  const start = source.indexOf(marker);
  expect(start, `missing ${label} DDL marker: ${marker}`).toBeGreaterThanOrEqual(0);
  const bodyStart = start + marker.length;
  const bodyEnd = source.indexOf('\n) ENGINE=', bodyStart);
  expect(bodyEnd, `unterminated ${label} DDL`).toBeGreaterThan(bodyStart);
  return parseTableBody(source.slice(bodyStart, bodyEnd));
}

function extractBookingInsertColumns(): string[] {
  const repositorySource = readBackendFile(
    'src/modules/booking/infrastructure/repositories/booking.repository.ts',
  );
  const match = /INSERT INTO bookings\s*\(([\s\S]*?)\)\s*VALUES/.exec(repositorySource);
  expect(match, 'bookingRepository.create INSERT column list must be discoverable').toBeTruthy();
  return match![1]
    .split(',')
    .map((column) => column.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(Boolean);
}

function extractBaselineBookings(): ParsedTable {
  const baseline = readRepoFile('database/baseline/001_courtzon_v3.sql');
  const table = extractTable(baseline, 'CREATE TABLE `bookings` (', 'baseline bookings');
  const seriesAlter = /ALTER TABLE `bookings`\s+ADD COLUMN `series_id`\s+([^\n,]+)/.exec(baseline);
  expect(seriesAlter, 'baseline bookings.series_id ALTER definition must be discoverable').toBeTruthy();
  table.columns.set('series_id', seriesAlter![1].trim());
  return table;
}

function extractBaselineUsers(): ParsedTable {
  const baseline = readRepoFile('database/baseline/001_courtzon_v3.sql');
  return extractTable(baseline, 'CREATE TABLE `users` (', 'baseline users');
}

function canonicalizeDefinition(rawDefinition: string): string {
  let value = rawDefinition.replace(/`/g, '');
  value = value.replace(/\s+COLLATE\s+[A-Za-z0-9_]+/gi, '');
  value = value.replace(/\s+COMMENT\s+'(?:''|[^'])*'/gi, '');
  value = value.replace(/\s+AFTER\s+[A-Za-z0-9_]+/gi, '');
  value = value.replace(/\bDEFAULT\s+'([+-]?\d+(?:\.\d+)?)'/gi, 'DEFAULT $1');
  value = value.replace(/\bDEFAULT\s+NULL\b/gi, '');
  value = value.replace(/\bNOT\s+NULL\b/gi, '__NOT_NULL__');
  value = value.replace(/\bNULL\b/gi, '');
  value = value.replace(/__NOT_NULL__/g, 'not null');
  value = value.replace(/\s*,\s*/g, ',');
  value = value.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  value = value.replace(/\s+/g, ' ').trim();
  // SQL keywords/types are case-insensitive, but quoted ENUM values are data.
  return value
    .split("'")
    .map((part, index) => (index % 2 === 1 ? part : part.toLowerCase()))
    .join("'");
}

const BOOKING_FIXTURES = [
  'src/modules/booking/infrastructure/repositories/booking.repository.contract.integration.spec.ts',
  'src/modules/booking/commands/cancel-booking.integration.spec.ts',
  'src/modules/booking/commands/confirm-booking.integration.spec.ts',
  'src/modules/booking/commands/expire-booking.integration.spec.ts',
] as const;

describe('RC-2 Testcontainers fixture DDL matches authoritative baseline SQL', () => {
  it('every booking fixture defines every required column with the authoritative definition', () => {
    const baseline = extractBaselineBookings();
    const requiredColumns = Array.from(new Set([
      ...extractBookingInsertColumns(),
      'id',
      'created_at',
      'updated_at',
    ]));
    expect(requiredColumns).toEqual(expect.arrayContaining([
      'public_id',
      'user_id',
      'organisation_id',
      'resource_id',
      'branch_id',
      'booking_type',
      'booking_status',
      'payment_status',
      'start_time',
      'end_time',
      'start_at_utc',
      'end_at_utc',
      'tax_rate',
      'tax_amount',
      'tax_treatment',
      'price_type',
      'coach_amount',
      'aggregate_version',
      'series_id',
      'created_at',
      'updated_at',
    ]));

    for (const fixture of BOOKING_FIXTURES) {
      const fixtureTable = extractTable(
        readBackendFile(fixture),
        'CREATE TABLE IF NOT EXISTS bookings (',
        `${fixture} bookings`,
      );
      for (const column of requiredColumns) {
        const baselineDefinition = baseline.columns.get(column);
        expect(baselineDefinition, `baseline bookings.${column} definition missing`).toBeTruthy();
        const fixtureDefinition = fixtureTable.columns.get(column);
        expect(fixtureDefinition, `${fixture} bookings fixture missing ${column}`).toBeTruthy();
        expect(
          canonicalizeDefinition(fixtureDefinition!),
          `${fixture} bookings.${column} definition drifted from baseline`,
        ).toBe(canonicalizeDefinition(baselineDefinition!));
      }
    }
  });

  it('booking fixtures preserve authoritative id/PK/auto-increment and reject invalid booking_type values', () => {
    const baseline = extractBaselineBookings();
    for (const fixture of BOOKING_FIXTURES) {
      const source = readBackendFile(fixture);
      const fixtureTable = extractTable(
        source,
        'CREATE TABLE IF NOT EXISTS bookings (',
        `${fixture} bookings`,
      );
      expect(fixtureTable.primaryKeyOnId, `${fixture} must define PRIMARY KEY (id)`).toBe(true);
      const idDefinition = canonicalizeDefinition(fixtureTable.columns.get('id') ?? '');
      expect(idDefinition).toBe(canonicalizeDefinition(baseline.columns.get('id') ?? ''));
      expect(idDefinition).toContain('bigint unsigned not null auto_increment');
      expect(source.includes("'standard'"), `${fixture} still contains invalid booking_type value 'standard'`).toBe(false);
    }
  });

  it('transaction-conn fixture defines minimal authoritative users table and links seed to TEST E', () => {
    const baselineUsers = extractBaselineUsers();
    const source = readBackendFile('src/shared/command/transaction-conn.integration.spec.ts');
    const usersTable = extractTable(
      source,
      'CREATE TABLE IF NOT EXISTS users (',
      'transaction-conn users',
    );

    expect(Array.from(usersTable.columns.keys())).toEqual(['id']);
    expect(usersTable.primaryKeyOnId).toBe(true);
    expect(canonicalizeDefinition(usersTable.columns.get('id') ?? '')).toBe(
      canonicalizeDefinition(baselineUsers.columns.get('id') ?? ''),
    );

    const testEMatch = /it\('TEST E[^']*'[\s\S]*?const userId = (\d+);/.exec(source);
    expect(testEMatch, 'TEST E userId declaration must be discoverable').toBeTruthy();
    const testUserId = Number(testEMatch![1]);

    const seedMatch = /INSERT IGNORE INTO users \(id\) VALUES \(\?\)['"]\s*,\s*\[(\d+)\]/.exec(source);
    expect(seedMatch, 'users seed statement with explicit bound value must be discoverable').toBeTruthy();
    expect(Number(seedMatch![1]), 'fixture users seed id must match TEST E userId').toBe(testUserId);
    expect(testUserId).toBeGreaterThan(0);

    const beforeAllMatch = /beforeAll\(async \(\) => \{([\s\S]*?)\n\}, 120000\);/.exec(source);
    expect(beforeAllMatch, 'transaction-conn beforeAll block must be discoverable').toBeTruthy();
    expect(beforeAllMatch![1]).toMatch(/INSERT IGNORE INTO users \(id\) VALUES \(\?\)/);

    const notificationRepository = readBackendFile(
      'src/modules/notifications/infrastructure/repositories/notification.repository.ts',
    );
    const notificationInsert = /INSERT INTO notifications\s*\(([\s\S]*?)\)\s*SELECT/.exec(notificationRepository);
    expect(notificationInsert, 'notificationRepository.create INSERT columns must be discoverable').toBeTruthy();
    const notificationColumns = notificationInsert![1]
      .split(',')
      .map((column) => column.replace(/\s+/g, ' ').trim().toLowerCase())
      .filter(Boolean);
    const notificationsTable = extractTable(
      source,
      'CREATE TABLE IF NOT EXISTS notifications (',
      'transaction-conn notifications',
    );
    for (const column of notificationColumns) {
      expect(notificationsTable.columns.has(column), `transaction-conn notifications fixture missing ${column}`).toBe(true);
    }
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { GenericContainer, Wait, StartedTestContainer } from 'testcontainers';
import { createPool, closePool, getPool } from '../../../database/mysql.js';
import { confirmBookingHandler } from './confirm-booking.command.js';
import { bookingRepository } from '../infrastructure/repositories/booking.repository.js';
import { generateUUID } from '../../../shared/utils/token.js';
import { generateUlid } from '../../../shared/event-bus/event-envelope.js';
import type { Command } from '../../../shared/command/command-base.js';

const DDL = `
CREATE TABLE IF NOT EXISTS bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) DEFAULT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  organisation_id BIGINT UNSIGNED NOT NULL,
  branch_id INT UNSIGNED DEFAULT NULL,
  resource_id BIGINT UNSIGNED NOT NULL,
  booking_type ENUM('public_match','private_match','academy','clinic','coach_session','tournament') NOT NULL,
  booking_date DATE NOT NULL,
  business_date DATE DEFAULT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  start_at_utc TIMESTAMP NULL DEFAULT NULL,
  end_at_utc TIMESTAMP NULL DEFAULT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  tax_rate_id INT UNSIGNED DEFAULT NULL,
  tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  tax_treatment ENUM('taxable','zero_rated','exempt') NOT NULL DEFAULT 'taxable',
  price_type ENUM('net','gross') NOT NULL DEFAULT 'net',
  commission_amount DECIMAL(12,2) DEFAULT 0.00,
  club_amount DECIMAL(12,2) DEFAULT 0.00,
  coach_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  booking_status ENUM('pending','pending_payment','confirmed','cancelled','completed','expired','checked_in','no_show') NOT NULL DEFAULT 'pending',
  payment_status ENUM('pending','paid','refunded','partially_refunded','failed','penalty') DEFAULT 'pending',
  aggregate_version INT UNSIGNED NOT NULL DEFAULT 1,
  payment_method VARCHAR(50) DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  expires_at DATETIME DEFAULT NULL,
  series_id BIGINT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS resources (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  sport_id INT UNSIGNED DEFAULT NULL,
  opening_time VARCHAR(10) DEFAULT '08:00',
  closing_time VARCHAR(10) DEFAULT '22:00',
  slot_duration INT DEFAULT 60
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS branches (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  organisation_id INT UNSIGNED NOT NULL DEFAULT 1,
  timezone VARCHAR(50) DEFAULT 'Africa/Cairo'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

let mysql: StartedTestContainer;

const sampleData = {
  userId: 1, branchId: 10, organisationId: 5, resourceId: 42,
  bookingType: 'private_match', bookingDate: '2026-07-23',
  startTime: '10:00', endTime: '11:00', totalAmount: 150.00,
  startAtUtc: '2026-07-23 08:00:00', endAtUtc: '2026-07-23 09:00:00',
  bookingStatus: 'pending', paymentStatus: 'pending',
};

async function createTestBooking(status = 'pending'): Promise<number> {
  const pool = getPool();
  await pool.execute(
    `INSERT INTO bookings (public_id, user_id, organisation_id, branch_id, resource_id, booking_type,
      booking_date, start_time, end_time, total_amount, booking_status, payment_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [generateUUID(), 1, 5, 10, 42, 'private_match', '2026-07-23', '10:00', '11:00', 150.00, status, 'pending'],
  );
  const [rows] = await pool.execute('SELECT LAST_INSERT_ID() as id');
  return (rows as any[])[0].id;
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';

  mysql = await new GenericContainer('mysql:8.0')
    .withEnvironment({ MYSQL_ROOT_PASSWORD: 'test', MYSQL_DATABASE: 'courtzon_test' })
    .withExposedPorts(3306)
    .withWaitStrategy(Wait.forLogMessage('port: 3306  MySQL Community Server'))
    .start();

  const port = mysql.getMappedPort(3306);
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = String(port);
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test';
  process.env.DB_NAME = 'courtzon_test';

  createPool({ host: '127.0.0.1', port, user: 'root', password: 'test', database: 'courtzon_test' });
  const pool = getPool();
  for (const stmt of DDL.split(';').filter(s => s.trim())) {
    await pool.execute(stmt.trim());
  }

  await pool.execute('INSERT IGNORE INTO resources (id, name) VALUES (?, ?)', [42, 'Test Court']);
  await pool.execute('INSERT IGNORE INTO branches (id, name, organisation_id) VALUES (?, ?, ?)', [10, 'Test Branch', 5]);
}, 120000);

afterAll(async () => {
  await closePool();
  try { await mysql.stop(); } catch { /* ignore */ }
}, 30000);

describe('ConfirmBooking — Integration', () => {
  beforeEach(async () => {
    const pool = getPool();
    await pool.execute('DELETE FROM bookings');
  });

  it('confirms a pending booking via handler with transaction conn', async () => {
    const bookingId = await createTestBooking('pending');
    const pool = getPool();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const command: Command = {
        commandId: generateUlid(),
        commandType: 'ConfirmBooking',
        aggregateType: 'booking',
        aggregateId: String(bookingId),
        payload: { bookingId },
      };

      const result = await confirmBookingHandler.execute(command, conn);
      expect(result.bookingId).toBe(bookingId);

      const [rows] = await conn.execute('SELECT * FROM bookings WHERE id = ?', [bookingId]);
      expect((rows as any[])[0].booking_status).toBe('confirmed');

      await conn.rollback();
    } finally {
      conn.release();
    }

    const [after] = await pool.execute('SELECT booking_status FROM bookings WHERE id = ?', [bookingId]);
    expect((after as any[])[0].booking_status).toBe('pending');
  });

  it('rejects confirm for cancelled booking', async () => {
    const bookingId = await createTestBooking('cancelled');
    const pool = getPool();
    const conn = await pool.getConnection();

    try {
      const command: Command = {
        commandId: generateUlid(),
        commandType: 'ConfirmBooking',
        aggregateType: 'booking',
        aggregateId: String(bookingId),
        payload: { bookingId },
      };

      await expect(confirmBookingHandler.execute(command, conn)).rejects.toThrow(
        'Illegal booking state transition: cancelled → confirmed',
      );
    } finally {
      conn.release();
    }
  });

  it('emits booking.confirmed event with correct fields', () => {
    const command: Command = {
      commandId: generateUlid(),
      commandType: 'ConfirmBooking',
      aggregateType: 'booking',
      aggregateId: '42',
      payload: { bookingId: 42 },
      correlationId: 'integ-corr-001',
    };

    const events = confirmBookingHandler.events!(command, { bookingId: 42 });

    expect(events).toHaveLength(1);
    expect(events[0].eventName).toBe('booking:confirmed');
    expect(events[0].payload.bookingId).toBe(42);
    expect(events[0].context.correlationId).toBe('integ-corr-001');
  });
});

import { createModuleLogger } from '../../../shared/utils/logger.js';
import { deviceRepository } from '../infrastructure/repositories/device.repository.js';

const log = createModuleLogger('devices');

export interface DeviceRecord {
  id: number;
  userId: number;
  deviceFingerprint: string;
  deviceName: string | null;
  deviceType: string | null;
  os: string | null;
  browser: string | null;
  ipAddress: string;
  userAgent: string | null;
  isActive: boolean;
  lastSeenAt: Date;
  firstSeenAt: Date;
  createdAt: Date;
}

function mapRow(row: any): DeviceRecord {
  return {
    id: row.id,
    userId: row.user_id,
    deviceFingerprint: row.device_fingerprint,
    deviceName: row.device_name,
    deviceType: row.device_type,
    os: row.os,
    browser: row.browser,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    isActive: !!row.is_active,
    lastSeenAt: row.last_seen_at,
    firstSeenAt: row.first_seen_at,
    createdAt: row.created_at,
  };
}

export async function registerDevice(
  userId: number,
  deviceFingerprint: string,
  options: {
    deviceName?: string;
    deviceType?: string;
    os?: string;
    browser?: string;
    userAgent?: string;
    ipAddress?: string;
  } = {},
): Promise<number> {
  try {
    const existing = await deviceRepository.findByFingerprint(userId, deviceFingerprint);
    if (existing.length) {
      await deviceRepository.refreshExisting((existing[0] as any).id, options);
      return (existing[0] as any).id;
    }
    return await deviceRepository.insert(userId, deviceFingerprint, options);
  } catch (err: any) {
    log.error({ err, userId, deviceFingerprint }, 'Failed to register device');
    throw err;
  }
}

export async function getUserDevices(
  userId: number,
  activeOnly: boolean = true,
): Promise<DeviceRecord[]> {
  const rows = await deviceRepository.listForUser(userId, activeOnly);
  return (rows as any[]).map(mapRow);
}

export async function deactivateDevice(
  userId: number,
  deviceFingerprint: string,
): Promise<void> {
  await deviceRepository.deactivate(userId, deviceFingerprint);
}

export async function touchDevice(
  userId: number,
  deviceFingerprint: string,
): Promise<void> {
  await deviceRepository.touch(userId, deviceFingerprint);
}

export async function getPushTokens(userId: number): Promise<{ token: string; platform: string }[]> {
  const rows = await deviceRepository.getActivePushTokens(userId);
  return rows as any[];
}

/** List the authenticated user's tokens for the mobile API (never another user's). */
export async function listPushTokens(userId: number): Promise<any[]> {
  return await deviceRepository.listPushTokens(userId);
}

/** Find one token owned by the user (used for ownership checks before removal). */
export async function findPushToken(
  userId: number,
  token: string,
): Promise<{ id: number; platform: string; device_name: string | null } | null> {
  const rows = await deviceRepository.findPushToken(userId, token);
  return rows.length ? (rows[0] as any) : null;
}

export async function savePushToken(
  userId: number,
  token: string,
  platform: 'ios' | 'android' | 'web',
  options?: { deviceName?: string; appVersion?: string; osVersion?: string; deviceModel?: string },
): Promise<number> {
  const existing = await deviceRepository.findPushTokenIdForSave(userId, token);
  if (existing.length) {
    const tokenId = (existing[0] as any).id;
    await deviceRepository.refreshPushToken(tokenId, platform, options);
    return tokenId;
  }
  return await deviceRepository.insertPushToken(userId, token, platform, options);
}

export async function removePushToken(userId: number, token: string): Promise<void> {
  await deviceRepository.deactivatePushToken(userId, token);
}

// ============================================================================
// Academy G4 — authoritative "has this group started?" helper.
// Single implementation used by promotion/replacement gates — never duplicated
// in controllers.
// ============================================================================
import type mysql from 'mysql2/promise';
import { academyStartStateRepository } from '../infrastructure/repositories/academy-start-state.repository.js';

/**
 * A group is considered started when its EARLIEST non-cancelled session:
 *   - has begun according to its resolved UTC start (`start_at_utc <= now`), OR
 *   - has status `in_progress` or `completed`, OR
 *   - (legacy sessions without `start_at_utc`) has a `session_date` before today.
 *
 * Once started, waitlist promotion/replacement is blocked. An empty group
 * (no sessions) is NOT started.
 */
export async function isAcademyGroupStarted(groupId: number, conn?: mysql.PoolConnection): Promise<boolean> {
  const rows = await academyStartStateRepository.getGroupStartAggregate(groupId, conn);
  const r = (rows[0] as any) || {};
  if (Number(r.any_started) === 1) return true;
  if (r.earliest_utc != null) {
    const t = new Date(r.earliest_utc).getTime();
    if (!Number.isNaN(t)) return t <= Date.now();
  }
  if (r.earliest_date != null) {
    const today = new Date();
    const todayStr = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(
      today.getUTCDate(),
    ).padStart(2, '0')}`;
    return String(r.earliest_date) < todayStr;
  }
  return false;
}

/**
 * G6 — program-level start gate. A program is considered started when ANY of
 * its groups has an earliest non-cancelled session that has begun (same
 * time/session semantics as isAcademyGroupStarted), OR when the program's
 * explicit lifecycle status is `running`/`completed`. Used to block late
 * player self-enrollment. A program with no sessions yet is NOT started, so
 * valid future enrollment is preserved.
 */
export async function isAcademyProgramStarted(programId: number, conn?: mysql.PoolConnection): Promise<boolean> {
  const rows = await academyStartStateRepository.getProgramStartAggregate(programId, conn);
  const r = (rows[0] as any) || {};
  if (Number(r.any_started) === 1) return true;
  if (r.earliest_utc != null) {
    const t = new Date(r.earliest_utc).getTime();
    if (!Number.isNaN(t)) return t <= Date.now();
  }
  if (r.earliest_date != null) {
    const today = new Date();
    const todayStr = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(
      today.getUTCDate(),
    ).padStart(2, '0')}`;
    return String(r.earliest_date) < todayStr;
  }
  return false;
}
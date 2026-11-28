import { createModuleLogger } from '../../../shared/utils/logger.js';
import { SocketRoomRepository } from '../infrastructure/repositories/socket-room.repository.js';

const log = createModuleLogger('socket-room');

export class SocketRoomManager {
  async resolveRoomsForUser(userId: number): Promise<string[]> {
    const repository = new SocketRoomRepository();
    const rooms: string[] = [`user:${userId}`];

    try {
      const orgRows = await repository.findOrganisationIds(userId);
      for (const row of orgRows) {
        rooms.push(`organisation:${row.organisation_id}`);
      }

      const branchRows = await repository.findBranchIds(userId);
      for (const row of branchRows) {
        rooms.push(`branch:${row.branch_id}`);
      }

      const sellerRows = await repository.findSellerOrganisationIds(userId);
      for (const row of sellerRows) {
        rooms.push(`marketplace:seller:${row.organisation_id}`);
      }

      const roleRows = await repository.findActiveRoleSlugs(userId);
      let isSuperAdmin = false;
      for (const row of roleRows) {
        if (row.slug === 'super_admin' || row.slug === 'super-admin') {
          rooms.push('superadmin');
          rooms.push('admin');
          rooms.push('finance');
          isSuperAdmin = true;
        }
      }

      if (!isSuperAdmin) {
        rooms.push('player');
      }
    } catch (err) {
      log.error({ err, userId }, 'room.resolve_failed');
    }

    return rooms;
  }
}

export const socketRoomManager = new SocketRoomManager();

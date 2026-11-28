import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { recordAudit } from '../../audit-log/index.js';
import { walletRepository } from '../../wallet/infrastructure/repositories/wallet.repository.js';
import { playerProfileRepository } from '../../player-experience/infrastructure/repositories/player-profile.repository.js';
import {
  withdrawalApplicationRepository,
  type WithdrawalTransitionFields,
} from '../infrastructure/repositories/withdrawal-application.repository.js';

export type WithdrawalMethod = 'bank_transfer' | 'cash';

const WITHDRAWAL_METHODS: WithdrawalMethod[] = ['bank_transfer', 'cash'];

async function getSetting(key: string, fallback: number): Promise<number> {
  try {
    const value = await withdrawalApplicationRepository.findSettingValue(key);
    if (value !== undefined && value !== null) return parseInt(String(value), 10) || fallback;
  } catch {}
  return fallback;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  'pending': ['under_review', 'cancelled'],
  'under_review': ['approved', 'rejected', 'cancelled'],
  'approved': ['processing', 'cancelled'],
  'rejected': [],
  'processing': ['completed', 'cancelled'],
  'completed': [],
  'cancelled': [],
};

export const withdrawalService = {
  async submit(userId: number, amount: number, reason: string, playerNotes?: string, method: WithdrawalMethod = 'bank_transfer') {
    if (!WITHDRAWAL_METHODS.includes(method)) throw new Error('Invalid withdrawal method');
    const conn = await withdrawalApplicationRepository.acquireConnection();
    try {
      const slaHours = await getSetting('wallet.withdrawal_sla_hours', 48);
      await conn.beginTransaction();
      const wallet = await withdrawalApplicationRepository.lockWalletForWithdrawal(userId, conn);
      if (!wallet.length) throw new Error('Wallet not found');
      const w = wallet[0];
      const available = Number(w.balance) - Number(w.reserved_balance);
      if (amount <= 0) throw new Error('Amount must be positive');
      if (amount > available) throw new Error('Insufficient available balance');

      // G11.6 — Bank Transfer REQUIRES validated player bank payout details.
      // Plaintext player-scoped storage on player_profiles (repo convention,
      // mirroring the org branch_financial_details pattern). Reads through the
      // player-profile repository (single SQL source) inside the same tx.
      if (method === 'bank_transfer') {
        const bank = await playerProfileRepository.findBankPayoutDetails(userId, conn);
        if (!bank || !String(bank.bankAccountHolder ?? '').trim()
          || !String(bank.bankAccountNumber ?? '').trim()
          || !String(bank.bankName ?? '').trim()) {
          throw new Error('Bank payout details are required for a bank transfer withdrawal');
        }
      }

      await withdrawalApplicationRepository.reserveBalance(Number(w.id), amount, conn);
      const requestId = await withdrawalApplicationRepository.createRequest({
        userId, walletId: Number(w.id), amount, reason, playerNotes, method, slaHours,
      }, conn);
      await conn.commit();
      try { eventBusV2.emit('wallet:withdrawal-submitted' as any, { withdrawalId: requestId, userId, amount, reason, method }); } catch {}
      recordAudit({ actorId: userId, action: 'WITHDRAWAL.SUBMIT', entityType: 'withdrawal_request', entityId: requestId, afterState: { amount, reason, status: 'pending', method } });
      return { id: requestId, status: 'pending', amount, method, reserved: true };
    } catch (e) { await conn.rollback(); throw e; }
    finally { conn.release(); }
  },

  async transition(requestId: number, toStatus: string, actorId: number, data?: { resolutionNotes?: string; rejectionReason?: string; executionMethod?: string; referenceNumber?: string }) {
    const conn = await withdrawalApplicationRepository.acquireConnection();
    try {
      await conn.beginTransaction();
      const rows = await withdrawalApplicationRepository.lockRequest(requestId, conn);
      if (!rows.length) throw new Error('Withdrawal request not found');
      const req = rows[0];
      const current = req.status;
      const allowed = VALID_TRANSITIONS[current];
      if (!allowed || !allowed.includes(toStatus)) throw new Error(`Cannot transition from ${current} to ${toStatus}`);

      const fields: WithdrawalTransitionFields = { requestId, status: toStatus };
      if (toStatus === 'approved' || toStatus === 'rejected') fields.reviewedBy = actorId;
      if (data?.resolutionNotes) fields.notesAppend = '\n' + data.resolutionNotes;
      if (toStatus === 'completed') {
        fields.executedBy = actorId;
        if (data?.executionMethod) fields.executionMethod = data.executionMethod;
        if (data?.referenceNumber) fields.referenceNumber = data.referenceNumber;
        const debitResult = await withdrawalApplicationRepository.debitReservedBalance(req.user_id, req.amount, conn);
        // W3: the debit MUST actually happen. A zero-row UPDATE means the
        // reservation is missing/insufficient — marking the request completed
        // while the funds remain in the wallet would pay the player without
        // moving money. Throw → rollback → the request stays 'processing'.
        if (!debitResult || debitResult.affectedRows === 0) {
          throw new Error(`Withdrawal ${requestId}: wallet debit failed — reserved balance insufficient or wallet missing`);
        }
        // G11.6 — write the ONE wallet_transactions debit history row
        // (type='withdrawal', reference withdrawal_request/<id>). Idempotent via
        // uq_wallet_txn_ref(reference_type, reference_id) — a replayed delivery
        // can never create a second debit row.
        await walletRepository.createTransaction({
          walletId: req.wallet_id as number,
          type: 'withdrawal',
          amount: Number(req.amount),
          direction: 'debit',
          referenceType: 'withdrawal_request',
          referenceId: Number(requestId),
          description: `Withdrawal #${requestId} completed (${req.method})`,
        }, conn);
      }
      if (toStatus === 'rejected' || toStatus === 'cancelled') {
        const releaseResult = await withdrawalApplicationRepository.releaseReservedBalance(req.user_id, req.amount, conn);
        // W3: releasing a reservation that is not present is a data-integrity
        // failure — never silently succeed. Throw → rollback → no negative
        // reserved_balance and no falsely-released request.
        if (!releaseResult || releaseResult.affectedRows === 0) {
          throw new Error(`Withdrawal ${requestId}: reservation release failed — reserved balance insufficient or wallet missing`);
        }
      }
      await withdrawalApplicationRepository.applyTransition(fields, conn);
      await conn.commit();
      const eventName = `wallet:withdrawal-${toStatus.replace(/_/g, '-')}`;
      try { eventBusV2.emit(eventName as any, { withdrawalId: requestId, userId: req.user_id, amount: req.amount, status: toStatus, reason: req.reason, method: req.method }); } catch {}
      recordAudit({ actorId, action: 'WITHDRAWAL.' + toStatus.toUpperCase(), entityType: 'withdrawal_request', entityId: requestId, afterState: { status: toStatus, method: req.method, ...data } });
      return { id: requestId, status: toStatus };
    } catch (e) { await conn.rollback(); throw e; }
    finally { conn.release(); }
  },

  async list(filters: { status?: string; search?: string; page?: number; limit?: number; assignedTo?: number; unassigned?: boolean; overdue?: boolean; dueToday?: boolean }) {
    // UAT UR-02 / W1-F-009: the row query uses the text-protocol query API,
    // so LIMIT/OFFSET are numeric literals. The repository owns the SQL; this
    // normalization is retained here as the second layer of defence.
    const page = Math.max(1, Math.floor(Number(filters.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(filters.limit) || 20)));
    const offset = (page - 1) * limit;
    const { rows, total } = await withdrawalApplicationRepository.findAdminList({
      status: filters.status,
      assignedTo: filters.assignedTo,
      unassigned: filters.unassigned,
      overdue: filters.overdue,
      dueToday: filters.dueToday,
      search: filters.search,
      page,
      limit,
      offset,
    });
    return { data: rows, total, page, limit };
  },

  async getById(requestId: number) {
    const rows = await withdrawalApplicationRepository.findDetailById(requestId);
    if (!rows.length) throw new Error('Not found');
    return rows[0];
  },

  async assign(requestId: number, assignedTo: number, actorId: number) {
    await withdrawalApplicationRepository.assign(requestId, assignedTo);
    try { eventBusV2.emit('wallet:withdrawal-assigned' as any, { withdrawalId: requestId, assignedTo }); } catch {}
    recordAudit({ actorId, action: 'WITHDRAWAL.ASSIGN', entityType: 'withdrawal_request', entityId: requestId, afterState: { assignedTo } });
  },

  async listByUser(userId: number) {
    return withdrawalApplicationRepository.listByUser(userId);
  },

  async getStats() {
    const { pending, completed, rate, overdue, dueToday, avgTime, fastest, longest, total } =
      await withdrawalApplicationRepository.aggregateStats();
    return {
      pendingCount: Number(pending.cnt), pendingAmount: Number(pending.total),
      completedCount: Number(completed.cnt), completedAmount: Number(completed.total),
      approvalRate: Number(rate.pct),
      overdueCount: Number(overdue.cnt),
      dueTodayCount: Number(dueToday.cnt),
      avgResolutionMinutes: Number(avgTime.avg_minutes) || 0,
      fastestResolutionMinutes: Number(fastest.fastest) || 0,
      longestResolutionMinutes: Number(longest.longest) || 0,
      totalRequests: Number(total.cnt),
    };
  },

  async listAssignableAdmins() {
    return withdrawalApplicationRepository.findAssignableAdmins();
  },
};

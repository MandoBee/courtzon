import type { FastifyRequest, FastifyReply } from 'fastify';
import { ledgerService } from '../application/ledger.service.js';
import { ledgerRepository } from '../infrastructure/repositories/ledger.repository.js';
import { ledgerPresentationRepository } from '../infrastructure/repositories/ledger-presentation.repository.js';
import { RevenueQuerySchema, LedgerQuerySchema } from './ledger.dto.js';

export async function getRevenueHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = RevenueQuerySchema.parse(request.query);
  const data = await ledgerService.getRevenue(query.from, query.to);
  return reply.send({ data });
}

export async function getLedgerHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = LedgerQuerySchema.parse(request.query);
  const data = await ledgerRepository.findByDateRange(query.from, query.to, {
    accountType: query.accountType,
    accountCode: query.accountCode,
  });
  return reply.send({ data });
}

export async function getEntryHandler(request: FastifyRequest, reply: FastifyReply) {
  const { sourceType, sourceId } = request.params as any;
  const data = await ledgerRepository.findBySource(sourceType, Number(sourceId));
  return reply.send({ data });
}

export async function getWalletSummaryHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await ledgerPresentationRepository.getWalletSummary();
  const r = rows[0];
  return reply.send({
    data: {
      totalBalance: Number(r.total_balance),
      totalWallets: Number(r.total_wallets),
      currencyCode: 'EGP',
    },
  });
}

import type { FastifyRequest, FastifyReply } from 'fastify';
import { biPresentationRepository, type BiFilters } from '../infrastructure/repositories/bi-presentation.repository.js';

function qs(req: FastifyRequest): BiFilters {
  const q = req.query as Record<string, string | undefined>;
  return {
    dateFrom: q.dateFrom || undefined,
    dateTo: q.dateTo || undefined,
    kpiKey: q.kpiKey || undefined,
    organisationId: q.organisationId ? Number(q.organisationId) : undefined,
    branchId: q.branchId ? Number(q.branchId) : undefined,
    groupBy: q.groupBy || undefined,
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  };
}

export async function getExecutiveDashboardHandler(_req: FastifyRequest, reply: FastifyReply) {
  const rows = await biPresentationRepository.getExecutiveDashboard();

  return reply.send({
    data: {
      revenue: {
        last30d: Number(rows.revenue30d[0]?.total ?? 0),
        last7d: Number(rows.revenue7d[0]?.total ?? 0),
        today: Number(rows.revenueToday[0]?.total ?? 0),
      },
      bookings: {
        last30d: Number(rows.bookings30d[0]?.total ?? 0),
        last7d: Number(rows.bookings7d[0]?.total ?? 0),
        today: Number(rows.bookingsToday[0]?.total ?? 0),
      },
      activeUsers: Number(rows.activeUsers[0]?.total ?? 0),
      activeOrganisations: Number(rows.activeOrgs[0]?.total ?? 0),
      revenueTrend: rows.revenueTrend.map((r: any) => ({ month: r.month, total: Number(r.total) })),
      bookingTrend: rows.bookingTrend.map((r: any) => ({ date: r.date, total: Number(r.total) })),
      topOrgs: rows.topOrgs.map((r: any) => ({ id: r.id, organisationName: r.organisation_name, revenue: Number(r.revenue) })),
      userGrowth: rows.userGrowth.map((r: any) => ({ month: r.month, total: Number(r.total) })),
    },
  });
}

export async function getOrgDashboardHandler(req: FastifyRequest, reply: FastifyReply) {
  const { orgId } = req.params as { orgId: string };
  const rows = await biPresentationRepository.getOrganisationDashboard(orgId);

  return reply.send({
    data: {
      revenue: {
        last30d: Number(rows.revenue30d[0]?.total ?? 0),
        last7d: Number(rows.revenue7d[0]?.total ?? 0),
        today: Number(rows.revenueToday[0]?.total ?? 0),
      },
      bookings: {
        last30d: Number(rows.bookings30d[0]?.total ?? 0),
        last7d: Number(rows.bookings7d[0]?.total ?? 0),
        today: Number(rows.bookingsToday[0]?.total ?? 0),
      },
      revenueTrend: rows.revenueTrend.map((r: any) => ({ month: r.month, total: Number(r.total) })),
      bookingTrend: rows.bookingTrend.map((r: any) => ({ date: r.date, total: Number(r.total) })),
      userGrowth: rows.userGrowth.map((r: any) => ({ month: r.month, total: Number(r.total) })),
      branches: rows.branches.map((r: any) => ({ id: r.id, name: r.name, totalBookings: Number(r.total_bookings), revenue: Number(r.revenue) })),
      coachUtilization: rows.coachUtilization.map((r: any) => ({ id: r.id, coachName: r.coach_name, totalSessions: Number(r.total_sessions), availableDays: Number(r.available_days) })),
      courtUtilization: rows.courtUtilization.map((r: any) => ({ id: r.id, name: r.name, totalBookings: Number(r.total_bookings), availableSlots: Number(r.available_slots) })),
    },
  });
}

export async function getKPISnapshotsHandler(req: FastifyRequest, reply: FastifyReply) {
  const f = qs(req);
  const { rows, total } = await biPresentationRepository.listKpiSnapshots(f);
  return reply.send({ data: rows, total });
}

export async function exportReportHandler(req: FastifyRequest, reply: FastifyReply) {
  const { reportType } = req.params as { reportType: string };
  const f = qs(req);
  const report = await biPresentationRepository.getReport(reportType, f);

  if (!report) {
    return reply.status(400).send({ error: 'INVALID_REPORT_TYPE', message: `Unknown report type: ${reportType}` });
  }

  const csvHeader = report.headers.join(',');
  const csvRows = report.rows.map((row: any) =>
    report.headers.map((h) => {
      const val = row[h.toLowerCase().replace(/\s+/g, '_')] ?? row[h.toLowerCase()] ?? '';
      const str = String(val);
      return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str.replace(/"/g, '""')}"` : str;
    }).join(','),
  );

  const csv = [csvHeader, ...csvRows].join('\r\n');

  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="${reportType}-report.csv"`);
  return reply.send(csv);
}

export async function getWebVitalsHandler(req: FastifyRequest, reply: FastifyReply) {
  const f = qs(req);
  const vitals = await biPresentationRepository.getWebVitals(f);

  return reply.send({
    data: vitals.map((r: any) => ({
      date: r.date,
      avgLcp: Number(r.avg_lcp),
      avgCls: Number(r.avg_cls),
      avgFcp: Number(r.avg_fcp),
      sampleCount: Number(r.sample_count),
    })),
  });
}

export async function getClientErrorsHandler(req: FastifyRequest, reply: FastifyReply) {
  const f = qs(req);
  const errors = await biPresentationRepository.getClientErrors(f);

  return reply.send({
    data: errors.map((r: any) => ({
      errorMessage: r.error_message,
      errorStack: r.error_stack,
      errorType: r.error_type,
      frequency: Number(r.frequency),
      firstSeen: r.first_seen,
      lastSeen: r.last_seen,
    })),
  });
}

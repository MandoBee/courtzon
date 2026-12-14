import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import { ExportButton } from '../../../components/ui/ExportButton';
import { ExportCsvButton } from '../../../components/ui/ExportCsvButton';
import { apiDateRange } from '../../../utils/dateRange';
import { useCan } from '../../../hooks/useCan';
import { Can } from '../../../permissions/Can';

type ReportTab = 'revenue' | 'wallet' | 'settlements';
const RANGE_DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

export default function ReportCenterPage() {
  const navigate = useNavigate();
  const { can } = useCan();
  // Derived value, never an early return: hooks must run on every render.
  const canView = can('financial.reports.view');
  const [tab, setTab] = useState<ReportTab>('revenue');
  const [range, setRange] = useState('30d');

  const { from, to } = apiDateRange(RANGE_DAYS[range] || 30);

  const { data: revenue, isError: revenueError } = useQuery({
    queryKey: ['finance', 'revenue', from, to],
    queryFn: () => api.get('/admin/financial/revenue', { params: { from, to } }).then(r => r.data.data),
    enabled: canView && tab === 'revenue',
  });

  const { data: ledger, isError: ledgerError } = useQuery({
    queryKey: ['finance', 'ledger', from, to],
    queryFn: () => api.get('/admin/financial/ledger', { params: { from, to } }).then(r => r.data.data),
    enabled: canView && (tab === 'revenue' || tab === 'wallet'),
  });

  const { data: walletSummary, isError: walletError } = useQuery({
    queryKey: ['finance', 'wallet-summary'],
    queryFn: () => api.get('/admin/financial/wallet-summary').then(r => r.data.data),
    enabled: canView && tab === 'wallet',
  });

  const { data: settlements, isError: settlementsError } = useQuery({
    queryKey: ['finance', 'settlements'],
    // Use the same scoped unified-settlement collection that backs the CSV
    // export; /settlements is the legacy list and filters non-super-admins.
    queryFn: () => api.get('/unified-settlements').then(r => r.data?.data || r.data),
    enabled: canView && tab === 'settlements',
  });

  // Permission gate AFTER every hook (see P3-03 hook-order remediation).
  if (!canView) return null;

  // Phase 2J.3 — fail closed. React Query retains the last successful `data`
  // when a refetch fails, so a 401/403 after the initial load could keep cached
  // financial values on screen. Any error on the four finance queries renders
  // the unavailable state BEFORE any cached figures/rows are derived, so stale
  // financial data can never remain visible. Loading, empty and success states
  // are unchanged (this branch only runs on error).
  const hasError = revenueError || ledgerError || walletError || settlementsError;

  if (hasError) {
    return (
      <div className="space-y-2">
        <h1 className="text-xl font-bold text-[var(--color-text)]">Report Center</h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          Financial reports are unavailable. You may not have permission to view this data, or the service failed.
        </p>
      </div>
    );
  }

  const settlementList = Array.isArray(settlements) ? settlements : (settlements?.data || []);
  const entries = Array.isArray(ledger) ? ledger : [];
  const walletEntries = entries.filter((e: any) => e.account_code === '2100');
  const summary = revenue && typeof revenue === 'object' && !Array.isArray(revenue) ? revenue : null;
  const revenueAccounts = (summary?.byAccount || (Array.isArray(revenue) ? revenue : []))
    .filter((r: any) => r.classification === 'revenue' || r.classification === 'contraRevenue');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-[var(--color-text)]">Report Center</h1>
        <div className="flex gap-2">
          <button onClick={() => navigate('/admin/finance')} className="text-xs text-[var(--color-primary)] hover:underline">Dashboard</button>
          <button onClick={() => navigate('/admin/finance/ledger')} className="text-xs text-[var(--color-primary)] hover:underline">Ledger</button>
          {tab === 'settlements' ? (
            // F-15: settlements export must come from the server-side complete
            // dataset (/unified-settlements/export streams every matching
            // settlement), not the paginated first-page snapshot loaded for the
            // on-screen table.
            // D4 Expanded: settlement exports use the dedicated settlements.export
            // key (never reports.export). settlements.view is composed too because
            // the backend export route requires BOTH.
            <Can permission="settlements.view">
              <Can permission="settlements.export">
                <ExportCsvButton endpoint="/unified-settlements/export" filename="finance-settlements" label="Export CSV" />
              </Can>
            </Can>
          ) : (
            <ExportButton data={tab === 'revenue' ? (revenueAccounts.length ? revenueAccounts : entries) : [walletSummary || {}]}
              filename={`finance-${tab}-${from}-${to}`} permission="reports.export" />
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-[var(--color-bg)] rounded-lg p-1 w-fit">
        {(['revenue', 'wallet', 'settlements'] as ReportTab[]).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-1.5 text-sm rounded-md font-medium capitalize ${tab === t ? 'bg-[var(--color-surface)] shadow text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'}`}>
            {t}
          </button>
        ))}
      </div>

      {/* Range selector */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-[var(--color-text-muted)]">Range:</span>
        {Object.keys(RANGE_DAYS).map(r => (
          <button key={r} onClick={() => setRange(r)}
            className={`px-3 py-1 text-xs rounded-md font-medium ${range === r ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-bg)] text-[var(--color-text-muted)]'}`}>
            {r}
          </button>
        ))}
      </div>

      {/* Revenue Report */}
      {tab === 'revenue' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Total Revenue</p>
              <p className="text-2xl font-bold text-[var(--color-success-text)]">EGP {(summary ? Number(summary.revenue || 0) : revenueAccounts.reduce((s: number, r: any) => s + (r.classification === 'revenue' ? Number(r.total || 0) : 0), 0)).toLocaleString()}</p>
            </div>
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Total Expenses</p>
              <p className="text-2xl font-bold text-[var(--color-error-text)]">EGP {(summary ? Number(summary.expenses || 0) : entries.filter((e: any) => e.side === 'debit').reduce((s: number, e: any) => s + Number(e.amount || 0), 0)).toLocaleString()}</p>
            </div>
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Net Income</p>
              <p className="text-2xl font-bold text-[var(--color-text)]">EGP {(summary ? Number(summary.netIncome || 0) : 0).toLocaleString()}</p>
            </div>
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Transactions</p>
              <p className="text-2xl font-bold text-[var(--color-text)]">{summary ? Number(summary.transactions || 0) : revenueAccounts.reduce((s: number, r: any) => s + Number(r.count || 0), 0)}</p>
            </div>
          </div>

          <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text)] mb-4">Revenue Breakdown by Account</h2>
            {revenueAccounts.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)] text-center py-4">No data.</p>
            ) : (
              <div className="space-y-3">
                {revenueAccounts.map((r: any, i: number) => (
                  <div key={i} onClick={() => navigate(`/admin/finance/ledger?accountType=${r.account_type}`)}
                    className="flex items-center justify-between py-2 border-b border-[var(--color-border)] last:border-0 cursor-pointer hover:bg-[var(--color-bg)] -mx-5 px-5">
                    <div>
                      <p className="text-sm font-medium text-[var(--color-text)] capitalize">{r.account_type?.replace(/_/g, ' ')}</p>
                      <p className="text-xs text-[var(--color-text-muted)]">{r.side} · {r.count} entries{summary && r.classification ? ` · ${r.classification}` : ''}</p>
                    </div>
                    <p className="text-sm font-bold text-[var(--color-text)]">EGP {Number(r.total).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text)] mb-4">Recent Ledger Entries</h2>
            {entries.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)] text-center py-4">No ledger entries.</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)] text-xs">
                  <th className="text-left px-2 py-2">Date</th><th className="text-left px-2 py-2">Source</th><th className="text-left px-2 py-2">Account</th><th className="text-left px-2 py-2">Side</th><th className="text-right px-2 py-2">Amount</th>
                </tr></thead>
                <tbody>{entries.slice(0, 10).map((e: any, i: number) => (
                  <tr key={i} className="border-b border-[var(--color-border)] last:border-0">
                    <td className="px-2 py-2 text-xs text-[var(--color-text-muted)]">{new Date(e.entry_date || e.recorded_at).toLocaleDateString()}</td>
                    <td className="px-2 py-2 text-xs capitalize">{e.source_type?.replace(/_/g, ' ')} #{e.source_id}</td>
                    <td className="px-2 py-2 text-xs"><span className="font-mono text-[var(--color-text-muted)]">{e.account_code}</span> <span className="capitalize">{e.account_name}</span></td>
                    <td className="px-2 py-2"><span className={`text-xs px-1 py-0.5 rounded ${e.side === 'credit' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{e.side}</span></td>
                    <td className="px-2 py-2 text-right text-xs font-medium">{e.side === 'credit' ? '+' : '-'}EGP {Number(e.amount).toLocaleString()}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Wallet Report */}
      {tab === 'wallet' && (
        <div className="space-y-6">
          <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-6">
            {walletSummary ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full bg-blue-100 flex items-center justify-center text-2xl">💰</div>
                  <div>
                    <p className="text-lg font-bold text-[var(--color-text)]">EGP {Number(walletSummary.totalBalance).toLocaleString()}</p>
                    <p className="text-sm text-[var(--color-text-muted)]">Platform Wallet Liability · {walletSummary.totalWallets} wallets</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div><p className="text-xs text-[var(--color-text-muted)]">Currency</p><p className="text-sm font-medium">{walletSummary.currencyCode || 'EGP'}</p></div>
                  <div><p className="text-xs text-[var(--color-text-muted)]">Total Wallets</p><p className="text-sm font-medium">{walletSummary.totalWallets}</p></div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => navigate('/admin/finance/ledger?accountCode=2100')} className="text-xs text-[var(--color-primary)] hover:underline">View Wallet Ledger</button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)] text-center py-8">Loading wallet summary...</p>
            )}
          </div>

          <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text)] mb-4">Wallet Ledger Entries (Customer Wallet Liability, account 2100)</h2>
            {walletEntries.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)] text-center py-4">No wallet ledger entries.</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)] text-xs">
                  <th className="text-left px-2 py-2">Date</th><th className="text-left px-2 py-2">Side</th><th className="text-right px-2 py-2">Amount</th><th className="text-left px-2 py-2">Description</th>
                </tr></thead>
                <tbody>{walletEntries.slice(0, 20).map((e: any, i: number) => (
                  <tr key={i} className="border-b border-[var(--color-border)] last:border-0">
                    <td className="px-2 py-2 text-xs text-[var(--color-text-muted)]">{new Date(e.entry_date || e.recorded_at).toLocaleDateString()}</td>
                    <td className="px-2 py-2"><span className={`text-xs px-1 py-0.5 rounded ${e.side === 'credit' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{e.side}</span></td>
                    <td className="px-2 py-2 text-right text-xs font-medium">EGP {Number(e.amount).toLocaleString()}</td>
                    <td className="px-2 py-2 text-xs text-[var(--color-text-muted)]">{e.description || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Settlement Report */}
      {tab === 'settlements' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Total Settlements</p>
              <p className="text-2xl font-bold text-[var(--color-text)]">{settlementList.length}</p>
            </div>
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Pending</p>
              <p className="text-2xl font-bold text-[var(--color-warning-text)]">{settlementList.filter((s: any) => s.settlement_status === 'pending_approval').length}</p>
            </div>
            <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
              <p className="text-xs text-[var(--color-text-muted)]">Completed</p>
              <p className="text-2xl font-bold text-[var(--color-success-text)]">{settlementList.filter((s: any) => s.settlement_status === 'completed').length}</p>
            </div>
          </div>
          <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text)] mb-4">Settlement List</h2>
            {settlementList.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)] text-center py-4">No settlements found.</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)] text-xs">
                  <th className="text-left px-3 py-2">ID</th><th className="text-left px-3 py-2">Org</th><th className="text-left px-3 py-2">Status</th><th className="text-right px-3 py-2">Gross</th><th className="text-right px-3 py-2">Net</th><th className="text-left px-3 py-2">Date</th>
                </tr></thead>
                <tbody>{settlementList.map((s: any, i: number) => (
                  <tr key={i} className="border-b border-[var(--color-border)] last:border-0 cursor-pointer hover:bg-[var(--color-bg)]" onClick={() => navigate(`/admin/unified-settlements`)}>
                    <td className="px-3 py-2 text-xs">#{s.id}</td>
                    <td className="px-3 py-2 text-xs">{s.organisation_name || s.organisation_id}</td>
                    <td className="px-3 py-2"><span className={`text-xs px-1.5 py-0.5 rounded capitalize ${s.settlement_status === 'completed' ? 'bg-green-100 text-green-700' : s.settlement_status === 'pending_approval' ? 'bg-yellow-100 text-yellow-700' : 'bg-gray-100 text-gray-600'}`}>{s.settlement_status}</span></td>
                    <td className="px-3 py-2 text-right text-xs">EGP {Number(s.gross_amount || 0).toLocaleString()}</td>
                    <td className="px-3 py-2 text-right text-xs font-medium">EGP {Number(s.final_amount || s.net_amount || 0).toLocaleString()}</td>
                    <td className="px-3 py-2 text-xs text-[var(--color-text-muted)]">{new Date(s.created_at || s.requested_at).toLocaleDateString()}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

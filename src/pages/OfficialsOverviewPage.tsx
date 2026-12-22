import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Search } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import {
  computeFinancialStatements,
  computePerMemberProfitAndExpenses,
} from '../utils/ledgerEngine';
import { formatKES, round2 } from '../utils/formatters';
import { downloadCsv } from '../services/saccoService';

export function OfficialsOverviewPage() {
  const { activeTenant, activeTenantId, scoped } = useSacco();
  const [businessFilter, setBusinessFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const statements = useMemo(
    () => computeFinancialStatements(scoped.ledgerEntries, activeTenantId),
    [scoped.ledgerEntries, activeTenantId]
  );

  const memberPnL = useMemo(
    () =>
      computePerMemberProfitAndExpenses(
        scoped.ledgerEntries,
        scoped.members,
        scoped.memberGroups,
        scoped.guarantors,
        activeTenantId
      ),
    [scoped.ledgerEntries, scoped.members, scoped.memberGroups, scoped.guarantors, activeTenantId]
  );

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return memberPnL.rows.filter((r) => {
      if (businessFilter !== 'ALL' && r.businessName !== businessFilter) return false;
      if (
        q &&
        !r.memberName.toLowerCase().includes(q) &&
        !r.employeeCode.toLowerCase().includes(q) &&
        !r.businessName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [memberPnL.rows, businessFilter, searchTerm]);

  const filteredTotals = useMemo(
    () => ({
      bosa: round2(filteredRows.reduce((s, r) => s + r.bosaSavings, 0)),
      loans: round2(filteredRows.reduce((s, r) => s + r.activeLoanBalance, 0)),
      revenue: round2(filteredRows.reduce((s, r) => s + r.totalRevenueEarned, 0)),
      expenses: round2(filteredRows.reduce((s, r) => s + r.totalExpensesAllocated, 0)),
      netProfit: round2(filteredRows.reduce((s, r) => s + r.netProfitFromMember, 0)),
    }),
    [filteredRows]
  );

  // Monthly Revenue vs Expenses vs Net Profit Trend computed from ledger_entries
  const monthlyTrendData = useMemo(() => {
    const map = new Map<string, { month: string; revenue: number; expenses: number; netProfit: number }>();
    for (const e of scoped.ledgerEntries) {
      const m = e.entry_date.slice(0, 7);
      if (!map.has(m)) map.set(m, { month: m, revenue: 0, expenses: 0, netProfit: 0 });
      const row = map.get(m)!;
      if (
        e.account_type === 'SACCO_INTEREST_INCOME' ||
        e.account_type === 'SACCO_INSURANCE_FEE_INCOME' ||
        e.account_type === 'SACCO_TOPUP_FEE_INCOME'
      ) {
        row.revenue = round2(row.revenue + (e.direction === 'CREDIT' ? e.amount : -e.amount));
      } else if (e.account_type === 'SACCO_OPERATING_EXPENSE') {
        row.expenses = round2(row.expenses + (e.direction === 'DEBIT' ? e.amount : -e.amount));
      }
    }
    return Array.from(map.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((r) => ({ ...r, netProfit: round2(r.revenue - r.expenses) }));
  }, [scoped.ledgerEntries]);

  // Business Portfolio Breakdown (ASL, WSML, SONY LIMITED)
  const businessPortfolioData = useMemo(() => {
    return scoped.memberGroups.map((g) => {
      const rows = memberPnL.rows.filter((r) => r.businessName === g.name);
      return {
        business: g.name,
        bosaDeposits: round2(rows.reduce((s, r) => s + r.bosaSavings, 0)),
        activeLoans: round2(rows.reduce((s, r) => s + r.activeLoanBalance, 0)),
        netProfit: round2(rows.reduce((s, r) => s + r.netProfitFromMember, 0)),
      };
    });
  }, [scoped.memberGroups, memberPnL.rows]);

  const handleExportMemberPnL = () => {
    downloadCsv(
      `${activeTenant.name.toLowerCase().replace(/\s+/g, '_')}_per_member_profit_expense.csv`,
      [
        'Employee Code',
        'Member Name',
        'Business',
        'BOSA Savings (KES)',
        'Active Loan (KES)',
        'Revenue Earned (KES)',
        'Expenses Allocated (KES)',
        'Net Profit (KES)',
      ],
      [
        ...filteredRows.map((r) => [
          r.employeeCode,
          r.memberName,
          r.businessName,
          r.bosaSavings.toFixed(2),
          r.activeLoanBalance.toFixed(2),
          r.totalRevenueEarned.toFixed(2),
          r.totalExpensesAllocated.toFixed(2),
          r.netProfitFromMember.toFixed(2),
        ]),
        [
          'TOTAL',
          `${filteredRows.length} Members`,
          businessFilter === 'ALL' ? 'All Businesses' : businessFilter,
          filteredTotals.bosa.toFixed(2),
          filteredTotals.loans.toFixed(2),
          filteredTotals.revenue.toFixed(2),
          filteredTotals.expenses.toFixed(2),
          filteredTotals.netProfit.toFixed(2),
        ],
      ]
    );
  };

  const kpis = [
    {
      label: 'Total Member Deposits (BOSA)',
      value: formatKES(statements.memberBosaDeposits),
      meta: `${scoped.members.length} active members · Double-entry derived`,
    },
    {
      label: 'Total Share Capital',
      value: formatKES(statements.shareCapital),
      meta: 'Permanent member equity',
    },
    {
      label: 'Active Loan Book',
      value: formatKES(statements.loansReceivable),
      meta: `${scoped.loans.filter((l) => l.status === 'ACTIVE').length} active facilities`,
    },
    {
      label: 'Total Revenue (Interest + Fees)',
      value: formatKES(statements.totalRevenue),
      meta: `Interest ${formatKES(statements.interestIncome)} · Fees ${formatKES(
        statements.insuranceIncome + statements.topupIncome
      )}`,
    },
    {
      label: 'Total Expenses',
      value: formatKES(statements.totalExpenses),
      meta: `${scoped.expenses.filter((e) => e.status === 'APPROVED_AND_POSTED').length} posted · ${
        scoped.expenses.filter((e) => e.status === 'PENDING_EXEC_QUORUM').length
      } pending quorum`,
    },
    {
      label: 'Total Net Profit (Surplus)',
      value: formatKES(statements.netSurplus),
      meta: 'Revenue less approved expenses',
      highlight: true,
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Summary Grid */}
      <section aria-label="SACCO Financial KPI Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{k.label}</div>
            <div
              className={`mt-2 text-xl font-display font-bold font-mono-num ${
                k.highlight
                  ? 'text-emerald-800 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {k.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{k.meta}</div>
          </div>
        ))}
      </section>

      {/* Interactive Recharts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Monthly Revenue vs. Expenses vs. Net Profit
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aggregated strictly from posted immutable ledger lines (KES)
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthlyTrendData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value) => formatKES(Number(value ?? 0))}
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="revenue" name="Revenue" fill={activeTenant.primary_color} radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#D97706" radius={[4, 4, 0, 0]} />
                <Line
                  type="monotone"
                  dataKey="netProfit"
                  name="Net Profit"
                  stroke="#0F172A"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Employer Business Portfolio Breakdown
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              BOSA Deposits vs. Active Loan Book across {scoped.memberGroups.map((g) => g.name).join(', ')}
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={businessPortfolioData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="business" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value) => formatKES(Number(value ?? 0))}
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="bosaDeposits" name="BOSA Savings" fill={activeTenant.primary_color} radius={[4, 4, 0, 0]} />
                <Bar dataKey="activeLoans" name="Active Loan Book" fill="#64748B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* PER-MEMBER PROFIT & EXPENSE BREAKDOWN TABLE */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Per-Member Profit &amp; Expense Breakdown
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Revenue earned per member (loan interest + 3% insurance + 10% top-up fees) less direct &amp; allocated expenses.
            </p>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {['ALL', ...scoped.memberGroups.map((g) => g.name)].map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setBusinessFilter(grp)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    businessFilter === grp
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {grp === 'ALL' ? 'All Businesses' : grp}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search member"
                placeholder="Search member..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-40 pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              />
            </div>

            <button
              type="button"
              onClick={handleExportMemberPnL}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 font-medium">
                <th className="py-3 px-4">Member Name</th>
                <th className="py-3 px-4">Business</th>
                <th className="py-3 px-4 text-right">BOSA Savings</th>
                <th className="py-3 px-4 text-right">Active Loan</th>
                <th className="py-3 px-4 text-right">Revenue Earned from Member</th>
                <th className="py-3 px-4 text-right">Expenses Allocated / Direct</th>
                <th className="py-3 px-4 text-right">Net Profit from Member</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No members match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr key={r.memberId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{r.memberName}</div>
                      <div className="text-[11px] text-slate-500 font-mono-num">{r.employeeCode}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-medium">
                      {r.businessName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900 dark:text-slate-100">
                      {formatKES(r.bosaSavings)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700 dark:text-slate-300">
                      {formatKES(r.activeLoanBalance)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900 dark:text-slate-100">
                      {formatKES(r.totalRevenueEarned)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-amber-700 dark:text-amber-400">
                      {formatKES(r.totalExpensesAllocated)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-semibold ${
                        r.netProfitFromMember >= 0
                          ? 'text-emerald-800 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {formatKES(r.netProfitFromMember)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 font-semibold text-slate-900 dark:text-slate-100">
                <td className="py-3.5 px-4">Total ({filteredRows.length} Members)</td>
                <td className="py-3.5 px-4">
                  {businessFilter === 'ALL' ? 'ASL · WSML · SONY' : businessFilter}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-num">{formatKES(filteredTotals.bosa)}</td>
                <td className="py-3.5 px-4 text-right font-mono-num">{formatKES(filteredTotals.loans)}</td>
                <td className="py-3.5 px-4 text-right font-mono-num">{formatKES(filteredTotals.revenue)}</td>
                <td className="py-3.5 px-4 text-right font-mono-num text-amber-700 dark:text-amber-400">
                  {formatKES(filteredTotals.expenses)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-num text-emerald-800 dark:text-emerald-400">
                  {formatKES(filteredTotals.netProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}

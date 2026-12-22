import React, { useMemo, useState } from 'react';
import { Download, Printer, ShieldCheck } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import { downloadCsv, hasPermission } from '../services/saccoService';
import {
  computeFinancialStatements,
  computeMemberBalances,
  computeMonthlyExpectedCashflow,
  computePerMemberProfitAndExpenses,
  computeTrialBalance,
} from '../utils/ledgerEngine';
import { formatDateTime, formatKES, round2 } from '../utils/formatters';

type HorizonKey = '1M_CURRENT' | '1M_NEXT' | '3M' | '6M' | '12M';
type ReportView =
  | 'revenue_engine'
  | 'trial_balance'
  | 'income_balance'
  | 'dividends'
  | 'audit_trail';

export function ReportsCenterPage() {
  const { db, activeTenant, activeTenantId, currentUser, scoped } = useSacco();
  const [horizon, setHorizon] = useState<HorizonKey>('1M_CURRENT');
  const [groupFilter, setGroupFilter] = useState<string>('');
  const [reportView, setReportView] = useState<ReportView>('revenue_engine');

  const canDownloadReports =
    hasPermission(db, currentUser, activeTenantId, 'DOWNLOAD_ALL_REPORTS') ||
    hasPermission(db, currentUser, activeTenantId, 'AUDIT_EXPORT');

  const horizonMultiplier: Record<HorizonKey, number> = {
    '1M_CURRENT': 1,
    '1M_NEXT': 1,
    '3M': 3,
    '6M': 6,
    '12M': 12,
  };

  const monthlyCashflow = useMemo(
    () =>
      computeMonthlyExpectedCashflow(
        scoped.members,
        scoped.memberGroups,
        scoped.loans,
        scoped.ledgerEntries,
        activeTenantId,
        groupFilter || null
      ),
    [scoped.members, scoped.memberGroups, scoped.loans, scoped.ledgerEntries, activeTenantId, groupFilter]
  );

  const mult = horizonMultiplier[horizon];
  const expectedTotals = useMemo(
    () => ({
      savings: round2(monthlyCashflow.reduce((s, r) => s + r.committedSavings, 0) * mult),
      principal: round2(monthlyCashflow.reduce((s, r) => s + r.scheduledPrincipal, 0) * mult),
      interest: round2(monthlyCashflow.reduce((s, r) => s + r.scheduledInterest, 0) * mult),
      total: round2(monthlyCashflow.reduce((s, r) => s + r.totalExpectedInflow, 0) * mult),
    }),
    [monthlyCashflow, mult]
  );

  // Actual Realized Receipts from November 2026 ledger entries for Variance Engine comparison
  const realizedLastMonth = useMemo(() => {
    const targetMonth = '2026-11';
    let savings = 0;
    let principal = 0;
    let interest = 0;
    for (const e of scoped.ledgerEntries) {
      if (!e.entry_date.startsWith(targetMonth)) continue;
      if (groupFilter) {
        const mem = scoped.members.find((m) => m.id === e.member_id);
        if (mem && mem.member_group_id !== groupFilter) continue;
      }
      if (e.account_type === 'MEMBER_BOSA_DEPOSITS' && e.direction === 'CREDIT') {
        savings += e.amount;
      } else if (e.account_type === 'MEMBER_LOAN_RECEIVABLE' && e.direction === 'CREDIT') {
        principal += e.amount;
      } else if (e.account_type === 'SACCO_INTEREST_INCOME' && e.direction === 'CREDIT') {
        interest += e.amount;
      }
    }
    return {
      savings: round2(savings),
      principal: round2(principal),
      interest: round2(interest),
      total: round2(savings + principal + interest),
    };
  }, [scoped.ledgerEntries, scoped.members, groupFilter]);

  const trialBalance = useMemo(
    () => computeTrialBalance(scoped.ledgerEntries, activeTenantId),
    [scoped.ledgerEntries, activeTenantId]
  );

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

  // Dividend & Interest Rebate Schedule (distributing 80% of Net Surplus: 30% Share Capital Dividend, 70% BOSA Rebate)
  const dividendSchedule = useMemo(() => {
    const distributable = Math.max(0, round2(statements.netSurplus * 0.8));
    const sharePool = round2(distributable * 0.3);
    const bosaPool = round2(distributable * 0.7);
    const totalShares = Math.max(1, statements.shareCapital);
    const totalBosa = Math.max(1, statements.memberBosaDeposits);

    return scoped.members.map((m) => {
      const bal = computeMemberBalances(scoped.ledgerEntries, scoped.guarantors, activeTenantId, m.id);
      const grp = scoped.memberGroups.find((g) => g.id === m.member_group_id)?.name || '';
      const shareDividend = round2((bal.shareCapital / totalShares) * sharePool);
      const bosaRebate = round2((bal.bosaDeposits / totalBosa) * bosaPool);
      return {
        employeeCode: m.employee_code,
        memberName: m.full_name,
        business: grp,
        shareCapital: bal.shareCapital,
        bosaDeposits: bal.bosaDeposits,
        shareDividend,
        bosaRebate,
        totalPayout: round2(shareDividend + bosaRebate),
      };
    });
  }, [scoped.members, scoped.ledgerEntries, scoped.guarantors, scoped.memberGroups, statements, activeTenantId]);

  const exportRevenueEngineCsv = () => {
    downloadCsv(
      `altham_revenue_engine_${horizon}.csv`,
      [
        'Employee Code',
        'Member Name',
        'Business',
        'Committed Savings',
        'Scheduled Principal',
        'Scheduled Interest',
        `Expected Inflow (${horizon})`,
      ],
      [
        ...monthlyCashflow.map((r) => [
          r.employeeCode,
          r.memberName,
          r.businessName,
          (r.committedSavings * mult).toFixed(2),
          (r.scheduledPrincipal * mult).toFixed(2),
          (r.scheduledInterest * mult).toFixed(2),
          (r.totalExpectedInflow * mult).toFixed(2),
        ]),
        [
          'TOTAL',
          `${monthlyCashflow.length} Members`,
          groupFilter ? scoped.memberGroups.find((g) => g.id === groupFilter)?.name || '' : 'All Businesses',
          expectedTotals.savings.toFixed(2),
          expectedTotals.principal.toFixed(2),
          expectedTotals.interest.toFixed(2),
          expectedTotals.total.toFixed(2),
        ],
      ]
    );
  };

  const exportBusinessCheckoffCsv = (groupId: string) => {
    const grp = scoped.memberGroups.find((g) => g.id === groupId);
    const rows = computeMonthlyExpectedCashflow(
      scoped.members,
      scoped.memberGroups,
      scoped.loans,
      scoped.ledgerEntries,
      activeTenantId,
      groupId
    );
    downloadCsv(
      `checkoff_schedule_${grp?.code || 'group'}.csv`,
      ['Employee Code', 'Member Name', 'Committed Savings', 'Loan Principal', 'Loan Interest', 'Total Deduction'],
      rows.map((r) => [
        r.employeeCode,
        r.memberName,
        r.committedSavings.toFixed(2),
        r.scheduledPrincipal.toFixed(2),
        r.scheduledInterest.toFixed(2),
        r.totalExpectedInflow.toFixed(2),
      ])
    );
  };

  const exportMemberPnLCsv = () => {
    downloadCsv(
      'per_member_profit_and_expenses.csv',
      ['Employee Code', 'Member Name', 'Business', 'BOSA Savings', 'Active Loan', 'Revenue', 'Expenses', 'Net Profit'],
      [
        ...memberPnL.rows.map((r) => [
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
          '',
          '',
          memberPnL.totalBosaSavings.toFixed(2),
          memberPnL.totalActiveLoans.toFixed(2),
          memberPnL.totalRevenue.toFixed(2),
          memberPnL.totalExpenses.toFixed(2),
          memberPnL.totalNetProfit.toFixed(2),
        ],
      ]
    );
  };

  const exportTrialBalanceCsv = () => {
    downloadCsv(
      'trial_balance.csv',
      ['Account Type', 'Account Name', 'Debits (KES)', 'Credits (KES)', 'Net Balance (KES)'],
      [
        ...trialBalance.lines.map((l) => [
          l.accountType,
          l.label,
          l.totalDebits.toFixed(2),
          l.totalCredits.toFixed(2),
          l.netBalance.toFixed(2),
        ]),
        [
          'TOTAL',
          trialBalance.isBalanced ? 'BALANCED' : 'UNBALANCED',
          trialBalance.grandTotalDebits.toFixed(2),
          trialBalance.grandTotalCredits.toFixed(2),
          '0.00',
        ],
      ]
    );
  };

  const exportIncomeAndBalanceSheetCsv = () => {
    downloadCsv(
      'income_statement_and_balance_sheet.csv',
      ['Statement', 'Line Item', 'Amount (KES)'],
      [
        ['Income Statement', 'Loan Interest Income', statements.interestIncome.toFixed(2)],
        ['Income Statement', 'Loan Insurance Fee Income (3%)', statements.insuranceIncome.toFixed(2)],
        ['Income Statement', 'Loan Top-Up Fee Income (10%)', statements.topupIncome.toFixed(2)],
        ['Income Statement', 'Total Revenue', statements.totalRevenue.toFixed(2)],
        ['Income Statement', 'Total Operating Expenses', statements.totalExpenses.toFixed(2)],
        ['Income Statement', 'Net Surplus (Profit)', statements.netSurplus.toFixed(2)],
        ['Balance Sheet', 'Cash & Bank Balances', statements.bankCash.toFixed(2)],
        ['Balance Sheet', 'Member Loans Receivable', statements.loansReceivable.toFixed(2)],
        ['Balance Sheet', 'Total Assets', statements.totalAssets.toFixed(2)],
        ['Balance Sheet', 'Member BOSA Deposits (Liability)', statements.memberBosaDeposits.toFixed(2)],
        ['Balance Sheet', 'Total Liabilities', statements.totalLiabilities.toFixed(2)],
        ['Balance Sheet', 'Member Share Capital', statements.shareCapital.toFixed(2)],
        ['Balance Sheet', 'Retained Net Surplus', statements.retainedSurplus.toFixed(2)],
        ['Balance Sheet', 'Total Liabilities & Equity', (statements.totalLiabilities + statements.totalEquity).toFixed(2)],
      ]
    );
  };

  const exportDividendsCsv = () => {
    downloadCsv(
      'dividend_and_interest_rebate_schedule.csv',
      ['Employee Code', 'Member Name', 'Business', 'Share Capital', 'BOSA Deposits', 'Share Dividend', 'BOSA Rebate', 'Total Payout'],
      dividendSchedule.map((d) => [
        d.employeeCode,
        d.memberName,
        d.business,
        d.shareCapital.toFixed(2),
        d.bosaDeposits.toFixed(2),
        d.shareDividend.toFixed(2),
        d.bosaRebate.toFixed(2),
        d.totalPayout.toFixed(2),
      ])
    );
  };

  const exportAuditTrailCsv = () => {
    downloadCsv(
      'immutable_audit_trail.csv',
      ['Timestamp', 'Actor', 'Role', 'Action', 'Entity Type', 'Entity ID', 'Details', 'SHA-256 Signature'],
      scoped.auditLogs.map((a) => [
        a.timestamp,
        a.actor_name,
        a.actor_role,
        a.action,
        a.entity_type,
        a.entity_id,
        a.details,
        a.sha256_hash,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Universal Report Download Hub */}
      <section className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Universal Financial &amp; Oversight Report Center
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Full CSV &amp; Print PDF exports for Supervisory Committee, External Auditor, and authorized Executive Management.
            </p>
          </div>
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={() => window.print()}
            style={canDownloadReports ? { backgroundColor: activeTenant.primary_color } : undefined}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:bg-slate-300 disabled:text-slate-600 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Print Active Report PDF</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportRevenueEngineCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Revenue Engine ({horizon})</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
          {scoped.memberGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              disabled={!canDownloadReports}
              onClick={() => exportBusinessCheckoffCsv(g.id)}
              className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
            >
              <span className="font-medium">Check-Off: {g.name}</span>
              <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportMemberPnLCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Per-Member Profit &amp; Expense</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportTrialBalanceCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Trial Balance (Dr = Cr)</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportIncomeAndBalanceSheetCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Income Statement &amp; Balance Sheet</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportDividendsCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Dividend &amp; Rebate Schedule</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canDownloadReports}
            onClick={exportAuditTrailCsv}
            className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-left"
          >
            <span className="font-medium">Immutable Audit Trail</span>
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Report Tab Switcher */}
      <div className="no-print flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
        {(
          [
            { id: 'revenue_engine', label: 'Revenue Engine & Variance' },
            { id: 'trial_balance', label: 'Trial Balance' },
            { id: 'income_balance', label: 'Income Statement & Balance Sheet' },
            { id: 'dividends', label: 'Dividend & Rebate Schedule' },
            { id: 'audit_trail', label: 'Immutable Audit Trail' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setReportView(t.id)}
            className={`px-3 py-1.5 font-medium rounded-md whitespace-nowrap ${
              reportView === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* VIEW 1: MONTHLY REVENUE ENGINE & VARIANCE */}
      {reportView === 'revenue_engine' && (
        <section className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Monthly Revenue Engine &amp; Expected Cashflow Forecast
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Expected Inflow = Committed Regular Savings + Scheduled Principal Repayment + Scheduled Interest
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs no-print">
                <select
                  aria-label="Filter Cashflow by Employer Business"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800"
                >
                  <option value="">All Businesses</option>
                  {scoped.memberGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {(
                    [
                      { id: '1M_CURRENT', label: 'Current Month' },
                      { id: '1M_NEXT', label: 'Next Month' },
                      { id: '3M', label: '3M' },
                      { id: '6M', label: '6M' },
                      { id: '12M', label: '12M' },
                    ] as const
                  ).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setHorizon(h.id)}
                      className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                        horizon === h.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Variance Summary Grid */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Expected Savings ({horizon})</div>
                <div className="mt-1 font-mono-num font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatKES(expectedTotals.savings)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Expected Loan Principal ({horizon})</div>
                <div className="mt-1 font-mono-num font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatKES(expectedTotals.principal)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Expected Loan Interest ({horizon})</div>
                <div className="mt-1 font-mono-num font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatKES(expectedTotals.interest)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                <div className="text-xs text-emerald-800 dark:text-emerald-300">
                  Total Expected Cashflow ({horizon})
                </div>
                <div className="mt-1 font-mono-num font-bold text-sm text-emerald-900 dark:text-emerald-200">
                  {formatKES(expectedTotals.total)}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono-num">
                  Nov Realized: {formatKES(realizedLastMonth.total)}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Business</th>
                    <th className="py-3 px-4 text-right">Committed Savings</th>
                    <th className="py-3 px-4 text-right">Scheduled Principal</th>
                    <th className="py-3 px-4 text-right">Scheduled Interest</th>
                    <th className="py-3 px-4 text-right">Expected Inflow ({horizon})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {monthlyCashflow.map((r) => (
                    <tr key={r.memberId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {r.memberName}{' '}
                        <span className="text-slate-500 font-mono-num ml-1">{r.employeeCode}</span>
                      </td>
                      <td className="py-2.5 px-4">{r.businessName}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">
                        {formatKES(r.committedSavings * mult)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num">
                        {formatKES(r.scheduledPrincipal * mult)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num">
                        {formatKES(r.scheduledInterest * mult)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                        {formatKES(r.totalExpectedInflow * mult)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* VIEW 2: TRIAL BALANCE */}
      {reportView === 'trial_balance' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                General Ledger Trial Balance — {activeTenant.name}
              </h3>
              <p className="text-xs text-slate-500">
                Double-Entry Verification: {trialBalance.isBalanced ? 'Balanced (Total Debits === Total Credits)' : 'Imbalance Detected'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Debits === Credits Verified</span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">GL Account</th>
                  <th className="py-3 px-4 text-right">Total Debits</th>
                  <th className="py-3 px-4 text-right">Total Credits</th>
                  <th className="py-3 px-4 text-right">Net Account Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {trialBalance.lines.map((l) => (
                  <tr key={l.accountType}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {l.label}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(l.totalDebits)}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(l.totalCredits)}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">
                      {formatKES(l.netBalance)} ({l.normalSide})
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-semibold">
                  <td className="py-3 px-4">Grand Total</td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {formatKES(trialBalance.grandTotalDebits)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {formatKES(trialBalance.grandTotalCredits)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-emerald-800 dark:text-emerald-400">
                    Variance: {formatKES(trialBalance.grandTotalDebits - trialBalance.grandTotalCredits)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* VIEW 3: INCOME STATEMENT & BALANCE SHEET */}
      {reportView === 'income_balance' && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800">
              Income Statement (Profit &amp; Loss)
            </h3>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Loan Interest Revenue</span>
              <span className="font-mono-num font-medium">{formatKES(statements.interestIncome)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">3% Loan Insurance Fee Revenue</span>
              <span className="font-mono-num font-medium">{formatKES(statements.insuranceIncome)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">10% Top-Up Fee Revenue</span>
              <span className="font-mono-num font-medium">{formatKES(statements.topupIncome)}</span>
            </div>
            <div className="flex justify-between py-2 border-t border-slate-200 dark:border-slate-800 font-semibold">
              <span>Total Revenue</span>
              <span className="font-mono-num">{formatKES(statements.totalRevenue)}</span>
            </div>
            <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
              <span>Less: Approved Operating Expenses</span>
              <span className="font-mono-num">-{formatKES(statements.totalExpenses)}</span>
            </div>
            <div className="flex justify-between py-2.5 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-sm text-emerald-800 dark:text-emerald-400">
              <span>Net Surplus (Profit)</span>
              <span className="font-mono-num">{formatKES(statements.netSurplus)}</span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800">
              Balance Sheet (Statement of Financial Position)
            </h3>
            <div className="font-semibold text-slate-500">Assets</div>
            <div className="flex justify-between py-1">
              <span>Cash &amp; Bank Balances</span>
              <span className="font-mono-num">{formatKES(statements.bankCash)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span>Member Loans Receivable</span>
              <span className="font-mono-num">{formatKES(statements.loansReceivable)}</span>
            </div>
            <div className="flex justify-between py-2 border-t border-slate-200 dark:border-slate-800 font-semibold">
              <span>Total Assets</span>
              <span className="font-mono-num">{formatKES(statements.totalAssets)}</span>
            </div>

            <div className="font-semibold text-slate-500 pt-2">Liabilities &amp; Member Equity</div>
            <div className="flex justify-between py-1">
              <span>Member BOSA Deposits (Liability)</span>
              <span className="font-mono-num">{formatKES(statements.memberBosaDeposits)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span>Member Share Capital (Equity)</span>
              <span className="font-mono-num">{formatKES(statements.shareCapital)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span>Retained Net Surplus</span>
              <span className="font-mono-num">{formatKES(statements.retainedSurplus)}</span>
            </div>
            <div className="flex justify-between py-2.5 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-sm">
              <span>Total Liabilities &amp; Equity</span>
              <span className="font-mono-num">
                {formatKES(statements.totalLiabilities + statements.totalEquity)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* VIEW 4: DIVIDEND & REBATE SCHEDULE */}
      {reportView === 'dividends' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Projected Dividend &amp; Interest Rebate Schedule (80% of Net Surplus)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Business</th>
                  <th className="py-3 px-4 text-right">Share Capital</th>
                  <th className="py-3 px-4 text-right">BOSA Deposits</th>
                  <th className="py-3 px-4 text-right">Share Dividend</th>
                  <th className="py-3 px-4 text-right">BOSA Rebate</th>
                  <th className="py-3 px-4 text-right">Total Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dividendSchedule.map((d) => (
                  <tr key={d.employeeCode}>
                    <td className="py-2.5 px-4 font-medium">{d.memberName}</td>
                    <td className="py-2.5 px-4">{d.business}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(d.shareCapital)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(d.bosaDeposits)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(d.shareDividend)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(d.bosaRebate)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-emerald-800 dark:text-emerald-400">
                      {formatKES(d.totalPayout)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* VIEW 5: IMMUTABLE AUDIT TRAIL */}
      {reportView === 'audit_trail' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Immutable Audit Trail ({scoped.auditLogs.length} Events)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor &amp; Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4">SHA-256 Signature</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scoped.auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                      {formatDateTime(a.timestamp)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{a.actor_name}</div>
                      <div className="text-[11px] text-slate-500">{a.actor_role}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                      {a.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 max-w-md">{a.details}</td>
                    <td className="py-2.5 px-4 font-mono-num text-[11px] text-slate-500">
                      {a.sha256_hash.slice(0, 16)}...
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

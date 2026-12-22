import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Printer, ShieldAlert } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import {
  approveCheckoffBatchByExecutive,
  downloadCsv,
  generateCheckoffBatch,
  hasPermission,
  isExecutiveRole,
  updateMemberMaxDeduction,
  verifyCheckoffChequeByTreasurer,
} from '../services/saccoService';
import { formatKES, formatShortDate, round2 } from '../utils/formatters';
import { StatusIndicator } from '../components/StatusIndicator';

export function CheckoffPage() {
  const { db, activeTenant, activeTenantId, currentUser, scoped, runServiceAction } = useSacco();

  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    scoped.memberGroups[0]?.id || ''
  );
  const [periodMonth, setPeriodMonth] = useState('2026-12');
  const [activeBatchId, setActiveBatchId] = useState<string>(
    scoped.checkoffBatches[0]?.id || ''
  );

  // Treasurer Cheque Verification Inputs per batch
  const [chequeRef, setChequeRef] = useState('CHQ-KCB-904412');
  const [receivedAmt, setReceivedAmt] = useState('');

  // Max Deduction Edit State
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingMaxVal, setEditingMaxVal] = useState('');

  const canGenerate = hasPermission(db, currentUser, activeTenantId, 'GENERATE_CHECKOFF');
  const canVerifyBank = hasPermission(db, currentUser, activeTenantId, 'VERIFY_BANK_PAYMENTS');
  const canApproveExec =
    isExecutiveRole(currentUser.role_category) &&
    currentUser.role_category !== 'TREASURER' &&
    hasPermission(db, currentUser, activeTenantId, 'APPROVE_PAYMENTS_EXPENSES');
  const canSetMaxDed = hasPermission(db, currentUser, activeTenantId, 'SET_MAX_DEDUCTIONS');

  const activeBatch = useMemo(
    () =>
      scoped.checkoffBatches.find((b) => b.id === activeBatchId) ??
      scoped.checkoffBatches[0] ??
      null,
    [scoped.checkoffBatches, activeBatchId]
  );

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupId) return;
    runServiceAction(
      (cur) => generateCheckoffBatch(cur, currentUser, activeTenantId, selectedGroupId, periodMonth),
      'Generated monthly employer check-off deduction schedule.'
    );
  };

  const handleVerifyCheque = (batchId: string, expectedTotal: number) => {
    const amount = receivedAmt ? Number(receivedAmt) : expectedTotal;
    const ok = runServiceAction(
      (cur) =>
        verifyCheckoffChequeByTreasurer(
          cur,
          currentUser,
          activeTenantId,
          batchId,
          chequeRef,
          amount
        ),
      'Cheque receipt verified by Treasurer. Awaiting 2 Executive Management approvals.'
    );
    if (ok) {
      setReceivedAmt('');
    }
  };

  const handleApproveBatch = (batchId: string) => {
    runServiceAction(
      (cur) => approveCheckoffBatchByExecutive(cur, currentUser, activeTenantId, batchId),
      'Executive approval recorded for check-off batch.'
    );
  };

  const handleDownloadScheduleCsv = (batch: NonNullable<typeof activeBatch>) => {
    downloadCsv(
      `${batch.batch_code}_deduction_schedule.csv`,
      [
        'Employee Code',
        'Member Name',
        'Committed Monthly Savings (KES)',
        'Scheduled Loan Principal (KES)',
        'Scheduled Loan Interest (KES)',
        'Total Monthly Deduction (KES)',
      ],
      [
        ...batch.line_items.map((li) => [
          li.employee_code,
          li.member_name,
          li.committed_savings.toFixed(2),
          li.scheduled_loan_principal.toFixed(2),
          li.scheduled_loan_interest.toFixed(2),
          li.total_deduction.toFixed(2),
        ]),
        [
          'TOTAL',
          batch.member_group_name,
          batch.line_items.reduce((s, l) => s + l.committed_savings, 0).toFixed(2),
          batch.line_items.reduce((s, l) => s + l.scheduled_loan_principal, 0).toFixed(2),
          batch.line_items.reduce((s, l) => s + l.scheduled_loan_interest, 0).toFixed(2),
          batch.expected_total.toFixed(2),
        ],
      ]
    );
  };

  const handleSaveMaxDed = (memberId: string) => {
    const val = Number(editingMaxVal);
    if (!Number.isFinite(val) || val < 0) return;
    const ok = runServiceAction(
      (cur) => updateMemberMaxDeduction(cur, currentUser, activeTenantId, memberId, val),
      'Updated employee maximum monthly deduction cap.'
    );
    if (ok) setEditingMemberId(null);
  };

  return (
    <div className="space-y-6">
      {/* Generate Monthly Deductions per Employer Business */}
      <section className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Generate Employer Monthly Check-Off Schedule
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Produce payroll deduction schedules for ASL, WSML, or SONY LIMITED, verify cheque receipt by Treasurer, and post via 2 Executive Management approvals.
            </p>
          </div>

          <form onSubmit={handleGenerate} className="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label htmlFor="chk-group" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Employer Business
              </label>
              <select
                id="chk-group"
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              >
                {scoped.memberGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="chk-month" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payroll Month
              </label>
              <input
                id="chk-month"
                type="month"
                value={periodMonth}
                onChange={(e) => setPeriodMonth(e.target.value)}
                className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <button
              type="submit"
              disabled={!canGenerate}
              style={canGenerate ? { backgroundColor: activeTenant.primary_color } : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white rounded-lg disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>Generate Check-Off Schedule</span>
            </button>
          </form>
        </div>
      </section>

      {/* Check-Off Batches Queue & Verification Workflow */}
      <section className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
            Check-Off Batches &amp; Cheque Verification Queue ({scoped.checkoffBatches.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4">Batch Code</th>
                <th className="py-3 px-4">Business</th>
                <th className="py-3 px-4">Period</th>
                <th className="py-3 px-4 text-right">Expected Total</th>
                <th className="py-3 px-4">Cheque / Bank Ref</th>
                <th className="py-3 px-4">Workflow Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scoped.checkoffBatches.map((b) => {
                const isSelected = activeBatch?.id === b.id;
                const execCount = b.executive_approvals.length;
                const reqQuorum = activeTenant.executive_quorum_required || 2;
                const alreadySigned = b.executive_approvals.includes(currentUser.id);

                return (
                  <tr
                    key={b.id}
                    className={
                      isSelected
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      <button
                        type="button"
                        onClick={() => setActiveBatchId(b.id)}
                        className="underline decoration-slate-300 hover:decoration-slate-700"
                      >
                        {b.batch_code}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">
                      {b.member_group_name}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-400">
                      {b.period_month}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatKES(b.expected_total)}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-300">
                      {b.cheque_or_bank_ref ? (
                        <span>
                          {b.cheque_or_bank_ref} ({formatKES(b.received_amount ?? b.expected_total)})
                        </span>
                      ) : (
                        'Awaiting Cheque'
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {b.status === 'GENERATED_AWAITING_CHEQUE' && (
                        <StatusIndicator tone="amber" label="Awaiting Treasurer Bank Verification" />
                      )}
                      {b.status === 'BANK_VERIFIED_BY_TREASURER' && (
                        <StatusIndicator
                          tone="amber"
                          label={`Bank Verified · Exec Quorum ${execCount}/${reqQuorum}`}
                        />
                      )}
                      {b.status === 'APPROVED_AND_POSTED' && (
                        <StatusIndicator
                          tone="emerald"
                          label={`Posted (${formatShortDate(b.posted_at)})`}
                        />
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {b.status === 'GENERATED_AWAITING_CHEQUE' && (
                        <div className="inline-flex items-center gap-1.5">
                          {canVerifyBank ? (
                            <>
                              <input
                                type="text"
                                aria-label={`Cheque reference for ${b.batch_code}`}
                                placeholder="Cheque / Ref"
                                value={chequeRef}
                                onChange={(e) => setChequeRef(e.target.value)}
                                className="w-28 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs bg-white dark:bg-slate-800 font-mono-num"
                              />
                              <input
                                type="number"
                                aria-label={`Received amount for ${b.batch_code}`}
                                placeholder={String(b.expected_total)}
                                value={receivedAmt}
                                onChange={(e) => setReceivedAmt(e.target.value)}
                                className="w-24 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs bg-white dark:bg-slate-800 font-mono-num text-right"
                              />
                              <button
                                type="button"
                                onClick={() => handleVerifyCheque(b.id, b.expected_total)}
                                style={{ backgroundColor: activeTenant.primary_color }}
                                className="px-2.5 py-1 text-xs font-medium text-white rounded hover:opacity-90"
                              >
                                Verify Bank Receipt
                              </button>
                            </>
                          ) : (
                            <span className="text-slate-500">Treasurer Verification Required</span>
                          )}
                        </div>
                      )}

                      {b.status === 'BANK_VERIFIED_BY_TREASURER' && (
                        <div className="inline-flex items-center gap-2">
                          {canApproveExec && !alreadySigned ? (
                            <button
                              type="button"
                              onClick={() => handleApproveBatch(b.id)}
                              style={{ backgroundColor: activeTenant.primary_color }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white rounded-lg hover:opacity-90"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Approve ({execCount}/{reqQuorum})</span>
                            </button>
                          ) : alreadySigned ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Signed by You ({execCount}/{reqQuorum})
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Needs 2 Exec Approvals (excl. Treasurer)
                            </span>
                          )}
                        </div>
                      )}

                      {b.status === 'APPROVED_AND_POSTED' && (
                        <button
                          type="button"
                          onClick={() => setActiveBatchId(b.id)}
                          className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          View Schedule
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Batch Line-Item Deduction Schedule */}
      {activeBatch && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Employee Deduction Schedule — {activeBatch.batch_code} ({activeBatch.member_group_name})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Payroll Period {activeBatch.period_month} · {activeBatch.line_items.length} Employees · Total Expected {formatKES(activeBatch.expected_total)}
              </p>
            </div>
            <div className="flex items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => handleDownloadScheduleCsv(activeBatch)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Print PDF Schedule</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Employee Code</th>
                  <th className="py-3 px-4">Member Name</th>
                  <th className="py-3 px-4 text-right">Committed Monthly Savings</th>
                  <th className="py-3 px-4 text-right">Scheduled Loan Principal</th>
                  <th className="py-3 px-4 text-right">Scheduled Loan Interest</th>
                  <th className="py-3 px-4 text-right">Total Monthly Deduction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeBatch.line_items.map((li) => (
                  <tr key={li.member_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono-num text-slate-700 dark:text-slate-300">
                      {li.employee_code}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {li.member_name}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(li.committed_savings)}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(li.scheduled_loan_principal)}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatKES(li.scheduled_loan_interest)}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatKES(li.total_deduction)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-semibold">
                  <td colSpan={2} className="py-3 px-4">
                    Batch Total ({activeBatch.member_group_name})
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {formatKES(activeBatch.line_items.reduce((s, l) => s + l.committed_savings, 0))}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {formatKES(activeBatch.line_items.reduce((s, l) => s + l.scheduled_loan_principal, 0))}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {formatKES(activeBatch.line_items.reduce((s, l) => s + l.scheduled_loan_interest, 0))}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-emerald-800 dark:text-emerald-400">
                    {formatKES(activeBatch.expected_total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Treasurer Maximum Monthly Deduction Caps */}
      <section className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Treasurer Maximum Monthly Deduction Caps
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Members cannot raise regular monthly savings or take a loan/top-up if Committed Savings + Loan Installments exceed this limit.
            </p>
          </div>
          {!canSetMaxDed && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View Only (Treasurer Authority)</span>
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Business</th>
                <th className="py-3 px-4 text-right">Committed Savings</th>
                <th className="py-3 px-4 text-right">Active Installments</th>
                <th className="py-3 px-4 text-right">Max Monthly Deduction</th>
                <th className="py-3 px-4 text-right">Remaining Headroom</th>
                {canSetMaxDed && <th className="py-3 px-4 text-right">Edit Cap</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scoped.members.map((m) => {
                const grp = scoped.memberGroups.find((g) => g.id === m.member_group_id);
                const activeInst = round2(
                  scoped.loans
                    .filter((l) => l.member_id === m.id && l.status === 'ACTIVE')
                    .reduce((s, l) => s + l.monthly_installment, 0)
                );
                const headroom = round2(m.max_monthly_deduction - m.committed_monthly_savings - activeInst);
                const isEditing = editingMemberId === m.id;

                return (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{m.full_name}</span>
                      <span className="ml-2 text-slate-500 font-mono-num">{m.employee_code}</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{grp?.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(m.committed_monthly_savings)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatKES(activeInst)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                      {isEditing ? (
                        <input
                          type="number"
                          aria-label={`Max deduction for ${m.full_name}`}
                          value={editingMaxVal}
                          onChange={(e) => setEditingMaxVal(e.target.value)}
                          className="w-28 text-right border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                        />
                      ) : (
                        formatKES(m.max_monthly_deduction)
                      )}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono-num font-medium ${
                        headroom >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {formatKES(headroom)}
                    </td>
                    {canSetMaxDed && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveMaxDed(m.id)}
                              className="px-2.5 py-1 bg-[#064E3B] text-white rounded text-xs font-medium"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMemberId(null)}
                              className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemberId(m.id);
                              setEditingMaxVal(String(m.max_monthly_deduction));
                            }}
                            className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Set Cap
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

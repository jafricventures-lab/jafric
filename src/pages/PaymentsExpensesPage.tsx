import React, { useState } from 'react';
import { CheckCircle2, Plus, ShieldAlert } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import {
  approveExpenseByExecutive,
  approvePaymentByExecutive,
  hasPermission,
  isExecutiveRole,
  postManualPaymentByTreasurer,
  submitExpenseRecord,
  verifyPaymentByTreasurer,
} from '../services/saccoService';
import { ExpenseCategory, PendingPaymentPurpose } from '../types/sacco';
import { formatDateTime, formatKES } from '../utils/formatters';
import { SelfApprovalNotice, StatusIndicator } from '../components/StatusIndicator';

export function PaymentsExpensesPage() {
  const { db, activeTenant, activeTenantId, currentUser, scoped, runServiceAction } = useSacco();
  const [tab, setTab] = useState<'payments' | 'expenses'>('payments');

  // Manual Payment Form (Treasurer)
  const [showManualForm, setShowManualForm] = useState(false);
  const [pmMemberId, setPmMemberId] = useState(scoped.members[0]?.id || '');
  const [pmPurpose, setPmPurpose] = useState<PendingPaymentPurpose>('BOSA_SAVINGS');
  const [pmLoanId, setPmLoanId] = useState('');
  const [pmAmount, setPmAmount] = useState('');
  const [pmRef, setPmRef] = useState('');
  const [pmNotes, setPmNotes] = useState('');

  // Expense Form
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('BANK_CHARGES');
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expMemberId, setExpMemberId] = useState('');
  const [expReceipt, setExpReceipt] = useState('');

  const canVerifyPayments = hasPermission(db, currentUser, activeTenantId, 'VERIFY_BANK_PAYMENTS');
  const canRecordExpenses = hasPermission(db, currentUser, activeTenantId, 'RECORD_EXPENSES');
  const canApprovePayExp =
    currentUser.role_category !== 'CREDIT_COMMITTEE' &&
    isExecutiveRole(currentUser.role_category) &&
    hasPermission(db, currentUser, activeTenantId, 'APPROVE_PAYMENTS_EXPENSES');

  const isCreditCommittee = currentUser.role_category === 'CREDIT_COMMITTEE';
  const reqQuorum = activeTenant.executive_quorum_required || 2;

  const memberActiveLoans = scoped.loans.filter(
    (l) => l.member_id === pmMemberId && l.status === 'ACTIVE'
  );

  const handleManualPost = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = runServiceAction(
      (cur) =>
        postManualPaymentByTreasurer(cur, currentUser, activeTenantId, {
          member_id: pmMemberId,
          purpose: pmPurpose,
          loan_id: pmPurpose === 'LOAN_REPAYMENT' ? pmLoanId || memberActiveLoans[0]?.id || null : null,
          amount: Number(pmAmount),
          bank_ref: pmRef,
          notes: pmNotes,
        }),
      'Manual payment posted. Pending 2 Executive Management approvals before ledger posting.'
    );
    if (ok) {
      setShowManualForm(false);
      setPmAmount('');
      setPmRef('');
      setPmNotes('');
    }
  };

  const handleRecordExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = runServiceAction(
      (cur) =>
        submitExpenseRecord(cur, currentUser, activeTenantId, {
          category: expCategory,
          amount: Number(expAmount),
          description: expDesc,
          attributed_member_id: expMemberId || null,
          receipt_ref: expReceipt,
        }),
      'Expense submitted. Pending 2 Executive Management approvals.'
    );
    if (ok) {
      setShowExpenseForm(false);
      setExpAmount('');
      setExpDesc('');
      setExpReceipt('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Authority Notice & Segmented Tab Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Payments and Expenses Sections"
          className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'payments'}
            onClick={() => setTab('payments')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'payments'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            M-Pesa &amp; Manual Payments ({scoped.pendingPayments.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'expenses'}
            onClick={() => setTab('expenses')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'expenses'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Operating Expenses ({scoped.expenses.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'payments' && canVerifyPayments && (
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              style={{ backgroundColor: activeTenant.primary_color }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Post Manual Payment (Treasurer)</span>
            </button>
          )}
          {tab === 'expenses' && canRecordExpenses && (
            <button
              type="button"
              onClick={() => setShowExpenseForm((v) => !v)}
              style={{ backgroundColor: activeTenant.primary_color }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Record New Expense</span>
            </button>
          )}
        </div>
      </div>

      {isCreditCommittee && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Governance Boundary: Credit Committee appraises loans only and cannot verify payments or approve expenses.
          </span>
        </div>
      )}

      {/* TAB 1: PAYMENTS QUEUE */}
      {tab === 'payments' && (
        <div className="space-y-5">
          {showManualForm && (
            <form
              onSubmit={handleManualPost}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
            >
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Treasurer Manual Payment Posting (Maker-Checker: Requires 2 Executive Approvals)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1" htmlFor="pm-member">
                    Member
                  </label>
                  <select
                    id="pm-member"
                    value={pmMemberId}
                    onChange={(e) => setPmMemberId(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  >
                    {scoped.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({m.employee_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="pm-purpose">
                    Purpose
                  </label>
                  <select
                    id="pm-purpose"
                    value={pmPurpose}
                    onChange={(e) => setPmPurpose(e.target.value as PendingPaymentPurpose)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  >
                    <option value="BOSA_SAVINGS">BOSA Savings Deposit</option>
                    <option value="SHARE_CAPITAL">Share Capital Subscription</option>
                    <option value="LOAN_REPAYMENT">Loan Repayment</option>
                  </select>
                </div>
                {pmPurpose === 'LOAN_REPAYMENT' && (
                  <div>
                    <label className="block font-medium mb-1" htmlFor="pm-loan">
                      Target Active Loan
                    </label>
                    <select
                      id="pm-loan"
                      value={pmLoanId}
                      onChange={(e) => setPmLoanId(e.target.value)}
                      className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                    >
                      {memberActiveLoans.length === 0 ? (
                        <option value="">No active loans for member</option>
                      ) : (
                        memberActiveLoans.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.loan_number} ({l.product_name})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block font-medium mb-1" htmlFor="pm-amount">
                    Amount Received (KES)
                  </label>
                  <input
                    id="pm-amount"
                    type="number"
                    required
                    min="1"
                    value={pmAmount}
                    onChange={(e) => setPmAmount(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="pm-ref">
                    Bank / Slip Reference
                  </label>
                  <input
                    id="pm-ref"
                    type="text"
                    required
                    placeholder="e.g., KCB-SLIP-8821"
                    value={pmRef}
                    onChange={(e) => setPmRef(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="pm-notes">
                    Notes
                  </label>
                  <input
                    id="pm-notes"
                    type="text"
                    placeholder="Direct bank deposit"
                    value={pmNotes}
                    onChange={(e) => setPmNotes(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ backgroundColor: activeTenant.primary_color }}
                  className="px-4 py-2 font-semibold text-white rounded-lg"
                >
                  Submit Manual Payment
                </button>
              </div>
            </form>
          )}

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Date &amp; Source</th>
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Purpose</th>
                    <th className="py-3 px-4">M-Pesa / Bank Ref</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Approval State</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scoped.pendingPayments.map((p) => {
                    const member = scoped.members.find((m) => m.id === p.member_id);
                    const isSelf = Boolean(currentUser.member_id && currentUser.member_id === p.member_id);
                    const isSubmitterOrVerifier =
                      p.submitted_by_user_id === currentUser.id ||
                      p.treasurer_verified_by === currentUser.id;
                    const alreadySigned = p.executive_approvals.includes(currentUser.id);

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.source === 'MPESA_PAYBILL' ? 'M-Pesa Paybill' : 'Manual Bank Post'}
                          </div>
                          <div className="text-[11px] text-slate-500">{formatDateTime(p.created_at)}</div>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {member?.full_name}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {p.purpose.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                          {p.mpesa_or_bank_ref}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-semibold">
                          {formatKES(p.amount)}
                        </td>
                        <td className="py-3 px-4">
                          {p.status === 'PENDING_TREASURER_VERIFICATION' && (
                            <StatusIndicator tone="amber" label="Awaiting Treasurer Verification" />
                          )}
                          {p.status === 'TREASURER_VERIFIED_PENDING_EXEC' && (
                            <StatusIndicator
                              tone="amber"
                              label={`Pending Exec Quorum ${p.executive_approvals.length}/${reqQuorum}`}
                            />
                          )}
                          {p.status === 'POSTED_TO_LEDGER' && (
                            <StatusIndicator tone="emerald" label="Posted to Ledger" />
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isSelf && p.status !== 'POSTED_TO_LEDGER' ? (
                            <SelfApprovalNotice />
                          ) : p.status === 'PENDING_TREASURER_VERIFICATION' ? (
                            canVerifyPayments ? (
                              <button
                                type="button"
                                onClick={() =>
                                  runServiceAction(
                                    (cur) => verifyPaymentByTreasurer(cur, currentUser, activeTenantId, p.id),
                                    `Verified receipt ${p.mpesa_or_bank_ref}.`
                                  )
                                }
                                style={{ backgroundColor: activeTenant.primary_color }}
                                className="px-3 py-1.5 text-xs font-medium text-white rounded-lg"
                              >
                                Verify Receipt
                              </button>
                            ) : (
                              <span className="text-slate-500">Treasurer Verification</span>
                            )
                          ) : p.status === 'TREASURER_VERIFIED_PENDING_EXEC' ? (
                            canApprovePayExp && !isSubmitterOrVerifier && !alreadySigned ? (
                              <button
                                type="button"
                                onClick={() =>
                                  runServiceAction(
                                    (cur) => approvePaymentByExecutive(cur, currentUser, activeTenantId, p.id),
                                    `Executive approval recorded for ${p.mpesa_or_bank_ref}.`
                                  )
                                }
                                style={{ backgroundColor: activeTenant.primary_color }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white rounded-lg"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Approve ({p.executive_approvals.length}/{reqQuorum})</span>
                              </button>
                            ) : alreadySigned ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                Signed by You
                              </span>
                            ) : isSubmitterOrVerifier ? (
                              <span className="text-slate-500">Needs 2 Other Exec Officials</span>
                            ) : (
                              <span className="text-slate-500">Executive Management Only</span>
                            )
                          ) : (
                            <span className="text-slate-400">Finalized</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: EXPENSES */}
      {tab === 'expenses' && (
        <div className="space-y-5">
          {showExpenseForm && (
            <form
              onSubmit={handleRecordExpense}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
            >
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Record SACCO Expense (Requires 2 Executive Management Approvals)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1" htmlFor="exp-cat">
                    Expense Category
                  </label>
                  <select
                    id="exp-cat"
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  >
                    <option value="BANK_CHARGES">Bank &amp; Settlement Charges</option>
                    <option value="COMMITTEE_ALLOWANCES">Committee Sitting Allowances</option>
                    <option value="OPERATIONS_ADMIN">Operations &amp; Admin</option>
                    <option value="PRINTING_STATIONERY">Printing &amp; Stationery</option>
                    <option value="MEMBER_WELFARE_SUPPORT">Direct Member Welfare / Dispatch</option>
                    <option value="AUDIT_LEGAL_FEES">Audit &amp; Legal Fees</option>
                    <option value="SOFTWARE_INFRASTRUCTURE">Software Infrastructure</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="exp-amt">
                    Amount (KES)
                  </label>
                  <input
                    id="exp-amt"
                    type="number"
                    required
                    min="1"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="exp-rcp">
                    Receipt / Voucher Ref
                  </label>
                  <input
                    id="exp-rcp"
                    type="text"
                    required
                    placeholder="e.g., VCH-2026-130"
                    value={expReceipt}
                    onChange={(e) => setExpReceipt(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1" htmlFor="exp-desc">
                    Description
                  </label>
                  <input
                    id="exp-desc"
                    type="text"
                    required
                    placeholder="Describe purpose of expense"
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" htmlFor="exp-mem">
                    Optional Member Attribution
                  </label>
                  <select
                    id="exp-mem"
                    value={expMemberId}
                    onChange={(e) => setExpMemberId(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                  >
                    <option value="">General SACCO Overhead (Allocate Pro-Rata)</option>
                    {scoped.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        Direct Cost: {m.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpenseForm(false)}
                  className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ backgroundColor: activeTenant.primary_color }}
                  className="px-4 py-2 font-semibold text-white rounded-lg"
                >
                  Submit Expense for Approval
                </button>
              </div>
            </form>
          )}

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Category &amp; Description</th>
                    <th className="py-3 px-4">Attribution</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scoped.expenses.map((ex) => {
                    const attrMember = scoped.members.find((m) => m.id === ex.attributed_member_id);
                    const isSelf =
                      ex.submitted_by_user_id === currentUser.id ||
                      Boolean(currentUser.member_id && ex.attributed_member_id === currentUser.member_id);
                    const alreadySigned = ex.executive_approvals.includes(currentUser.id);

                    return (
                      <tr key={ex.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono-num">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{ex.expense_ref}</div>
                          <div className="text-[11px] text-slate-500">Receipt {ex.receipt_ref}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {ex.category.replace(/_/g, ' ')}
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">{ex.description}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {attrMember ? `Direct: ${attrMember.full_name}` : 'Pro-Rata Overhead'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-semibold">
                          {formatKES(ex.amount)}
                        </td>
                        <td className="py-3 px-4">
                          {ex.status === 'PENDING_EXEC_QUORUM' ? (
                            <StatusIndicator
                              tone="amber"
                              label={`Pending Exec Quorum ${ex.executive_approvals.length}/${reqQuorum}`}
                            />
                          ) : (
                            <StatusIndicator tone="emerald" label="Approved & Posted" />
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {ex.status === 'PENDING_EXEC_QUORUM' ? (
                            isSelf ? (
                              <SelfApprovalNotice />
                            ) : canApprovePayExp && !alreadySigned ? (
                              <button
                                type="button"
                                onClick={() =>
                                  runServiceAction(
                                    (cur) => approveExpenseByExecutive(cur, currentUser, activeTenantId, ex.id),
                                    `Approved expense ${ex.expense_ref}.`
                                  )
                                }
                                style={{ backgroundColor: activeTenant.primary_color }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white rounded-lg"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Approve ({ex.executive_approvals.length}/{reqQuorum})</span>
                              </button>
                            ) : alreadySigned ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                Signed by You
                              </span>
                            ) : (
                              <span className="text-slate-500">Executive Management Only</span>
                            )
                          ) : (
                            <span className="text-slate-400">Posted</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

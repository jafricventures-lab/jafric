import React, { useMemo, useState } from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import {
  acceptGuarantorPledge,
  approveLoanCreditStage2,
  approveLoanDisbursementStage3,
  hasPermission,
  isExecutiveRole,
} from '../services/saccoService';
import { LoanStatus } from '../types/sacco';
import { formatKES, formatShortDate } from '../utils/formatters';
import { computeLoanRemainingBalance } from '../utils/ledgerEngine';
import { buildGuarantorTrackerSummaries } from '../utils/guarantorEngine';
import { SelfApprovalNotice, StatusIndicator } from '../components/StatusIndicator';

export function LoansManagementPage() {
  const { db, activeTenant, activeTenantId, currentUser, scoped, runServiceAction } = useSacco();
  const [statusFilter, setStatusFilter] = useState<'ALL' | LoanStatus>('ALL');

  const canCreditAppraise = hasPermission(db, currentUser, activeTenantId, 'CREDIT_APPRAISAL');
  const canDisburseExec =
    isExecutiveRole(currentUser.role_category) &&
    hasPermission(db, currentUser, activeTenantId, 'DISBURSEMENT_SIGNOFF');

  const filteredLoans = useMemo(() => {
    if (statusFilter === 'ALL') return scoped.loans;
    return scoped.loans.filter((l) => l.status === statusFilter);
  }, [scoped.loans, statusFilter]);

  const guarantorSummaries = useMemo(
    () => buildGuarantorTrackerSummaries(scoped.guarantors, scoped.members, activeTenantId),
    [scoped.guarantors, scoped.members, activeTenantId]
  );

  const stageLabelMap: Record<LoanStatus, { label: string; tone: 'amber' | 'emerald' | 'slate' | 'red' }> = {
    STAGE_1_GUARANTORS: { label: 'Stage 1: Guarantors Pending', tone: 'amber' },
    STAGE_2_CREDIT_APPRAISAL: { label: 'Stage 2: Credit Appraisal', tone: 'amber' },
    STAGE_3_EXECUTIVE_DISBURSEMENT: { label: 'Stage 3: Executive Disbursement', tone: 'amber' },
    ACTIVE: { label: 'Active Repayment', tone: 'emerald' },
    SETTLED: { label: 'Settled', tone: 'slate' },
    REJECTED: { label: 'Rejected', tone: 'red' },
  };

  return (
    <div className="space-y-6">
      {/* Governance Rules Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
            Loan Appraisal &amp; Multi-Signature Disbursement Queue
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Stage 1: 100% Guarantor Acceptance · Stage 2: Credit Committee Appraisal ({activeTenant.credit_quorum_required} sign-offs) · Stage 3: Executive Disbursement Quorum ({activeTenant.executive_quorum_required} sign-offs).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'STAGE_1_GUARANTORS', label: 'Stage 1' },
              { id: 'STAGE_2_CREDIT_APPRAISAL', label: 'Stage 2 Credit' },
              { id: 'STAGE_3_EXECUTIVE_DISBURSEMENT', label: 'Stage 3 Exec' },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'SETTLED', label: 'Settled' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1.5 font-medium rounded-md whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* Loan Queue List */}
      <div className="space-y-4">
        {filteredLoans.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
            No loan facilities in this workflow stage.
          </div>
        ) : (
          filteredLoans.map((loan) => {
            const member = scoped.members.find((m) => m.id === loan.member_id);
            const grp = scoped.memberGroups.find((g) => g.id === member?.member_group_id);
            const remaining = computeLoanRemainingBalance(scoped.ledgerEntries, activeTenantId, loan.id);
            const isSelfApplicant = Boolean(currentUser.member_id && currentUser.member_id === loan.member_id);
            const loanGuarantors = guarantorSummaries.filter((g) => g.loanId === loan.id);
            const stageMeta = stageLabelMap[loan.status];

            const creditSigned = loan.credit_approvals.includes(currentUser.id);
            const execSigned = loan.executive_approvals.includes(currentUser.id);

            return (
              <article
                key={loan.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        {loan.loan_number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{loan.product_name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{grp?.name}</span>
                      <span aria-hidden="true">·</span>
                      <span>Due {formatShortDate(loan.due_date)}</span>
                    </div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 mt-1">
                      {member?.full_name} ({member?.employee_code})
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{loan.purpose}</p>
                  </div>

                  <div className="flex flex-col items-start lg:items-end gap-2">
                    <StatusIndicator tone={stageMeta.tone} label={stageMeta.label} />
                    {isSelfApplicant &&
                      (loan.status === 'STAGE_2_CREDIT_APPRAISAL' ||
                        loan.status === 'STAGE_3_EXECUTIVE_DISBURSEMENT') && <SelfApprovalNotice />}

                    {/* Stage 2 Action */}
                    {loan.status === 'STAGE_2_CREDIT_APPRAISAL' && !isSelfApplicant && (
                      <div className="flex items-center gap-2 text-xs">
                        {canCreditAppraise && !creditSigned ? (
                          <button
                            type="button"
                            onClick={() =>
                              runServiceAction(
                                (cur) => approveLoanCreditStage2(cur, currentUser, activeTenantId, loan.id),
                                `Credit appraisal recorded for ${loan.loan_number}.`
                              )
                            }
                            style={{ backgroundColor: activeTenant.primary_color }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white rounded-lg"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Credit Approve ({loan.credit_approvals.length}/{activeTenant.credit_quorum_required})
                            </span>
                          </button>
                        ) : creditSigned ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Appraised by You ({loan.credit_approvals.length}/{activeTenant.credit_quorum_required})
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            Credit Committee Quorum ({loan.credit_approvals.length}/{activeTenant.credit_quorum_required})
                          </span>
                        )}
                      </div>
                    )}

                    {/* Stage 3 Action */}
                    {loan.status === 'STAGE_3_EXECUTIVE_DISBURSEMENT' && !isSelfApplicant && (
                      <div className="flex items-center gap-2 text-xs">
                        {canDisburseExec && !execSigned ? (
                          <button
                            type="button"
                            onClick={() =>
                              runServiceAction(
                                (cur) => approveLoanDisbursementStage3(cur, currentUser, activeTenantId, loan.id),
                                `Executive disbursement sign-off recorded for ${loan.loan_number}.`
                              )
                            }
                            style={{ backgroundColor: activeTenant.primary_color }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white rounded-lg"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Disbursement Sign-off ({loan.executive_approvals.length}/{activeTenant.executive_quorum_required})
                            </span>
                          </button>
                        ) : execSigned ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Signed by You ({loan.executive_approvals.length}/{activeTenant.executive_quorum_required})
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            Executive Quorum ({loan.executive_approvals.length}/{activeTenant.executive_quorum_required})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Loan Financial Metrics Row */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Gross Principal</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatKES(loan.gross_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">3% Insurance Fee</div>
                    <div className="font-mono-num text-slate-700 dark:text-slate-300 mt-0.5">
                      {formatKES(loan.insurance_fee)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">10% Top-Up Fee</div>
                    <div className="font-mono-num text-slate-700 dark:text-slate-300 mt-0.5">
                      {formatKES(loan.topup_fee)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Net Cash Disbursed</div>
                    <div className="font-mono-num font-semibold text-emerald-800 dark:text-emerald-400 mt-0.5">
                      {formatKES(loan.net_disbursed_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {loan.product_code === 'ADVANCE' ? 'EOM Repayment' : 'Monthly Installment'}
                    </div>
                    <div className="font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatKES(loan.monthly_installment)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Ledger Remaining</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {loan.status === 'ACTIVE' || loan.status === 'SETTLED'
                        ? formatKES(remaining)
                        : 'Pending Disbursement'}
                    </div>
                  </div>
                </div>

                {/* Guarantors Breakdown if any */}
                {loanGuarantors.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      <Info className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>Guarantor Collateral &amp; Pro-Rata Release Status</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {loanGuarantors.map((g) => (
                        <div
                          key={g.pledgeId}
                          className="flex items-center justify-between gap-3 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 rounded-lg text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {g.guarantorName} ({g.sharePercent.toFixed(1)}%)
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              Pledged {formatKES(g.initialPledgeAmount)} · Released {formatKES(g.totalReleased)} · Locked{' '}
                              {formatKES(g.remainingLockedLien)}
                            </div>
                          </div>
                          {g.status === 'PENDING_ACCEPTANCE' ? (
                            <button
                              type="button"
                              onClick={() =>
                                runServiceAction(
                                  (cur) => acceptGuarantorPledge(cur, currentUser, activeTenantId, g.pledgeId),
                                  `Recorded guarantor acceptance for ${g.guarantorName}.`
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700 shrink-0"
                            >
                              Record Acceptance
                            </button>
                          ) : (
                            <span className="text-[11px] font-mono-num font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                              {g.releaseProgressPercent.toFixed(1)}% Released
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

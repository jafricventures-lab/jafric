import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, Landmark, PiggyBank, Smartphone, Users } from 'lucide-react';
import { useSacco } from '../context/SaccoContext';
import {
  acceptGuarantorPledge,
  applyForLoan,
  downloadCsv,
  submitMpesaPaymentByMember,
  updateMemberCommittedSavings,
} from '../services/saccoService';
import { LoanProductCode, PendingPaymentPurpose } from '../types/sacco';
import { formatKES, formatShortDate, round2 } from '../utils/formatters';
import { computeLoanRemainingBalance, computeMemberBalances } from '../utils/ledgerEngine';
import {
  calculateAdvanceTerms,
  calculateNormalLoanTerms,
  calculateNormalLoanTopUp,
  validateMaxMonthlyDeduction,
} from '../utils/loanEngine';
import { buildGuarantorTrackerSummaries, calculateDepositShortfall } from '../utils/guarantorEngine';
import { StatusIndicator } from '../components/StatusIndicator';

export function MemberPortalPage() {
  const { activeTenant, activeTenantId, currentUser, scoped, runServiceAction } = useSacco();

  const [previewMemberId, setPreviewMemberId] = useState<string>(
    currentUser.member_id || scoped.members[0]?.id || ''
  );

  const member = useMemo(() => {
    const targetId =
      currentUser.role_category === 'MEMBER' && currentUser.member_id
        ? currentUser.member_id
        : previewMemberId || currentUser.member_id || scoped.members[0]?.id;
    return scoped.members.find((m) => m.id === targetId) ?? scoped.members[0];
  }, [currentUser, previewMemberId, scoped.members]);

  const balances = useMemo(
    () =>
      member
        ? computeMemberBalances(scoped.ledgerEntries, scoped.guarantors, activeTenantId, member.id)
        : {
            shareCapital: 0,
            bosaDeposits: 0,
            fosaSavings: 0,
            loanBalance: 0,
            lockedGuarantees: 0,
            freeBosaDeposits: 0,
          },
    [scoped.ledgerEntries, scoped.guarantors, activeTenantId, member]
  );

  const memberGroup = scoped.memberGroups.find((g) => g.id === member?.member_group_id);
  const memberLoans = useMemo(
    () => scoped.loans.filter((l) => l.member_id === member?.id),
    [scoped.loans, member]
  );
  const activeNormalLoans = useMemo(
    () => memberLoans.filter((l) => l.status === 'ACTIVE' && l.product_code === 'NORMAL_LOAN'),
    [memberLoans]
  );
  const activeLoansAll = useMemo(
    () => memberLoans.filter((l) => l.status === 'ACTIVE'),
    [memberLoans]
  );

  // Regular Monthly Savings Adjustment State
  const [savingsInput, setSavingsInput] = useState<string>(
    String(member?.committed_monthly_savings ?? activeTenant.min_monthly_savings)
  );

  // Sync savingsInput when member switches
  React.useEffect(() => {
    if (member) {
      setSavingsInput(String(member.committed_monthly_savings));
    }
  }, [member?.id, member?.committed_monthly_savings]);

  // M-Pesa Paybill Code Submission Modal/Form
  const [showMpesaModal, setShowMpesaModal] = useState(false);
  const [mpPurpose, setMpPurpose] = useState<PendingPaymentPurpose>('BOSA_SAVINGS');
  const [mpLoanId, setMpLoanId] = useState<string>(activeLoansAll[0]?.id || '');
  const [mpAmount, setMpAmount] = useState('5000');
  const [mpCode, setMpCode] = useState('');

  // Loan Application & Top-Up Calculator State
  const [loanMode, setLoanMode] = useState<'NORMAL' | 'TOPUP' | 'ADVANCE'>('NORMAL');
  const [loanGrossInput, setLoanGrossInput] = useState('150000');
  const [loanTermInput, setLoanTermInput] = useState('18');
  const [settledLoanId, setSettledLoanId] = useState(activeNormalLoans[0]?.id || '');
  const [loanPurpose, setLoanPurpose] = useState('Personal development & investment');
  const [guarantorAllocations, setGuarantorAllocations] = useState<Record<string, string>>({});

  React.useEffect(() => {
    if (activeNormalLoans[0] && !settledLoanId) {
      setSettledLoanId(activeNormalLoans[0].id);
    }
  }, [activeNormalLoans, settledLoanId]);

  const activeInstallments = useMemo(
    () => round2(activeLoansAll.reduce((s, l) => s + l.monthly_installment, 0)),
    [activeLoansAll]
  );

  const savingsCapCheck = validateMaxMonthlyDeduction({
    committedMonthlySavings: Number(savingsInput) || 0,
    activeMonthlyLoanInstallments: activeInstallments,
    maxMonthlyDeduction: member?.max_monthly_deduction ?? activeTenant.default_max_monthly_deduction,
  });

  // Live Loan Calculation
  const selectedOldLoan = activeNormalLoans.find((l) => l.id === settledLoanId) ?? activeNormalLoans[0];
  const oldLoanRemaining = selectedOldLoan
    ? computeLoanRemainingBalance(scoped.ledgerEntries, activeTenantId, selectedOldLoan.id)
    : 0;

  const grossAmountNum = Math.max(0, Number(loanGrossInput) || 0);
  const termNum = Math.max(1, Math.min(activeTenant.max_loan_term_months, Number(loanTermInput) || 12));

  const normalCalc = useMemo(
    () =>
      calculateNormalLoanTerms(
        grossAmountNum,
        termNum,
        activeTenant.normal_loan_monthly_interest_rate,
        activeTenant.insurance_rate
      ),
    [grossAmountNum, termNum, activeTenant]
  );

  const topUpCalc = useMemo(
    () =>
      calculateNormalLoanTopUp({
        memberBosaDeposits: balances.bosaDeposits,
        normalLoanMultiplier: activeTenant.normal_loan_multiplier,
        newGrossLoanAmount: grossAmountNum,
        remainingLoanBalance: oldLoanRemaining,
        termMonths: termNum,
        monthlyInterestRate: activeTenant.normal_loan_monthly_interest_rate,
        insuranceRate: activeTenant.insurance_rate,
        topUpFeeRate: activeTenant.topup_fee_rate,
      }),
    [balances.bosaDeposits, grossAmountNum, oldLoanRemaining, termNum, activeTenant]
  );

  const advanceCalc = useMemo(
    () =>
      calculateAdvanceTerms(
        grossAmountNum,
        new Date().toISOString(),
        activeTenant.advance_interest_rate,
        activeTenant.insurance_rate
      ),
    [grossAmountNum, activeTenant]
  );

  const newInstallmentForCap =
    loanMode === 'ADVANCE'
      ? advanceCalc.totalRepayableAtMonthEnd
      : loanMode === 'TOPUP'
        ? topUpCalc.newMonthlyInstallment
        : normalCalc.monthlyInstallment;

  const existingInstallmentsExcludingSettled = useMemo(
    () =>
      round2(
        activeLoansAll
          .filter((l) => !(loanMode === 'TOPUP' && selectedOldLoan && l.id === selectedOldLoan.id))
          .reduce((s, l) => s + l.monthly_installment, 0)
      ),
    [activeLoansAll, loanMode, selectedOldLoan]
  );

  const loanCapCheck = validateMaxMonthlyDeduction({
    committedMonthlySavings: member?.committed_monthly_savings ?? 0,
    activeMonthlyLoanInstallments: existingInstallmentsExcludingSettled,
    additionalMonthlyInstallment: newInstallmentForCap,
    maxMonthlyDeduction: member?.max_monthly_deduction ?? activeTenant.default_max_monthly_deduction,
  });

  const shortfall = calculateDepositShortfall(grossAmountNum, balances.freeBosaDeposits);
  const pledgeEntries = Object.entries(guarantorAllocations)
    .map(([gId, amt]) => ({ guarantor_member_id: gId, amount: round2(Number(amt) || 0) }))
    .filter((p) => p.amount > 0);
  const totalPledged = round2(pledgeEntries.reduce((s, p) => s + p.amount, 0));

  // Guarantor Tracker Data
  const allSummaries = useMemo(
    () => buildGuarantorTrackerSummaries(scoped.guarantors, scoped.members, activeTenantId),
    [scoped.guarantors, scoped.members, activeTenantId]
  );

  const myLoanIds = new Set(memberLoans.map((l) => l.id));
  const guaranteesSecuringMyLoans = allSummaries.filter((g) => myLoanIds.has(g.loanId));
  const loansIHaveGuaranteed = allSummaries.filter((g) => g.guarantorMemberId === member?.id);

  const memberPendingPayments = useMemo(
    () => scoped.pendingPayments.filter((p) => p.member_id === member?.id),
    [scoped.pendingPayments, member]
  );

  const memberLedger = useMemo(
    () =>
      scoped.ledgerEntries
        .filter((e) => e.member_id === member?.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [scoped.ledgerEntries, member]
  );

  if (!member) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm">
        No member profile found for this SACCO tenant.
      </div>
    );
  }

  const handleSaveMonthlySavings = (e: React.FormEvent) => {
    e.preventDefault();
    runServiceAction(
      (cur) =>
        updateMemberCommittedSavings(cur, currentUser, activeTenantId, member.id, Number(savingsInput)),
      `Updated Regular Monthly Savings to ${formatKES(Number(savingsInput))}.`
    );
  };

  const handleSubmitMpesa = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = runServiceAction(
      (cur) =>
        submitMpesaPaymentByMember(cur, currentUser, activeTenantId, {
          member_id: member.id,
          purpose: mpPurpose,
          loan_id: mpPurpose === 'LOAN_REPAYMENT' ? mpLoanId || activeLoansAll[0]?.id || null : null,
          amount: Number(mpAmount),
          mpesa_code: mpCode,
        }),
      `M-Pesa confirmation ${mpCode.toUpperCase()} submitted for Treasurer verification.`
    );
    if (ok) {
      setShowMpesaModal(false);
      setMpCode('');
    }
  };

  const handleApplyLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const productCode: LoanProductCode = loanMode === 'ADVANCE' ? 'ADVANCE' : 'NORMAL_LOAN';
    const ok = runServiceAction(
      (cur) =>
        applyForLoan(cur, currentUser, activeTenantId, {
          member_id: member.id,
          product_code: productCode,
          gross_amount: grossAmountNum,
          term_months: termNum,
          purpose: loanPurpose,
          is_topup: loanMode === 'TOPUP',
          settled_loan_id: loanMode === 'TOPUP' ? selectedOldLoan?.id || null : null,
          guarantor_pledges: pledgeEntries,
        }),
      'Loan application submitted successfully.'
    );
    if (ok) {
      setGuarantorAllocations({});
    }
  };

  return (
    <div className="space-y-6">
      {/* Member Identity & M-Pesa Primary CTA */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {member.member_number} · {member.employee_code} · {memberGroup?.name} · KRA PIN {member.kra_pin}
          </div>
          <h2 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100 mt-0.5">
            Welcome, {member.full_name}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {currentUser.role_category !== 'MEMBER' && (
            <select
              aria-label="Preview Member Profile"
              value={member.id}
              onChange={(e) => setPreviewMemberId(e.target.value)}
              className="text-xs border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
            >
              {scoped.members.map((m) => (
                <option key={m.id} value={m.id}>
                  Viewing: {m.full_name} ({m.employee_code})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowMpesaModal(true)}
            style={{ backgroundColor: activeTenant.primary_color }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-lg hover:opacity-95 whitespace-nowrap"
          >
            <Smartphone className="w-4 h-4" aria-hidden="true" />
            <span>Pay via M-Pesa / Extra Cash</span>
          </button>
        </div>
      </section>

      {/* 4 Derived Member KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Share Capital</div>
          <div className="mt-2 text-xl font-display font-bold font-mono-num">{formatKES(balances.shareCapital)}</div>
          <div className="mt-1 text-xs text-slate-500">Permanent member equity</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">BOSA Deposits</div>
          <div className="mt-2 text-xl font-display font-bold font-mono-num">{formatKES(balances.bosaDeposits)}</div>
          <div className="mt-1 text-xs text-slate-500">
            Loan limit ({activeTenant.normal_loan_multiplier}x): {formatKES(balances.bosaDeposits * activeTenant.normal_loan_multiplier)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Free BOSA Available</div>
          <div className="mt-2 text-xl font-display font-bold font-mono-num text-emerald-800 dark:text-emerald-400">
            {formatKES(balances.freeBosaDeposits)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            Locked for guarantees: {formatKES(balances.lockedGuarantees)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Loan Balance</div>
          <div className="mt-2 text-xl font-display font-bold font-mono-num">{formatKES(balances.loanBalance)}</div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            Monthly installments: {formatKES(activeInstallments)}
          </div>
        </div>
      </section>

      {/* Row: Adjustable Regular Monthly Savings + M-Pesa Submissions Status */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Adjustable Regular Monthly Savings */}
        <form
          onSubmit={handleSaveMonthlySavings}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2">
            <PiggyBank className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Adjust Regular Monthly Check-Off Savings
            </h3>
          </div>
          <p className="text-slate-500 dark:text-slate-400">
            Minimum required is {formatKES(activeTenant.min_monthly_savings)}. Total monthly deduction (Savings + Active Loan Installments) cannot exceed Treasurer&apos;s cap of {formatKES(member.max_monthly_deduction)}.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor="mem-monthly-savings" className="block font-medium mb-1">
                Committed Monthly Savings (KES)
              </label>
              <input
                id="mem-monthly-savings"
                type="number"
                min={activeTenant.min_monthly_savings}
                step="100"
                value={savingsInput}
                onChange={(e) => setSavingsInput(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <button
              type="submit"
              disabled={!savingsCapCheck.isWithinCap || Number(savingsInput) < activeTenant.min_monthly_savings}
              style={{ backgroundColor: activeTenant.primary_color }}
              className="py-2.5 px-4 font-semibold text-white rounded-lg disabled:opacity-40"
            >
              Update Monthly Savings
            </button>
          </div>
          <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 font-mono-num">
            <span>Projected Payroll Deduction: {formatKES(savingsCapCheck.projectedTotalDeduction)}</span>
            <span
              className={
                savingsCapCheck.isWithinCap
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-red-700 dark:text-red-400 font-semibold'
              }
            >
              {savingsCapCheck.isWithinCap
                ? `Headroom: ${formatKES(savingsCapCheck.remainingHeadroom)}`
                : `Exceeds Cap by ${formatKES(Math.abs(savingsCapCheck.remainingHeadroom))}`}
            </span>
          </div>
        </form>

        {/* M-Pesa Paybill Instructions & Recent Submissions */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              M-Pesa Paybill Details &amp; Submitted Codes
            </h3>
            <button
              type="button"
              onClick={() => setShowMpesaModal(true)}
              className="font-semibold underline text-emerald-800 dark:text-emerald-400"
            >
              Submit New Code
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 font-mono-num">
            <div>
              <div className="text-[11px] text-slate-500">Paybill Number</div>
              <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{activeTenant.paybill_number}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Account Number</div>
              <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{activeTenant.account_number}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Account Name</div>
              <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                {activeTenant.account_display_name}
              </div>
            </div>
          </div>

          <div className="space-y-2 max-h-36 overflow-y-auto">
            {memberPendingPayments.length === 0 ? (
              <p className="text-slate-500 py-2">No M-Pesa submissions recorded yet.</p>
            ) : (
              memberPendingPayments.map((pp) => (
                <div
                  key={pp.id}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                >
                  <div>
                    <span className="font-mono-num font-semibold">{pp.mpesa_or_bank_ref}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span>{pp.purpose.replace('_', ' ')}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="font-mono-num">{formatKES(pp.amount)}</span>
                  </div>
                  <StatusIndicator
                    tone={pp.status === 'POSTED_TO_LEDGER' ? 'emerald' : 'amber'}
                    label={
                      pp.status === 'PENDING_TREASURER_VERIFICATION'
                        ? 'Treasurer Verify'
                        : pp.status === 'TREASURER_VERIFIED_PENDING_EXEC'
                          ? `Exec Quorum ${pp.executive_approvals.length}/2`
                          : 'Posted'
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* LOAN APPLICATION & LIVE TOP-UP CALCULATOR */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                Loan Application &amp; Live Top-Up / Advance Calculator
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeTenant.name} offers Normal Loan ({activeTenant.normal_loan_multiplier}x BOSA, max {activeTenant.max_loan_term_months}m, 1% reducing balance, 3% insurance) and Advance (10% interest, 3% insurance, repaid end-of-month).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs shrink-0">
            <button
              type="button"
              onClick={() => setLoanMode('NORMAL')}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                loanMode === 'NORMAL'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Normal Loan
            </button>
            <button
              type="button"
              disabled={activeNormalLoans.length === 0}
              onClick={() => setLoanMode('TOPUP')}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap disabled:opacity-40 ${
                loanMode === 'TOPUP'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Normal Loan Top-Up
            </button>
            <button
              type="button"
              onClick={() => {
                setLoanMode('ADVANCE');
                setLoanGrossInput('20000');
              }}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                loanMode === 'ADVANCE'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Advance (EOM)
            </button>
          </div>
        </div>

        <form onSubmit={handleApplyLoan} className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          {/* Left Inputs */}
          <div className="lg:col-span-6 space-y-4">
            {loanMode === 'TOPUP' && (
              <div>
                <label htmlFor="loan-old-select" className="block font-medium mb-1">
                  Active Loan to Settle via Top-Up
                </label>
                <select
                  id="loan-old-select"
                  value={settledLoanId}
                  onChange={(e) => setSettledLoanId(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                >
                  {activeNormalLoans.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.loan_number} — Remaining {formatKES(computeLoanRemainingBalance(scoped.ledgerEntries, activeTenantId, l.id))}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="loan-gross-input" className="block font-medium mb-1">
                  Requested Gross Amount (KES)
                </label>
                <input
                  id="loan-gross-input"
                  type="number"
                  min="1000"
                  required
                  value={loanGrossInput}
                  onChange={(e) => setLoanGrossInput(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                />
              </div>

              {loanMode !== 'ADVANCE' ? (
                <div>
                  <label htmlFor="loan-term-input" className="block font-medium mb-1">
                    Repayment Term (1–{activeTenant.max_loan_term_months} Months)
                  </label>
                  <input
                    id="loan-term-input"
                    type="number"
                    min="1"
                    max={activeTenant.max_loan_term_months}
                    value={loanTermInput}
                    onChange={(e) => setLoanTermInput(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-medium mb-1">Auto-Set Due Date (Month End)</label>
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-slate-50 dark:bg-slate-800 font-mono-num font-semibold">
                    {advanceCalc.dueDateIso}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="loan-purpose" className="block font-medium mb-1">
                Loan Purpose
              </label>
              <input
                id="loan-purpose"
                type="text"
                required
                value={loanPurpose}
                onChange={(e) => setLoanPurpose(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              />
            </div>

            {/* Guarantor Selection when Deposit Shortfall > 0 */}
            {shortfall > 0 && (
              <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 space-y-2.5">
                <div className="flex items-center justify-between font-medium text-amber-900 dark:text-amber-200">
                  <span>Deposit Shortfall Requiring Guarantors</span>
                  <span className="font-mono-num font-bold">{formatKES(shortfall)}</span>
                </div>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  Select fellow members to pledge 100% of the shortfall ({formatKES(totalPledged)} / {formatKES(shortfall)} pledged):
                </p>
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {scoped.members
                    .filter((m) => m.id !== member.id)
                    .map((peer) => {
                      const peerBal = computeMemberBalances(
                        scoped.ledgerEntries,
                        scoped.guarantors,
                        activeTenantId,
                        peer.id
                      );
                      return (
                        <div key={peer.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {peer.full_name} (Free: {formatKES(peerBal.freeBosaDeposits)})
                          </span>
                          <input
                            type="number"
                            min="0"
                            max={peerBal.freeBosaDeposits}
                            placeholder="0"
                            aria-label={`Guarantor pledge from ${peer.full_name}`}
                            value={guarantorAllocations[peer.id] || ''}
                            onChange={(e) =>
                              setGuarantorAllocations({
                                ...guarantorAllocations,
                                [peer.id]: e.target.value,
                              })
                            }
                            className="w-28 text-right border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800 font-mono-num"
                          />
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={
                !loanCapCheck.isWithinCap ||
                (shortfall > 0 && totalPledged + 0.01 < shortfall) ||
                (loanMode === 'TOPUP' && (!topUpCalc.isWithinBosaEligibility || !topUpCalc.isPositivePayout))
              }
              style={{ backgroundColor: activeTenant.primary_color }}
              className="w-full py-2.5 px-4 font-semibold text-white rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Submit {loanMode === 'ADVANCE' ? 'Advance' : loanMode === 'TOPUP' ? 'Normal Loan Top-Up' : 'Normal Loan'} Application
            </button>
          </div>

          {/* Right Live Breakdown Card */}
          <div className="lg:col-span-6 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
            {loanMode === 'TOPUP' ? (
              <>
                <h4 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Live Normal Loan Top-Up 5-Line Breakdown
                </h4>
                <div className="space-y-2 font-mono-num">
                  <div className="flex justify-between py-1 border-b border-slate-200 dark:border-slate-700">
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      1. Eligible Gross Loan ({activeTenant.normal_loan_multiplier}x BOSA Deposits)
                    </span>
                    <span className="font-semibold">{formatKES(topUpCalc.eligibleGrossLoan)}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      New Gross Loan Requested
                    </span>
                    <span className="font-semibold">{formatKES(topUpCalc.newGrossLoanAmount)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
                    <span className="font-sans">
                      2. Less: 10% Top-Up Fee on Remaining Balance
                    </span>
                    <span>-{formatKES(topUpCalc.topUpFee)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
                    <span className="font-sans">
                      3. Less: Remaining Loan Balance Settled
                    </span>
                    <span>-{formatKES(topUpCalc.remainingLoanBalance)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
                    <span className="font-sans">
                      4. Less: 3% Insurance on Whole New Gross Loan
                    </span>
                    <span>-{formatKES(topUpCalc.insuranceFee)}</span>
                  </div>
                  <div className="flex justify-between py-2.5 border-t-2 border-slate-300 dark:border-slate-600 text-sm font-bold text-emerald-800 dark:text-emerald-400">
                    <span className="font-sans">5. Net Top-Up Cash Disbursed</span>
                    <span>{formatKES(topUpCalc.netTopUpPayout)}</span>
                  </div>
                </div>
              </>
            ) : loanMode === 'ADVANCE' ? (
              <>
                <h4 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Advance Breakdown (Month-End Settlement)
                </h4>
                <div className="space-y-2 font-mono-num">
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">Gross Advance</span>
                    <span className="font-semibold">{formatKES(advanceCalc.grossAmount)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
                    <span className="font-sans">Less: 3% Insurance Fee</span>
                    <span>-{formatKES(advanceCalc.insuranceFee)}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-emerald-800 dark:text-emerald-400">
                    <span className="font-sans">Net Cash Disbursed</span>
                    <span>{formatKES(advanceCalc.netDisbursed)}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">10% Advance Interest</span>
                    <span>{formatKES(advanceCalc.interestAmount)}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-t border-slate-200 dark:border-slate-700 font-semibold">
                    <span className="font-sans">Total Repayable on {advanceCalc.dueDateIso}</span>
                    <span>{formatKES(advanceCalc.totalRepayableAtMonthEnd)}</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h4 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Normal Loan Breakdown (1% / Month Reducing Balance)
                </h4>
                <div className="space-y-2 font-mono-num">
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      Eligible Max ({activeTenant.normal_loan_multiplier}x BOSA)
                    </span>
                    <span>{formatKES(balances.bosaDeposits * activeTenant.normal_loan_multiplier)}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">Gross Loan Amount</span>
                    <span className="font-semibold">{formatKES(normalCalc.grossAmount)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
                    <span className="font-sans">Less: 3% Insurance Fee</span>
                    <span>-{formatKES(normalCalc.insuranceFee)}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-emerald-800 dark:text-emerald-400">
                    <span className="font-sans">Net Cash Disbursed</span>
                    <span>{formatKES(normalCalc.netDisbursed)}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      Monthly Installment ({termNum} months)
                    </span>
                    <span className="font-semibold">{formatKES(normalCalc.monthlyInstallment)}</span>
                  </div>
                </div>
              </>
            )}

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between font-mono-num">
              <span>Deduction Cap Check (Max {formatKES(loanCapCheck.maxMonthlyDeduction)})</span>
              <span
                className={
                  loanCapCheck.isWithinCap
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-red-700 dark:text-red-400 font-semibold'
                }
              >
                {loanCapCheck.isWithinCap
                  ? `Pass (${formatKES(loanCapCheck.projectedTotalDeduction)})`
                  : `Blocked (${formatKES(loanCapCheck.projectedTotalDeduction)})`}
              </span>
            </div>
          </div>
        </form>
      </section>

      {/* PRO-RATA GUARANTOR TRACKER */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
          <div>
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Pro-Rata Guarantor Tracker (Dual-Trigger Collateral Release)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Guarantors are released proportionally from both principal loan repayments and new borrower BOSA savings deposits.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4">Guarantor Name</th>
                <th className="py-3 px-4 text-right">Guarantee %</th>
                <th className="py-3 px-4 text-right">Original Guaranteed</th>
                <th className="py-3 px-4 text-right">Released (Repayments + Savings)</th>
                <th className="py-3 px-4 text-right">Remaining Locked Lien</th>
                <th className="py-3 px-4 min-w-[160px]">Release Progress</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {guaranteesSecuringMyLoans.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Your loans are 100% self-secured by your BOSA deposits or you have no guarantor liens.
                  </td>
                </tr>
              ) : (
                guaranteesSecuringMyLoans.map((g) => (
                  <tr key={g.pledgeId}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {g.guarantorName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">{g.sharePercent.toFixed(1)}%</td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      {formatKES(g.initialPledgeAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700 dark:text-emerald-400">
                      <div>{formatKES(g.totalReleased)}</div>
                      <div className="text-[11px] text-slate-500">
                        Repay {formatKES(g.releasedFromRepayments)} · Savings {formatKES(g.releasedFromSavingsGrowth)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">
                      {formatKES(g.remainingLockedLien)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${g.releaseProgressPercent}%`,
                              backgroundColor: activeTenant.primary_color,
                            }}
                          />
                        </div>
                        <span className="font-mono-num text-[11px] w-11 text-right">
                          {g.releaseProgressPercent.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Loans I Have Guaranteed */}
        {loansIHaveGuaranteed.length > 0 && (
          <div className="p-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <h4 className="font-display font-semibold text-xs text-slate-700 dark:text-slate-300">
              Loans You Have Guaranteed ({loansIHaveGuaranteed.length})
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {loansIHaveGuaranteed.map((g) => {
                const loanObj = scoped.loans.find((l) => l.id === g.loanId);
                const borrower = scoped.members.find((m) => m.id === loanObj?.member_id);
                return (
                  <div
                    key={g.pledgeId}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {borrower?.full_name} ({loanObj?.loan_number})
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        Pledged {formatKES(g.initialPledgeAmount)} ({g.sharePercent.toFixed(0)}%) · Remaining Locked {formatKES(g.remainingLockedLien)}
                      </div>
                    </div>
                    {g.status === 'PENDING_ACCEPTANCE' ? (
                      <button
                        type="button"
                        onClick={() =>
                          runServiceAction(
                            (cur) => acceptGuarantorPledge(cur, currentUser, activeTenantId, g.pledgeId),
                            'Guarantor pledge accepted.'
                          )
                        }
                        style={{ backgroundColor: activeTenant.primary_color }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-white font-medium rounded-lg shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Accept Guarantee</span>
                      </button>
                    ) : (
                      <StatusIndicator
                        tone="emerald"
                        label={`${g.releaseProgressPercent.toFixed(0)}% Released`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Personal Statement */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
            My Immutable Ledger Statement ({memberLedger.length} Entries)
          </h3>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${member.employee_code}_statement.csv`,
                ['Date', 'Account', 'Description', 'Reference', 'Side', 'Amount (KES)'],
                memberLedger.map((e) => [
                  e.entry_date,
                  e.account_type,
                  e.description,
                  e.reference,
                  e.direction,
                  e.amount.toFixed(2),
                ])
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Statement CSV</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Account</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {memberLedger.slice(0, 15).map((e) => (
                <tr key={e.id}>
                  <td className="py-2.5 px-4 font-mono-num text-slate-500">{formatShortDate(e.entry_date)}</td>
                  <td className="py-2.5 px-4 font-mono-num text-[11px]">{e.account_type}</td>
                  <td className="py-2.5 px-4">{e.description}</td>
                  <td className="py-2.5 px-4 font-mono-num text-slate-500">{e.reference}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                    {formatKES(e.amount)} ({e.direction})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* M-PESA PAYBILL CODE SUBMISSION MODAL (NO STK PUSH) */}
      {showMpesaModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mpesa-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitMpesa}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 id="mpesa-modal-title" className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                Pay via M-Pesa Paybill &amp; Submit Code
              </h3>
              <button
                type="button"
                onClick={() => setShowMpesaModal(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Close
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1 font-mono-num">
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-300">Paybill Number:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">{activeTenant.paybill_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-300">Account Number:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">{activeTenant.account_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-300">Account Name:</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{activeTenant.account_display_name}</span>
              </div>
            </div>

            <div>
              <label htmlFor="mp-purpose" className="block font-medium mb-1">
                Payment Purpose
              </label>
              <select
                id="mp-purpose"
                value={mpPurpose}
                onChange={(e) => setMpPurpose(e.target.value as PendingPaymentPurpose)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              >
                <option value="BOSA_SAVINGS">BOSA Savings Deposit</option>
                <option value="SHARE_CAPITAL">Share Capital</option>
                <option value="LOAN_REPAYMENT">Loan Repayment</option>
              </select>
            </div>

            {mpPurpose === 'LOAN_REPAYMENT' && (
              <div>
                <label htmlFor="mp-loan" className="block font-medium mb-1">
                  Select Active Loan
                </label>
                <select
                  id="mp-loan"
                  value={mpLoanId}
                  onChange={(e) => setMpLoanId(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                >
                  {activeLoansAll.length === 0 ? (
                    <option value="">No active loans</option>
                  ) : (
                    activeLoansAll.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.loan_number} ({l.product_name})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mp-amount" className="block font-medium mb-1">
                  Amount Paid (KES)
                </label>
                <input
                  id="mp-amount"
                  type="number"
                  required
                  min="1"
                  value={mpAmount}
                  onChange={(e) => setMpAmount(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="mp-code" className="block font-medium mb-1">
                  M-Pesa Confirmation Code
                </label>
                <input
                  id="mp-code"
                  type="text"
                  required
                  placeholder="e.g., UBK9X4M2P1"
                  value={mpCode}
                  onChange={(e) => setMpCode(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num uppercase"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMpesaModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ backgroundColor: activeTenant.primary_color }}
                className="px-4 py-2 font-semibold text-white rounded-lg"
              >
                Submit Payment Code
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

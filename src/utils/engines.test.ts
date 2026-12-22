import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMemberBalances,
  computeTrialBalance,
  computeFinancialStatements,
} from './ledgerEngine';
import {
  calculateNormalLoanTerms,
  calculateAdvanceTerms,
  calculateNormalLoanTopUp,
  validateMaxMonthlyDeduction,
  getLastCalendarDayOfMonth,
} from './loanEngine';
import {
  applyProRataGuarantorRelease,
  calculateDepositShortfall,
} from './guarantorEngine';
import { GuarantorPledge, LedgerEntry } from '../types/sacco';

test('double-entry ledger computes balances from Sum(Credits) - Sum(Debits) and balances Trial Balance', () => {
  const tenantId = 't-1';
  const entries: LedgerEntry[] = [
    {
      id: 'l1',
      tenant_id: tenantId,
      transaction_group_id: 'g1',
      entry_date: '2026-01-10',
      account_type: 'SACCO_BANK_CASH',
      member_id: null,
      loan_id: null,
      direction: 'DEBIT',
      amount: 100000,
      description: 'Member BOSA deposit',
      reference: 'DEP-1',
      initiated_by_user_id: 'u1',
      verified_by_user_id: 'u2',
      is_correction: false,
      corrects_entry_id: null,
      created_at: '2026-01-10T10:00:00Z',
    },
    {
      id: 'l2',
      tenant_id: tenantId,
      transaction_group_id: 'g1',
      entry_date: '2026-01-10',
      account_type: 'MEMBER_BOSA_DEPOSITS',
      member_id: 'm1',
      loan_id: null,
      direction: 'CREDIT',
      amount: 100000,
      description: 'Member BOSA deposit',
      reference: 'DEP-1',
      initiated_by_user_id: 'u1',
      verified_by_user_id: 'u2',
      is_correction: false,
      corrects_entry_id: null,
      created_at: '2026-01-10T10:00:00Z',
    },
  ];

  const balances = computeMemberBalances(entries, [], tenantId, 'm1');
  assert.equal(balances.bosaDeposits, 100000);
  assert.equal(balances.freeBosaDeposits, 100000);

  const tb = computeTrialBalance(entries, tenantId);
  assert.equal(tb.grandTotalDebits, 100000);
  assert.equal(tb.grandTotalCredits, 100000);
  assert.equal(tb.isBalanced, true);

  const fs = computeFinancialStatements(entries, tenantId);
  assert.equal(fs.totalAssets, 100000);
  assert.equal(fs.totalLiabilities, 100000);
  assert.equal(fs.balanceSheetBalanced, true);
});

test('Normal Loan Top-Up formula deducts 10% fee on remaining balance and 3% insurance on whole new gross', () => {
  // Member has KES 150,000 BOSA -> Eligible Gross = 300,000
  // Existing loan remaining balance = KES 80,000
  // New Gross Loan = KES 250,000
  // Top-Up Fee = 10% * 80,000 = 8,000
  // Insurance Fee = 3% * 250,000 = 7,500
  // Net Payout = 250,000 - 8,000 - 80,000 - 7,500 = 154,500
  const result = calculateNormalLoanTopUp({
    memberBosaDeposits: 150000,
    normalLoanMultiplier: 2,
    newGrossLoanAmount: 250000,
    remainingLoanBalance: 80000,
    termMonths: 24,
  });

  assert.equal(result.eligibleGrossLoan, 300000);
  assert.equal(result.isWithinBosaEligibility, true);
  assert.equal(result.topUpFee, 8000);
  assert.equal(result.insuranceFee, 7500);
  assert.equal(result.netTopUpPayout, 154500);
  assert.equal(result.isPositivePayout, true);
});

test('Advance loan calculates 10% interest, 3% insurance, and last calendar day of month due date', () => {
  const advFeb = calculateAdvanceTerms(20000, '2026-02-11T09:00:00Z');
  assert.equal(advFeb.interestAmount, 2000);
  assert.equal(advFeb.insuranceFee, 600);
  assert.equal(advFeb.netDisbursed, 19400);
  assert.equal(advFeb.totalRepayableAtMonthEnd, 22000);
  assert.equal(advFeb.dueDateIso, '2026-02-28');

  const advDec = getLastCalendarDayOfMonth('2026-12-15T05:00:00Z');
  assert.equal(advDec, '2026-12-31');
});

test('Normal Loan reducing balance calculates 3% insurance and valid EMI', () => {
  const norm = calculateNormalLoanTerms(120000, 12, 0.01, 0.03);
  assert.equal(norm.insuranceFee, 3600);
  assert.equal(norm.netDisbursed, 116400);
  assert.equal(norm.firstMonthInterest, 1200);
  assert.ok(norm.monthlyInstallment > 10000 && norm.monthlyInstallment < 11500);
});

test('Max Monthly Deduction cap prevents exceeding Treasurer limit', () => {
  const checkOk = validateMaxMonthlyDeduction({
    committedMonthlySavings: 5000,
    activeMonthlyLoanInstallments: 25000,
    additionalMonthlyInstallment: 10000,
    maxMonthlyDeduction: 45000,
  });
  assert.equal(checkOk.isWithinCap, true);
  assert.equal(checkOk.remainingHeadroom, 5000);

  const checkFail = validateMaxMonthlyDeduction({
    committedMonthlySavings: 5000,
    activeMonthlyLoanInstallments: 35000,
    additionalMonthlyInstallment: 10000,
    maxMonthlyDeduction: 45000,
  });
  assert.equal(checkFail.isWithinCap, false);
  assert.equal(checkFail.remainingHeadroom, -5000);
});

test('Dual-Trigger Pro-Rata Guarantor Release distributes collateral release proportionally', () => {
  const shortfall = calculateDepositShortfall(200000, 100000);
  assert.equal(shortfall, 100000);

  let pledges: GuarantorPledge[] = [
    {
      id: 'gp1',
      tenant_id: 't1',
      loan_id: 'loan1',
      borrower_member_id: 'm1',
      guarantor_member_id: 'm2',
      initial_pledge_amount: 60000,
      share_percentage: 0.6,
      released_from_repayments: 0,
      released_from_savings_growth: 0,
      status: 'ACCEPTED',
      accepted_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'gp2',
      tenant_id: 't1',
      loan_id: 'loan1',
      borrower_member_id: 'm1',
      guarantor_member_id: 'm3',
      initial_pledge_amount: 40000,
      share_percentage: 0.4,
      released_from_repayments: 0,
      released_from_savings_growth: 0,
      status: 'ACCEPTED',
      accepted_at: '2026-01-01T00:00:00Z',
    },
  ];

  // Trigger 1: Borrower repays KES 10,000 principal -> 6,000 released for m2, 4,000 for m3
  pledges = applyProRataGuarantorRelease({
    pledges,
    tenantId: 't1',
    loanId: 'loan1',
    freedAmount: 10000,
    triggerSource: 'LOAN_REPAYMENT',
  });
  assert.equal(pledges[0].released_from_repayments, 6000);
  assert.equal(pledges[1].released_from_repayments, 4000);

  // Trigger 2: Borrower deposits KES 5,000 new BOSA savings -> 3,000 released for m2, 2,000 for m3
  pledges = applyProRataGuarantorRelease({
    pledges,
    tenantId: 't1',
    loanId: 'loan1',
    freedAmount: 5000,
    triggerSource: 'BOSA_SAVINGS_GROWTH',
  });
  assert.equal(pledges[0].released_from_savings_growth, 3000);
  assert.equal(pledges[1].released_from_savings_growth, 2000);
});

import {
  AccountType,
  GuarantorPledge,
  LedgerEntry,
  Loan,
  Member,
  MemberGroup,
} from '../types/sacco';
import { round2 } from './formatters';

export const CREDIT_NORMAL_ACCOUNTS: AccountType[] = [
  'MEMBER_SHARE_CAPITAL',
  'MEMBER_BOSA_DEPOSITS',
  'MEMBER_FOSA_SAVINGS',
  'SACCO_INTEREST_INCOME',
  'SACCO_INSURANCE_FEE_INCOME',
  'SACCO_TOPUP_FEE_INCOME',
];

export const DEBIT_NORMAL_ACCOUNTS: AccountType[] = [
  'MEMBER_LOAN_RECEIVABLE',
  'SACCO_BANK_CASH',
  'SACCO_OPERATING_EXPENSE',
];

/**
 * Signed ledger projection: Sum(Credits) - Sum(Debits)
 */
export function computeSignedLedgerProjection(
  entries: LedgerEntry[],
  tenantId: string,
  accountType: AccountType,
  memberId?: string | null,
  loanId?: string | null
): number {
  let credits = 0;
  let debits = 0;

  for (const e of entries) {
    if (e.tenant_id !== tenantId) continue;
    if (e.account_type !== accountType) continue;
    if (memberId !== undefined && memberId !== null && e.member_id !== memberId) continue;
    if (loanId !== undefined && loanId !== null && e.loan_id !== loanId) continue;

    if (e.direction === 'CREDIT') {
      credits += e.amount;
    } else {
      debits += e.amount;
    }
  }

  return round2(credits - debits);
}

/**
 * Returns natural positive account balance derived strictly from ledger_entries:
 * - Credit-normal (Equity, Liabilities, Revenue): Sum(Credits) - Sum(Debits)
 * - Debit-normal (Assets, Loans Receivable, Expenses): -(Sum(Credits) - Sum(Debits)) = Sum(Debits) - Sum(Credits)
 */
export function computeNaturalAccountBalance(
  entries: LedgerEntry[],
  tenantId: string,
  accountType: AccountType,
  memberId?: string | null,
  loanId?: string | null
): number {
  const signed = computeSignedLedgerProjection(entries, tenantId, accountType, memberId, loanId);
  if (DEBIT_NORMAL_ACCOUNTS.includes(accountType)) {
    return round2(-signed);
  }
  return signed;
}

export interface MemberDerivedBalances {
  shareCapital: number;
  bosaDeposits: number;
  fosaSavings: number;
  loanBalance: number;
  lockedGuarantees: number;
  freeBosaDeposits: number;
}

export function computeMemberBalances(
  entries: LedgerEntry[],
  guarantors: GuarantorPledge[],
  tenantId: string,
  memberId: string
): MemberDerivedBalances {
  const shareCapital = computeNaturalAccountBalance(
    entries,
    tenantId,
    'MEMBER_SHARE_CAPITAL',
    memberId
  );
  const bosaDeposits = computeNaturalAccountBalance(
    entries,
    tenantId,
    'MEMBER_BOSA_DEPOSITS',
    memberId
  );
  const fosaSavings = computeNaturalAccountBalance(
    entries,
    tenantId,
    'MEMBER_FOSA_SAVINGS',
    memberId
  );
  const loanBalance = computeNaturalAccountBalance(
    entries,
    tenantId,
    'MEMBER_LOAN_RECEIVABLE',
    memberId
  );

  let lockedGuarantees = 0;
  for (const g of guarantors) {
    if (g.tenant_id !== tenantId) continue;
    if (g.guarantor_member_id !== memberId) continue;
    if (g.status === 'ACCEPTED' || g.status === 'PENDING_ACCEPTANCE') {
      const released = g.released_from_repayments + g.released_from_savings_growth;
      const remaining = Math.max(0, g.initial_pledge_amount - released);
      lockedGuarantees += remaining;
    }
  }
  lockedGuarantees = round2(lockedGuarantees);
  const freeBosaDeposits = round2(Math.max(0, bosaDeposits - lockedGuarantees));

  return {
    shareCapital,
    bosaDeposits,
    fosaSavings,
    loanBalance,
    lockedGuarantees,
    freeBosaDeposits,
  };
}

export function computeLoanRemainingBalance(
  entries: LedgerEntry[],
  tenantId: string,
  loanId: string
): number {
  return Math.max(
    0,
    computeNaturalAccountBalance(entries, tenantId, 'MEMBER_LOAN_RECEIVABLE', null, loanId)
  );
}

export interface MemberProfitExpenseRow {
  memberId: string;
  memberName: string;
  employeeCode: string;
  businessName: string;
  bosaSavings: number;
  activeLoanBalance: number;
  interestRevenue: number;
  feeRevenue: number;
  totalRevenueEarned: number;
  directExpenses: number;
  allocatedOverheadExpenses: number;
  totalExpensesAllocated: number;
  netProfitFromMember: number;
}

export interface PerMemberProfitExpenseSummary {
  rows: MemberProfitExpenseRow[];
  totalBosaSavings: number;
  totalActiveLoans: number;
  totalRevenue: number;
  totalExpenses: number;
  totalNetProfit: number;
}

export function computePerMemberProfitAndExpenses(
  entries: LedgerEntry[],
  members: Member[],
  memberGroups: MemberGroup[],
  guarantors: GuarantorPledge[],
  tenantId: string
): PerMemberProfitExpenseSummary {
  const tenantMembers = members.filter((m) => m.tenant_id === tenantId);
  const groupMap = new Map(memberGroups.filter((g) => g.tenant_id === tenantId).map((g) => [g.id, g.name]));

  // Calculate unattributed SACCO-wide operating expenses (where member_id is null)
  let unattributedExpenses = 0;
  for (const e of entries) {
    if (e.tenant_id !== tenantId) continue;
    if (e.account_type !== 'SACCO_OPERATING_EXPENSE') continue;
    if (e.member_id === null) {
      unattributedExpenses += e.direction === 'DEBIT' ? e.amount : -e.amount;
    }
  }
  unattributedExpenses = round2(unattributedExpenses);

  const rawRows = tenantMembers.map((m) => {
    const balances = computeMemberBalances(entries, guarantors, tenantId, m.id);
    const interestRevenue = computeNaturalAccountBalance(
      entries,
      tenantId,
      'SACCO_INTEREST_INCOME',
      m.id
    );
    const insuranceFees = computeNaturalAccountBalance(
      entries,
      tenantId,
      'SACCO_INSURANCE_FEE_INCOME',
      m.id
    );
    const topupFees = computeNaturalAccountBalance(
      entries,
      tenantId,
      'SACCO_TOPUP_FEE_INCOME',
      m.id
    );
    const feeRevenue = round2(insuranceFees + topupFees);
    const totalRevenueEarned = round2(interestRevenue + feeRevenue);
    const directExpenses = computeNaturalAccountBalance(
      entries,
      tenantId,
      'SACCO_OPERATING_EXPENSE',
      m.id
    );

    return {
      memberId: m.id,
      memberName: m.full_name,
      employeeCode: m.employee_code,
      businessName: groupMap.get(m.member_group_id) || 'General',
      bosaSavings: balances.bosaDeposits,
      activeLoanBalance: balances.loanBalance,
      interestRevenue,
      feeRevenue,
      totalRevenueEarned,
      directExpenses,
    };
  });

  // Allocate unattributed overhead pro-rata across members based on BOSA + Active Loan activity weight
  const totalWeight = rawRows.reduce(
    (sum, r) => sum + Math.max(1, r.bosaSavings + r.activeLoanBalance),
    0
  );

  let allocatedSoFar = 0;
  const rows: MemberProfitExpenseRow[] = rawRows.map((r, idx) => {
    const weight = Math.max(1, r.bosaSavings + r.activeLoanBalance);
    let allocatedOverheadExpenses = 0;
    if (unattributedExpenses !== 0 && totalWeight > 0) {
      if (idx === rawRows.length - 1) {
        allocatedOverheadExpenses = round2(unattributedExpenses - allocatedSoFar);
      } else {
        allocatedOverheadExpenses = round2((unattributedExpenses * weight) / totalWeight);
        allocatedSoFar = round2(allocatedSoFar + allocatedOverheadExpenses);
      }
    }
    const totalExpensesAllocated = round2(r.directExpenses + allocatedOverheadExpenses);
    const netProfitFromMember = round2(r.totalRevenueEarned - totalExpensesAllocated);

    return {
      ...r,
      allocatedOverheadExpenses,
      totalExpensesAllocated,
      netProfitFromMember,
    };
  });

  return {
    rows,
    totalBosaSavings: round2(rows.reduce((s, r) => s + r.bosaSavings, 0)),
    totalActiveLoans: round2(rows.reduce((s, r) => s + r.activeLoanBalance, 0)),
    totalRevenue: round2(rows.reduce((s, r) => s + r.totalRevenueEarned, 0)),
    totalExpenses: round2(rows.reduce((s, r) => s + r.totalExpensesAllocated, 0)),
    totalNetProfit: round2(rows.reduce((s, r) => s + r.netProfitFromMember, 0)),
  };
}

export interface TrialBalanceLine {
  accountType: AccountType;
  label: string;
  totalDebits: number;
  totalCredits: number;
  netBalance: number;
  normalSide: 'DEBIT' | 'CREDIT';
}

export interface TrialBalanceReport {
  lines: TrialBalanceLine[];
  grandTotalDebits: number;
  grandTotalCredits: number;
  isBalanced: boolean;
}

const ACCOUNT_LABELS: Record<AccountType, string> = {
  SACCO_BANK_CASH: 'Cash & Bank Balances',
  MEMBER_LOAN_RECEIVABLE: 'Member Loans Receivable',
  MEMBER_BOSA_DEPOSITS: 'Member BOSA Deposits (Liability)',
  MEMBER_FOSA_SAVINGS: 'Member FOSA Savings (Liability)',
  MEMBER_SHARE_CAPITAL: 'Member Share Capital (Equity)',
  SACCO_INTEREST_INCOME: 'Loan Interest Revenue',
  SACCO_INSURANCE_FEE_INCOME: 'Loan Insurance Fee Revenue (3%)',
  SACCO_TOPUP_FEE_INCOME: 'Loan Top-Up Fee Revenue (10%)',
  SACCO_OPERATING_EXPENSE: 'Operating & Administrative Expenses',
};

export function computeTrialBalance(
  entries: LedgerEntry[],
  tenantId: string
): TrialBalanceReport {
  const accountTypes: AccountType[] = [
    'SACCO_BANK_CASH',
    'MEMBER_LOAN_RECEIVABLE',
    'MEMBER_BOSA_DEPOSITS',
    'MEMBER_FOSA_SAVINGS',
    'MEMBER_SHARE_CAPITAL',
    'SACCO_INTEREST_INCOME',
    'SACCO_INSURANCE_FEE_INCOME',
    'SACCO_TOPUP_FEE_INCOME',
    'SACCO_OPERATING_EXPENSE',
  ];

  const lines: TrialBalanceLine[] = accountTypes.map((accountType) => {
    let totalDebits = 0;
    let totalCredits = 0;
    for (const e of entries) {
      if (e.tenant_id !== tenantId || e.account_type !== accountType) continue;
      if (e.direction === 'DEBIT') totalDebits += e.amount;
      else totalCredits += e.amount;
    }
    totalDebits = round2(totalDebits);
    totalCredits = round2(totalCredits);
    const isDebitNormal = DEBIT_NORMAL_ACCOUNTS.includes(accountType);
    const netBalance = isDebitNormal
      ? round2(totalDebits - totalCredits)
      : round2(totalCredits - totalDebits);

    return {
      accountType,
      label: ACCOUNT_LABELS[accountType],
      totalDebits,
      totalCredits,
      netBalance,
      normalSide: isDebitNormal ? 'DEBIT' : 'CREDIT',
    };
  });

  const grandTotalDebits = round2(lines.reduce((s, l) => s + l.totalDebits, 0));
  const grandTotalCredits = round2(lines.reduce((s, l) => s + l.totalCredits, 0));

  return {
    lines,
    grandTotalDebits,
    grandTotalCredits,
    isBalanced: Math.abs(grandTotalDebits - grandTotalCredits) < 0.01,
  };
}

export interface FinancialStatements {
  interestIncome: number;
  insuranceIncome: number;
  topupIncome: number;
  totalRevenue: number;
  totalExpenses: number;
  netSurplus: number;
  bankCash: number;
  loansReceivable: number;
  totalAssets: number;
  memberBosaDeposits: number;
  memberFosaSavings: number;
  totalLiabilities: number;
  shareCapital: number;
  retainedSurplus: number;
  totalEquity: number;
  balanceSheetBalanced: boolean;
}

export function computeFinancialStatements(
  entries: LedgerEntry[],
  tenantId: string
): FinancialStatements {
  const interestIncome = computeNaturalAccountBalance(entries, tenantId, 'SACCO_INTEREST_INCOME');
  const insuranceIncome = computeNaturalAccountBalance(entries, tenantId, 'SACCO_INSURANCE_FEE_INCOME');
  const topupIncome = computeNaturalAccountBalance(entries, tenantId, 'SACCO_TOPUP_FEE_INCOME');
  const totalRevenue = round2(interestIncome + insuranceIncome + topupIncome);
  const totalExpenses = computeNaturalAccountBalance(entries, tenantId, 'SACCO_OPERATING_EXPENSE');
  const netSurplus = round2(totalRevenue - totalExpenses);

  const bankCash = computeNaturalAccountBalance(entries, tenantId, 'SACCO_BANK_CASH');
  const loansReceivable = computeNaturalAccountBalance(entries, tenantId, 'MEMBER_LOAN_RECEIVABLE');
  const totalAssets = round2(bankCash + loansReceivable);

  const memberBosaDeposits = computeNaturalAccountBalance(entries, tenantId, 'MEMBER_BOSA_DEPOSITS');
  const memberFosaSavings = computeNaturalAccountBalance(entries, tenantId, 'MEMBER_FOSA_SAVINGS');
  const totalLiabilities = round2(memberBosaDeposits + memberFosaSavings);

  const shareCapital = computeNaturalAccountBalance(entries, tenantId, 'MEMBER_SHARE_CAPITAL');
  const retainedSurplus = netSurplus;
  const totalEquity = round2(shareCapital + retainedSurplus);

  return {
    interestIncome,
    insuranceIncome,
    topupIncome,
    totalRevenue,
    totalExpenses,
    netSurplus,
    bankCash,
    loansReceivable,
    totalAssets,
    memberBosaDeposits,
    memberFosaSavings,
    totalLiabilities,
    shareCapital,
    retainedSurplus,
    totalEquity,
    balanceSheetBalanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.05,
  };
}

export interface MonthlyExpectedCashflowRow {
  memberId: string;
  memberName: string;
  employeeCode: string;
  businessName: string;
  committedSavings: number;
  scheduledPrincipal: number;
  scheduledInterest: number;
  totalExpectedInflow: number;
}

export function computeMonthlyExpectedCashflow(
  members: Member[],
  memberGroups: MemberGroup[],
  loans: Loan[],
  entries: LedgerEntry[],
  tenantId: string,
  filterGroupId?: string | null
): MonthlyExpectedCashflowRow[] {
  const groupMap = new Map(memberGroups.filter((g) => g.tenant_id === tenantId).map((g) => [g.id, g.name]));
  const tenantMembers = members.filter(
    (m) =>
      m.tenant_id === tenantId &&
      m.status === 'ACTIVE' &&
      (!filterGroupId || m.member_group_id === filterGroupId)
  );

  return tenantMembers.map((m) => {
    const activeLoans = loans.filter(
      (l) => l.tenant_id === tenantId && l.member_id === m.id && l.status === 'ACTIVE'
    );
    let scheduledPrincipal = 0;
    let scheduledInterest = 0;

    for (const loan of activeLoans) {
      const rem = computeLoanRemainingBalance(entries, tenantId, loan.id);
      if (rem <= 0) continue;
      if (loan.product_code === 'ADVANCE') {
        scheduledPrincipal += rem;
        scheduledInterest += round2(loan.gross_amount * loan.interest_rate);
      } else {
        const interest = round2(rem * loan.interest_rate);
        const principal = round2(Math.min(rem, Math.max(0, loan.monthly_installment - interest)));
        scheduledInterest += interest;
        scheduledPrincipal += principal;
      }
    }

    const committedSavings = round2(m.committed_monthly_savings);
    scheduledPrincipal = round2(scheduledPrincipal);
    scheduledInterest = round2(scheduledInterest);

    return {
      memberId: m.id,
      memberName: m.full_name,
      employeeCode: m.employee_code,
      businessName: groupMap.get(m.member_group_id) || 'General',
      committedSavings,
      scheduledPrincipal,
      scheduledInterest,
      totalExpectedInflow: round2(committedSavings + scheduledPrincipal + scheduledInterest),
    };
  });
}

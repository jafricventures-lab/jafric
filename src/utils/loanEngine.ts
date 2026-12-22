import { round2 } from './formatters';

export interface NormalLoanCalculation {
  grossAmount: number;
  termMonths: number;
  monthlyInterestRate: number;
  insuranceFee: number;
  netDisbursed: number;
  monthlyInstallment: number;
  firstMonthInterest: number;
  firstMonthPrincipal: number;
  totalInterestOverTerm: number;
  totalRepayable: number;
}

/**
 * Normal Loan:
 * - Reducing balance 1% per month (default)
 * - Max 24 months
 * - 3% insurance on gross loan amount
 */
export function calculateNormalLoanTerms(
  grossAmount: number,
  termMonths: number,
  monthlyInterestRate = 0.01,
  insuranceRate = 0.03
): NormalLoanCalculation {
  const safeGross = Math.max(0, round2(grossAmount));
  const safeTerm = Math.max(1, Math.floor(termMonths));
  const r = Math.max(0, monthlyInterestRate);

  const insuranceFee = round2(safeGross * insuranceRate);
  const netDisbursed = round2(Math.max(0, safeGross - insuranceFee));

  let monthlyInstallment = 0;
  if (r === 0) {
    monthlyInstallment = round2(safeGross / safeTerm);
  } else {
    const factor = Math.pow(1 + r, safeTerm);
    monthlyInstallment = round2((safeGross * r * factor) / (factor - 1));
  }

  const firstMonthInterest = round2(safeGross * r);
  const firstMonthPrincipal = round2(Math.max(0, monthlyInstallment - firstMonthInterest));

  // Simulate exact reducing balance schedule to compute total interest
  let balance = safeGross;
  let totalInterest = 0;
  for (let m = 1; m <= safeTerm; m++) {
    const interest = round2(balance * r);
    const principal =
      m === safeTerm ? balance : round2(Math.min(balance, Math.max(0, monthlyInstallment - interest)));
    totalInterest = round2(totalInterest + interest);
    balance = round2(Math.max(0, balance - principal));
  }

  return {
    grossAmount: safeGross,
    termMonths: safeTerm,
    monthlyInterestRate: r,
    insuranceFee,
    netDisbursed,
    monthlyInstallment,
    firstMonthInterest,
    firstMonthPrincipal,
    totalInterestOverTerm: totalInterest,
    totalRepayable: round2(safeGross + totalInterest),
  };
}

export interface AdvanceLoanCalculation {
  grossAmount: number;
  interestRate: number;
  interestAmount: number;
  insuranceFee: number;
  netDisbursed: number;
  totalRepayableAtMonthEnd: number;
  dueDateIso: string;
}

/**
 * Returns the last calendar day of the application month in YYYY-MM-DD format.
 */
export function getLastCalendarDayOfMonth(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0-indexed
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return lastDay.toISOString().slice(0, 10);
}

/**
 * Advance Loan:
 * - 10% interest
 * - 3% insurance on gross loan amount
 * - Must be repaid in full by the end of that respective month
 */
export function calculateAdvanceTerms(
  grossAmount: number,
  applicationDate: string | Date,
  interestRate = 0.1,
  insuranceRate = 0.03
): AdvanceLoanCalculation {
  const safeGross = Math.max(0, round2(grossAmount));
  const interestAmount = round2(safeGross * interestRate);
  const insuranceFee = round2(safeGross * insuranceRate);
  const netDisbursed = round2(Math.max(0, safeGross - insuranceFee));
  const totalRepayableAtMonthEnd = round2(safeGross + interestAmount);
  const dueDateIso = getLastCalendarDayOfMonth(applicationDate);

  return {
    grossAmount: safeGross,
    interestRate,
    interestAmount,
    insuranceFee,
    netDisbursed,
    totalRepayableAtMonthEnd,
    dueDateIso,
  };
}

export interface TopUpCalculationResult {
  eligibleGrossLoan: number;
  newGrossLoanAmount: number;
  isWithinBosaEligibility: boolean;
  remainingLoanBalance: number;
  topUpFee: number; // 10% of remaining loan balance
  insuranceFee: number; // 3% of whole new gross loan amount
  netTopUpPayout: number;
  isPositivePayout: boolean;
  newMonthlyInstallment: number;
}

/**
 * Exact Normal Loan Top-Up Application Formula:
 * 1. Eligible Gross = Member BOSA Deposits * multiplier (2x)
 * 2. Top-Up Fee = 10% * Remaining Loan Balance
 * 3. Deduct Remaining Loan Balance
 * 4. Deduct 3% Insurance on the whole New Gross Loan Amount
 * 5. Net Top-Up Payout = New Gross - (0.10 * Remaining) - Remaining - (0.03 * New Gross)
 */
export function calculateNormalLoanTopUp(params: {
  memberBosaDeposits: number;
  normalLoanMultiplier: number;
  newGrossLoanAmount: number;
  remainingLoanBalance: number;
  termMonths: number;
  monthlyInterestRate?: number;
  insuranceRate?: number;
  topUpFeeRate?: number;
}): TopUpCalculationResult {
  const {
    memberBosaDeposits,
    normalLoanMultiplier,
    newGrossLoanAmount,
    remainingLoanBalance,
    termMonths,
    monthlyInterestRate = 0.01,
    insuranceRate = 0.03,
    topUpFeeRate = 0.1,
  } = params;

  const eligibleGrossLoan = round2(Math.max(0, memberBosaDeposits) * normalLoanMultiplier);
  const safeNewGross = round2(Math.max(0, newGrossLoanAmount));
  const safeRemaining = round2(Math.max(0, remainingLoanBalance));

  const topUpFee = round2(topUpFeeRate * safeRemaining);
  const insuranceFee = round2(insuranceRate * safeNewGross);
  const netTopUpPayout = round2(safeNewGross - topUpFee - safeRemaining - insuranceFee);

  const terms = calculateNormalLoanTerms(safeNewGross, termMonths, monthlyInterestRate, insuranceRate);

  return {
    eligibleGrossLoan,
    newGrossLoanAmount: safeNewGross,
    isWithinBosaEligibility: safeNewGross <= eligibleGrossLoan + 0.01,
    remainingLoanBalance: safeRemaining,
    topUpFee,
    insuranceFee,
    netTopUpPayout,
    isPositivePayout: netTopUpPayout > 0,
    newMonthlyInstallment: terms.monthlyInstallment,
  };
}

export interface DeductionCapValidation {
  projectedTotalDeduction: number;
  maxMonthlyDeduction: number;
  remainingHeadroom: number;
  isWithinCap: boolean;
}

export function validateMaxMonthlyDeduction(params: {
  committedMonthlySavings: number;
  activeMonthlyLoanInstallments: number;
  additionalMonthlyInstallment?: number;
  maxMonthlyDeduction: number;
}): DeductionCapValidation {
  const projectedTotalDeduction = round2(
    params.committedMonthlySavings +
      params.activeMonthlyLoanInstallments +
      (params.additionalMonthlyInstallment ?? 0)
  );
  const remainingHeadroom = round2(params.maxMonthlyDeduction - projectedTotalDeduction);
  return {
    projectedTotalDeduction,
    maxMonthlyDeduction: round2(params.maxMonthlyDeduction),
    remainingHeadroom,
    isWithinCap: projectedTotalDeduction <= params.maxMonthlyDeduction + 0.01,
  };
}

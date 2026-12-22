import { GuarantorPledge, Member } from '../types/sacco';
import { round2 } from './formatters';

export function calculateDepositShortfall(
  requestedPrincipal: number,
  freeBosaDeposits: number
): number {
  return round2(Math.max(0, requestedPrincipal - Math.max(0, freeBosaDeposits)));
}

export interface GuarantorPledgeSummary {
  pledgeId: string;
  loanId: string;
  guarantorMemberId: string;
  guarantorName: string;
  sharePercent: number;
  initialPledgeAmount: number;
  releasedFromRepayments: number;
  releasedFromSavingsGrowth: number;
  totalReleased: number;
  remainingLockedLien: number;
  releaseProgressPercent: number;
  status: GuarantorPledge['status'];
}

export function buildGuarantorTrackerSummaries(
  pledges: GuarantorPledge[],
  members: Member[],
  tenantId: string
): GuarantorPledgeSummary[] {
  const memberMap = new Map(
    members.filter((m) => m.tenant_id === tenantId).map((m) => [m.id, m.full_name])
  );

  return pledges
    .filter((p) => p.tenant_id === tenantId)
    .map((p) => {
      const totalReleased = round2(p.released_from_repayments + p.released_from_savings_growth);
      const remainingLockedLien = round2(Math.max(0, p.initial_pledge_amount - totalReleased));
      const releaseProgressPercent =
        p.initial_pledge_amount > 0
          ? Math.min(100, round2((totalReleased / p.initial_pledge_amount) * 100))
          : 100;

      return {
        pledgeId: p.id,
        loanId: p.loan_id,
        guarantorMemberId: p.guarantor_member_id,
        guarantorName: memberMap.get(p.guarantor_member_id) || 'Unknown Member',
        sharePercent: round2(p.share_percentage * 100),
        initialPledgeAmount: p.initial_pledge_amount,
        releasedFromRepayments: p.released_from_repayments,
        releasedFromSavingsGrowth: p.released_from_savings_growth,
        totalReleased,
        remainingLockedLien,
        releaseProgressPercent,
        status: p.status,
      };
    });
}

/**
 * Dual-Trigger Pro-Rata Guarantor Release Engine:
 * - Each guarantor i has a fixed share percentage: Share_i = Initial_Pledge_i / Total_Initial_Guarantees.
 * - Whenever collateral is freed (from loan principal repayment OR new borrower BOSA savings),
 *   it is distributed pro-rata across all active guarantors for the borrower's loan(s) according to Share_i,
 *   capped at each guarantor's remaining locked lien.
 */
export function applyProRataGuarantorRelease(params: {
  pledges: GuarantorPledge[];
  tenantId: string;
  loanId: string;
  freedAmount: number;
  triggerSource: 'LOAN_REPAYMENT' | 'BOSA_SAVINGS_GROWTH';
}): GuarantorPledge[] {
  const { pledges, tenantId, loanId, freedAmount, triggerSource } = params;
  if (freedAmount <= 0) return pledges;

  const targetPledges = pledges.filter(
    (p) =>
      p.tenant_id === tenantId &&
      p.loan_id === loanId &&
      p.status === 'ACCEPTED' &&
      p.initial_pledge_amount - (p.released_from_repayments + p.released_from_savings_growth) > 0.005
  );

  if (targetPledges.length === 0) return pledges;

  const totalInitialGuarantees = targetPledges.reduce(
    (sum, p) => sum + p.initial_pledge_amount,
    0
  );
  if (totalInitialGuarantees <= 0) return pledges;

  const updates = new Map<string, GuarantorPledge>();

  for (const p of targetPledges) {
    const share = p.share_percentage > 0 ? p.share_percentage : p.initial_pledge_amount / totalInitialGuarantees;
    const alreadyReleased = round2(p.released_from_repayments + p.released_from_savings_growth);
    const remainingLocked = round2(Math.max(0, p.initial_pledge_amount - alreadyReleased));
    const proRataRelease = round2(freedAmount * share);
    const appliedRelease = round2(Math.min(remainingLocked, proRataRelease));

    const newFromRepayments =
      triggerSource === 'LOAN_REPAYMENT'
        ? round2(p.released_from_repayments + appliedRelease)
        : p.released_from_repayments;
    const newFromSavings =
      triggerSource === 'BOSA_SAVINGS_GROWTH'
        ? round2(p.released_from_savings_growth + appliedRelease)
        : p.released_from_savings_growth;

    const newTotalReleased = round2(newFromRepayments + newFromSavings);
    const isFullyReleased = p.initial_pledge_amount - newTotalReleased <= 0.01;

    updates.set(p.id, {
      ...p,
      released_from_repayments: newFromRepayments,
      released_from_savings_growth: newFromSavings,
      status: isFullyReleased ? 'RELEASED' : p.status,
    });
  }

  return pledges.map((p) => updates.get(p.id) ?? p);
}

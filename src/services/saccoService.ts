import {
  AuditLog,
  CheckoffBatch,
  CheckoffLineItem,
  ExpenseCategory,
  ExpenseRecord,
  GuarantorPledge,
  LedgerEntry,
  Loan,
  LoanProduct,
  LoanProductCode,
  Member,
  MemberGroup,
  PendingPayment,
  PendingPaymentPurpose,
  PermissionKey,
  RoleCategory,
  SaccoBilling,
  SaccoDatabase,
  Tenant,
  UserAccount,
} from '../types/sacco';
import {
  buildDefaultRolesAndPermissions,
  createInitialSeedData,
} from '../data/seedData';
import { round2, simulatedSha256 } from '../utils/formatters';
import {
  computeLoanRemainingBalance,
  computeMemberBalances,
} from '../utils/ledgerEngine';
import {
  calculateAdvanceTerms,
  calculateNormalLoanTerms,
  calculateNormalLoanTopUp,
  validateMaxMonthlyDeduction,
} from '../utils/loanEngine';
import {
  applyProRataGuarantorRelease,
  calculateDepositShortfall,
} from '../utils/guarantorEngine';

const STORAGE_KEY = 'jafric86_sacco_platform_db_v1';

export const EXECUTIVE_ROLES: RoleCategory[] = [
  'CHAIRPERSON',
  'VICE_CHAIRPERSON',
  'TREASURER',
  'SECRETARY',
];

export function isExecutiveRole(role: RoleCategory): boolean {
  return EXECUTIVE_ROLES.includes(role);
}

export function loadDatabase(): SaccoDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = createInitialSeedData();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as SaccoDatabase;
    if (!parsed || !Array.isArray(parsed.tenants) || parsed.tenants.length === 0) {
      const seeded = createInitialSeedData();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed;
  } catch {
    const seeded = createInitialSeedData();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }
}

export function saveDatabase(db: SaccoDatabase): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function resetDatabaseToSeed(): SaccoDatabase {
  const seeded = createInitialSeedData();
  saveDatabase(seeded);
  return seeded;
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function getUserPermissions(
  db: SaccoDatabase,
  tenantId: string,
  roleCategory: RoleCategory
): PermissionKey[] {
  if (roleCategory === 'SUPER_ADMIN') return [];
  const rp = db.role_permissions.find(
    (p) => p.tenant_id === tenantId && p.role_category === roleCategory
  );
  return rp ? rp.permissions : [];
}

export function hasPermission(
  db: SaccoDatabase,
  user: UserAccount,
  tenantId: string,
  permission: PermissionKey
): boolean {
  if (user.role_category === 'SUPER_ADMIN') return false;
  if (user.tenant_id !== tenantId) return false;
  return getUserPermissions(db, tenantId, user.role_category).includes(permission);
}

function assertNotSuperAdminOperational(actor: UserAccount): void {
  if (actor.role_category === 'SUPER_ADMIN') {
    throw new Error(
      'Operational Restriction: System Super-Admin cannot interfere in SACCO day-to-day operations.'
    );
  }
}

function assertTenantMatch(entityTenantId: string, activeTenantId: string): void {
  if (entityTenantId !== activeTenantId) {
    throw new Error('Tenant Isolation Violation: Cross-tenant access blocked.');
  }
}

function appendAudit(
  db: SaccoDatabase,
  params: {
    tenantId: string;
    actor: UserAccount;
    action: string;
    entityType: string;
    entityId: string;
    details: string;
  }
): AuditLog[] {
  const timestamp = new Date().toISOString();
  const payload = `${params.tenantId}|${timestamp}|${params.actor.id}|${params.action}|${params.entityId}|${params.details}`;
  const log: AuditLog = {
    id: makeId('aud'),
    tenant_id: params.tenantId,
    timestamp,
    actor_user_id: params.actor.id,
    actor_name: params.actor.full_name,
    actor_role: params.actor.role_category,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    details: params.details,
    sha256_hash: simulatedSha256(payload),
  };
  return [log, ...db.audit_logs];
}

// ============================================================
// TENANT-ISOLATED QUERIES
// ============================================================

export function getTenantScopedData(db: SaccoDatabase, tenantId: string) {
  return {
    tenant: db.tenants.find((t) => t.id === tenantId) ?? null,
    billing: db.sacco_billing.find((b) => b.tenant_id === tenantId) ?? null,
    memberGroups: db.member_groups.filter((g) => g.tenant_id === tenantId),
    roles: db.roles.filter((r) => r.tenant_id === tenantId),
    rolePermissions: db.role_permissions.filter((p) => p.tenant_id === tenantId),
    users: db.users.filter((u) => u.tenant_id === tenantId),
    members: db.members.filter((m) => m.tenant_id === tenantId),
    loanProducts: db.loan_products.filter((lp) => lp.tenant_id === tenantId),
    loans: db.loans.filter((l) => l.tenant_id === tenantId),
    guarantors: db.guarantors.filter((g) => g.tenant_id === tenantId),
    ledgerEntries: db.ledger_entries.filter((e) => e.tenant_id === tenantId),
    pendingPayments: db.pending_payments.filter((p) => p.tenant_id === tenantId),
    checkoffBatches: db.checkoff_batches.filter((c) => c.tenant_id === tenantId),
    expenses: db.expenses.filter((e) => e.tenant_id === tenantId),
    auditLogs: db.audit_logs.filter((a) => a.tenant_id === tenantId),
  };
}

// ============================================================
// SUPER ADMIN PROVISIONING & GOVERNANCE ACTIONS
// ============================================================

export function createTenantBySuperAdmin(
  db: SaccoDatabase,
  actor: UserAccount,
  input: {
    name: string;
    subdomain: string;
    registration_number: string;
    primary_color: string;
    paybill_number: string;
    account_number: string;
    account_display_name: string;
    support_phone: string;
    support_email: string;
    subscription_fee_kes: number;
    billing_cycle: SaccoBilling['billing_cycle'];
    employer_groups: string[];
  }
): { db: SaccoDatabase; newTenantId: string } {
  if (actor.role_category !== 'SUPER_ADMIN') {
    throw new Error('Only System Super-Admin can onboard new SACCO tenants.');
  }

  const newTenantId = makeId('tenant');
  const initials = input.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'SC';

  const newTenant: Tenant = {
    id: newTenantId,
    name: input.name.trim(),
    subdomain: input.subdomain.trim().toLowerCase(),
    registration_number: input.registration_number.trim(),
    primary_color: input.primary_color || '#064E3B',
    theme_mode: 'light',
    logo_initials: initials,
    paybill_number: input.paybill_number.trim(),
    account_number: input.account_number.trim(),
    account_display_name: input.account_display_name.trim(),
    support_phone: input.support_phone.trim(),
    support_email: input.support_email.trim(),
    status: 'ACTIVE',
    min_monthly_savings: 2000,
    normal_loan_multiplier: 2,
    max_loan_term_months: 24,
    normal_loan_monthly_interest_rate: 0.01,
    advance_interest_rate: 0.1,
    insurance_rate: 0.03,
    topup_fee_rate: 0.1,
    default_max_monthly_deduction: 45000,
    executive_quorum_required: 2,
    credit_quorum_required: 2,
    created_at: new Date().toISOString(),
  };

  const newBilling: SaccoBilling = {
    id: makeId('bill'),
    tenant_id: newTenantId,
    plan_name: 'Standard White-Label SACCO Plan',
    subscription_fee_kes: round2(input.subscription_fee_kes),
    billing_cycle: input.billing_cycle,
    next_due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    total_paid_ytd: round2(input.subscription_fee_kes),
    payment_status: 'PAID',
    last_payment_date: new Date().toISOString().slice(0, 10),
    invoice_ref: `JAF-INV-${Date.now().toString().slice(-6)}`,
  };

  const groups: MemberGroup[] = (input.employer_groups.length > 0
    ? input.employer_groups
    : ['General Payroll']
  ).map((gName, idx) => ({
    id: makeId(`grp-${idx}`),
    tenant_id: newTenantId,
    name: gName.trim(),
    code: gName.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || `GRP${idx + 1}`,
    contact_person: 'Payroll Administrator',
    contact_email: `payroll@${input.subdomain}`,
    payroll_cutoff_day: 25,
    default_max_deduction: 45000,
  }));

  const { roles, permissions } = buildDefaultRolesAndPermissions(newTenantId);

  const products: LoanProduct[] = [
    {
      id: makeId('lp-norm'),
      tenant_id: newTenantId,
      code: 'NORMAL_LOAN',
      name: 'Normal Loan',
      description: '2x BOSA deposit multiplier, up to 24 months at 1% reducing balance, 3% insurance.',
      bosa_multiplier: 2,
      max_term_months: 24,
      interest_rate_per_month: 0.01,
      interest_method: 'REDUCING_BALANCE',
      insurance_rate: 0.03,
      topup_fee_rate: 0.1,
      allow_topup: true,
    },
    {
      id: makeId('lp-adv'),
      tenant_id: newTenantId,
      code: 'ADVANCE',
      name: 'Advance',
      description: '10% interest & 3% insurance, repaid in full by month-end.',
      bosa_multiplier: 1,
      max_term_months: 1,
      interest_rate_per_month: 0.1,
      interest_method: 'FLAT_EOM',
      insurance_rate: 0.03,
      topup_fee_rate: 0.1,
      allow_topup: false,
    },
  ];

  const nextDb: SaccoDatabase = {
    ...db,
    tenants: [...db.tenants, newTenant],
    sacco_billing: [...db.sacco_billing, newBilling],
    member_groups: [...db.member_groups, ...groups],
    roles: [...db.roles, ...roles],
    role_permissions: [...db.role_permissions, ...permissions],
    loan_products: [...db.loan_products, ...products],
    audit_logs: appendAudit(db, {
      tenantId: 'SYSTEM',
      actor,
      action: 'TENANT_ONBOARDED',
      entityType: 'TENANT',
      entityId: newTenantId,
      details: `Onboarded SACCO ${newTenant.name} (${newTenant.subdomain}) on ${newBilling.billing_cycle} billing KES ${newBilling.subscription_fee_kes}.`,
    }),
  };
  saveDatabase(nextDb);
  return { db: nextDb, newTenantId };
}

export function updateTenantConfigBySuperAdmin(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  updates: Partial<Tenant>
): SaccoDatabase {
  if (actor.role_category !== 'SUPER_ADMIN') {
    throw new Error('Only System Super-Admin can alter tenant configuration.');
  }

  const nextTenants = db.tenants.map((t) =>
    t.id === tenantId ? { ...t, ...updates, id: t.id } : t
  );

  // Sync loan products if multiplier/rates/term updated
  const updatedTenant = nextTenants.find((t) => t.id === tenantId)!;
  const nextProducts = db.loan_products.map((lp) => {
    if (lp.tenant_id !== tenantId) return lp;
    if (lp.code === 'NORMAL_LOAN') {
      return {
        ...lp,
        bosa_multiplier: updatedTenant.normal_loan_multiplier,
        max_term_months: updatedTenant.max_loan_term_months,
        interest_rate_per_month: updatedTenant.normal_loan_monthly_interest_rate,
        insurance_rate: updatedTenant.insurance_rate,
        topup_fee_rate: updatedTenant.topup_fee_rate,
      };
    }
    return {
      ...lp,
      interest_rate_per_month: updatedTenant.advance_interest_rate,
      insurance_rate: updatedTenant.insurance_rate,
    };
  });

  const nextDb: SaccoDatabase = {
    ...db,
    tenants: nextTenants,
    loan_products: nextProducts,
    audit_logs: appendAudit(db, {
      tenantId: 'SYSTEM',
      actor,
      action: 'TENANT_PARAMS_UPDATED',
      entityType: 'TENANT',
      entityId: tenantId,
      details: `Updated SACCO parameters/status for ${updatedTenant.name}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function updateTenantBillingBySuperAdmin(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  updates: Partial<SaccoBilling>
): SaccoDatabase {
  if (actor.role_category !== 'SUPER_ADMIN') {
    throw new Error('Only System Super-Admin can manage SACCO billing.');
  }

  const nextBilling = db.sacco_billing.map((b) =>
    b.tenant_id === tenantId ? { ...b, ...updates, tenant_id: tenantId } : b
  );

  const nextDb: SaccoDatabase = {
    ...db,
    sacco_billing: nextBilling,
    audit_logs: appendAudit(db, {
      tenantId: 'SYSTEM',
      actor,
      action: 'BILLING_UPDATED',
      entityType: 'SACCO_BILLING',
      entityId: tenantId,
      details: `Updated subscription billing configuration for tenant ${tenantId}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function updateRolePermissionsBySuperAdmin(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  roleCategory: RoleCategory,
  permissions: PermissionKey[]
): SaccoDatabase {
  if (actor.role_category !== 'SUPER_ADMIN') {
    throw new Error('Only System Super-Admin can configure role authority matrices.');
  }
  // Enforce structural boundary: Credit Committee cannot hold Expense/Payment approval permissions
  const sanitized =
    roleCategory === 'CREDIT_COMMITTEE'
      ? permissions.filter(
          (p) => p !== 'APPROVE_PAYMENTS_EXPENSES' && p !== 'VERIFY_BANK_PAYMENTS'
        )
      : permissions;

  const nextPerms = db.role_permissions.map((rp) =>
    rp.tenant_id === tenantId && rp.role_category === roleCategory
      ? { ...rp, permissions: sanitized }
      : rp
  );

  const nextDb: SaccoDatabase = {
    ...db,
    role_permissions: nextPerms,
    audit_logs: appendAudit(db, {
      tenantId: 'SYSTEM',
      actor,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'ROLE_PERMISSION',
      entityId: `${tenantId}:${roleCategory}`,
      details: `Updated permissions for ${roleCategory}: [${sanitized.join(', ')}]`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function createUserAndOptionalMemberBySuperAdmin(
  db: SaccoDatabase,
  actor: UserAccount,
  input: {
    tenant_id: string;
    full_name: string;
    email: string;
    phone: string;
    role_category: RoleCategory;
    member_group_id: string | null;
    also_create_member_profile: boolean;
    employee_code?: string;
    national_id?: string;
    kra_pin?: string;
    committed_monthly_savings?: number;
  }
): SaccoDatabase {
  if (actor.role_category !== 'SUPER_ADMIN') {
    throw new Error('Only System Super-Admin can provision platform users.');
  }
  if (input.role_category === 'SUPER_ADMIN') {
    throw new Error('Cannot assign SUPER_ADMIN role inside a SACCO tenant.');
  }

  const tenant = db.tenants.find((t) => t.id === input.tenant_id);
  if (!tenant) throw new Error('Target SACCO tenant not found.');

  const role = db.roles.find(
    (r) => r.tenant_id === input.tenant_id && r.category === input.role_category
  );
  if (!role) throw new Error('Role definition not found for tenant.');

  let memberId: string | null = null;
  let nextMembers = db.members;

  if (input.also_create_member_profile || input.role_category === 'MEMBER') {
    const groupId =
      input.member_group_id ||
      db.member_groups.find((g) => g.tenant_id === input.tenant_id)?.id ||
      '';
    memberId = makeId('mem');
    const tenantMemberCount = db.members.filter((m) => m.tenant_id === input.tenant_id).length;
    const newMember: Member = {
      id: memberId,
      tenant_id: input.tenant_id,
      member_group_id: groupId,
      member_number: `${tenant.logo_initials}-${String(tenantMemberCount + 1).padStart(3, '0')}`,
      employee_code: input.employee_code?.trim() || `EMP-${tenantMemberCount + 101}`,
      full_name: input.full_name.trim(),
      national_id: input.national_id?.trim() || '30000000',
      kra_pin: input.kra_pin?.trim() || 'A000000000Z',
      phone: input.phone.trim(),
      email: input.email.trim(),
      next_of_kin_name: 'Primary Next of Kin',
      next_of_kin_relation: 'Family',
      next_of_kin_phone: input.phone.trim(),
      committed_monthly_savings: Math.max(
        tenant.min_monthly_savings,
        input.committed_monthly_savings ?? tenant.min_monthly_savings
      ),
      max_monthly_deduction: tenant.default_max_monthly_deduction,
      initial_bosa_baseline_for_guarantor_release: 0,
      joined_at: new Date().toISOString(),
      status: 'ACTIVE',
    };
    nextMembers = [...db.members, newMember];
  }

  const newUser: UserAccount = {
    id: makeId('usr'),
    tenant_id: input.tenant_id,
    full_name: input.full_name.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    role_category: input.role_category,
    role_id: role.id,
    member_id: memberId,
    member_group_id: input.member_group_id,
    status: 'ACTIVE',
    created_at: new Date().toISOString(),
  };

  const nextDb: SaccoDatabase = {
    ...db,
    members: nextMembers,
    users: [...db.users, newUser],
    audit_logs: appendAudit(db, {
      tenantId: 'SYSTEM',
      actor,
      action: 'USER_PROVISIONED',
      entityType: 'USER',
      entityId: newUser.id,
      details: `Created user ${newUser.full_name} (${newUser.role_category}) under ${tenant.name}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// MEMBER SAVINGS CONTROL & TREASURER MAX DEDUCTION CAP
// ============================================================

export function updateMemberMaxDeduction(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  memberId: string,
  newMaxDeduction: number
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'SET_MAX_DEDUCTIONS')) {
    throw new Error('Permission Denied: Only authorized officials (Treasurer) can set max monthly deductions.');
  }
  const member = db.members.find((m) => m.id === memberId);
  if (!member) throw new Error('Member not found.');
  assertTenantMatch(member.tenant_id, tenantId);

  const cleanMax = round2(Math.max(0, newMaxDeduction));
  const nextMembers = db.members.map((m) =>
    m.id === memberId ? { ...m, max_monthly_deduction: cleanMax } : m
  );

  const nextDb: SaccoDatabase = {
    ...db,
    members: nextMembers,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'MAX_DEDUCTION_UPDATED',
      entityType: 'MEMBER',
      entityId: memberId,
      details: `Updated Max Monthly Deduction for ${member.full_name} to KES ${cleanMax.toFixed(2)}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function updateMemberCommittedSavings(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  memberId: string,
  newMonthlySavings: number
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  const tenant = db.tenants.find((t) => t.id === tenantId);
  if (!tenant) throw new Error('Tenant not found.');
  const member = db.members.find((m) => m.id === memberId);
  if (!member) throw new Error('Member not found.');
  assertTenantMatch(member.tenant_id, tenantId);

  const cleanSavings = round2(newMonthlySavings);
  if (cleanSavings < tenant.min_monthly_savings) {
    throw new Error(
      `Minimum Monthly Savings is KES ${tenant.min_monthly_savings.toLocaleString('en-KE', {
        minimumFractionDigits: 2,
      })}.`
    );
  }

  const activeLoanInstallments = db.loans
    .filter((l) => l.tenant_id === tenantId && l.member_id === memberId && l.status === 'ACTIVE')
    .reduce((sum, l) => sum + l.monthly_installment, 0);

  const capCheck = validateMaxMonthlyDeduction({
    committedMonthlySavings: cleanSavings,
    activeMonthlyLoanInstallments: activeLoanInstallments,
    maxMonthlyDeduction: member.max_monthly_deduction,
  });

  if (!capCheck.isWithinCap) {
    throw new Error(
      `Deduction Cap Exceeded: Projected deduction (KES ${capCheck.projectedTotalDeduction.toFixed(
        2
      )}) exceeds Treasurer's limit (KES ${capCheck.maxMonthlyDeduction.toFixed(2)}).`
    );
  }

  const nextMembers = db.members.map((m) =>
    m.id === memberId ? { ...m, committed_monthly_savings: cleanSavings } : m
  );

  const nextDb: SaccoDatabase = {
    ...db,
    members: nextMembers,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'MEMBER_SAVINGS_UPDATED',
      entityType: 'MEMBER',
      entityId: memberId,
      details: `${member.full_name} adjusted committed monthly savings to KES ${cleanSavings.toFixed(2)}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// INTERNAL HELPER: DUAL-TRIGGER PRO-RATA GUARANTOR RELEASE
// ============================================================

function triggerGuarantorReleaseForMemberAction(
  guarantors: GuarantorPledge[],
  loans: Loan[],
  tenantId: string,
  borrowerMemberId: string,
  freedAmount: number,
  triggerSource: 'LOAN_REPAYMENT' | 'BOSA_SAVINGS_GROWTH',
  specificLoanId?: string | null
): GuarantorPledge[] {
  if (freedAmount <= 0) return guarantors;

  if (specificLoanId) {
    return applyProRataGuarantorRelease({
      pledges: guarantors,
      tenantId,
      loanId: specificLoanId,
      freedAmount,
      triggerSource,
    });
  }

  // For BOSA savings growth, distribute across borrower's active guaranteed loans
  const activeBorrowerLoans = loans.filter(
    (l) => l.tenant_id === tenantId && l.member_id === borrowerMemberId && l.status === 'ACTIVE'
  );
  let updated = guarantors;
  for (const loan of activeBorrowerLoans) {
    updated = applyProRataGuarantorRelease({
      pledges: updated,
      tenantId,
      loanId: loan.id,
      freedAmount,
      triggerSource,
    });
  }
  return updated;
}

// ============================================================
// EMPLOYER CHECK-OFF GENERATION, CHEQUE VERIFICATION & QUORUM POSTING
// ============================================================

export function generateCheckoffBatch(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  memberGroupId: string,
  periodMonth: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'GENERATE_CHECKOFF')) {
    throw new Error('Permission Denied: Missing GENERATE_CHECKOFF permission.');
  }

  const group = db.member_groups.find((g) => g.id === memberGroupId);
  if (!group) throw new Error('Employer Business group not found.');
  assertTenantMatch(group.tenant_id, tenantId);

  const groupMembers = db.members.filter(
    (m) => m.tenant_id === tenantId && m.member_group_id === memberGroupId && m.status === 'ACTIVE'
  );

  const lineItems: CheckoffLineItem[] = groupMembers.map((m) => {
    const activeLoans = db.loans.filter(
      (l) => l.tenant_id === tenantId && l.member_id === m.id && l.status === 'ACTIVE'
    );
    let scheduledPrincipal = 0;
    let scheduledInterest = 0;
    let primaryLoanId: string | null = null;

    for (const loan of activeLoans) {
      const rem = computeLoanRemainingBalance(db.ledger_entries, tenantId, loan.id);
      if (rem <= 0) continue;
      if (!primaryLoanId) primaryLoanId = loan.id;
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
      member_id: m.id,
      employee_code: m.employee_code,
      member_name: m.full_name,
      committed_savings: committedSavings,
      scheduled_loan_principal: scheduledPrincipal,
      scheduled_loan_interest: scheduledInterest,
      loan_id: primaryLoanId,
      total_deduction: round2(committedSavings + scheduledPrincipal + scheduledInterest),
    };
  });

  const expectedTotal = round2(lineItems.reduce((s, l) => s + l.total_deduction, 0));
  const batchId = makeId('chk');
  const batchCode = `CHK-${periodMonth}-${group.code}`;

  const newBatch: CheckoffBatch = {
    id: batchId,
    tenant_id: tenantId,
    batch_code: batchCode,
    member_group_id: memberGroupId,
    member_group_name: group.name,
    period_month: periodMonth,
    line_items: lineItems,
    expected_total: expectedTotal,
    received_amount: null,
    cheque_or_bank_ref: null,
    generated_by_user_id: actor.id,
    treasurer_verified_by: null,
    treasurer_verified_at: null,
    executive_approvals: [],
    status: 'GENERATED_AWAITING_CHEQUE',
    created_at: new Date().toISOString(),
    posted_at: null,
  };

  const nextDb: SaccoDatabase = {
    ...db,
    checkoff_batches: [newBatch, ...db.checkoff_batches],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'CHECKOFF_BATCH_GENERATED',
      entityType: 'CHECKOFF_BATCH',
      entityId: batchId,
      details: `Generated ${batchCode} for ${group.name} (${lineItems.length} employees, Expected KES ${expectedTotal.toFixed(2)}).`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function verifyCheckoffChequeByTreasurer(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  batchId: string,
  chequeOrBankRef: string,
  receivedAmount: number
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'VERIFY_BANK_PAYMENTS')) {
    throw new Error('Permission Denied: Only Treasurer (VERIFY_BANK_PAYMENTS) can verify employer cheques.');
  }
  const batch = db.checkoff_batches.find((b) => b.id === batchId);
  if (!batch) throw new Error('Check-off batch not found.');
  assertTenantMatch(batch.tenant_id, tenantId);
  if (batch.status !== 'GENERATED_AWAITING_CHEQUE') {
    throw new Error('Batch has already been bank-verified.');
  }
  if (!chequeOrBankRef.trim()) {
    throw new Error('Cheque / Bank Reference is required.');
  }
  if (receivedAmount <= 0) {
    throw new Error('Received amount must be greater than zero.');
  }

  const now = new Date().toISOString();
  const nextBatches = db.checkoff_batches.map((b) =>
    b.id === batchId
      ? {
          ...b,
          cheque_or_bank_ref: chequeOrBankRef.trim(),
          received_amount: round2(receivedAmount),
          treasurer_verified_by: actor.id,
          treasurer_verified_at: now,
          status: 'BANK_VERIFIED_BY_TREASURER' as const,
        }
      : b
  );

  const nextDb: SaccoDatabase = {
    ...db,
    checkoff_batches: nextBatches,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'CHECKOFF_BANK_VERIFIED',
      entityType: 'CHECKOFF_BATCH',
      entityId: batchId,
      details: `Treasurer verified cheque ${chequeOrBankRef.trim()} for ${batch.batch_code} (Received KES ${round2(receivedAmount).toFixed(2)}).`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function approveCheckoffBatchByExecutive(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  batchId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!isExecutiveRole(actor.role_category) || !hasPermission(db, actor, tenantId, 'APPROVE_PAYMENTS_EXPENSES')) {
    throw new Error('Permission Denied: Only Executive Management (Chairperson, Vice Chairperson, Secretary) can approve check-off batches.');
  }

  const batch = db.checkoff_batches.find((b) => b.id === batchId);
  if (!batch) throw new Error('Check-off batch not found.');
  assertTenantMatch(batch.tenant_id, tenantId);

  if (batch.status !== 'BANK_VERIFIED_BY_TREASURER') {
    throw new Error('Check-off batch must be Bank Verified by Treasurer first.');
  }
  if (batch.treasurer_verified_by === actor.id || actor.role_category === 'TREASURER') {
    throw new Error('Segregation of Duties: Two other Executive Management officials (excluding Treasurer) must approve.');
  }
  if (batch.executive_approvals.includes(actor.id)) {
    throw new Error('You have already approved this check-off batch.');
  }

  const tenant = db.tenants.find((t) => t.id === tenantId)!;
  const requiredQuorum = tenant.executive_quorum_required || 2;
  const updatedApprovals = [...batch.executive_approvals, actor.id];
  const quorumMet = updatedApprovals.length >= requiredQuorum;

  let nextLedger = [...db.ledger_entries];
  let nextGuarantors = [...db.guarantors];
  let nextLoans = [...db.loans];
  const now = new Date().toISOString();
  const entryDate = now.slice(0, 10);

  if (quorumMet) {
    // Post every line item into immutable double-entry ledger_entries
    for (const item of batch.line_items) {
      const txGroup = makeId('txg-chk');
      if (item.committed_savings > 0) {
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txGroup,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: item.committed_savings,
            description: `Check-Off Savings (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txGroup,
            entry_date: entryDate,
            account_type: 'MEMBER_BOSA_DEPOSITS',
            member_id: item.member_id,
            loan_id: null,
            direction: 'CREDIT',
            amount: item.committed_savings,
            description: `Check-Off Savings (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );

        // Trigger Pro-Rata Guarantor Release from BOSA Savings Growth
        nextGuarantors = triggerGuarantorReleaseForMemberAction(
          nextGuarantors,
          nextLoans,
          tenantId,
          item.member_id,
          item.committed_savings,
          'BOSA_SAVINGS_GROWTH'
        );
      }

      if (item.scheduled_loan_principal > 0 && item.loan_id) {
        const txLoanP = makeId('txg-chkp');
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txLoanP,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: item.scheduled_loan_principal,
            description: `Check-Off Loan Principal (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txLoanP,
            entry_date: entryDate,
            account_type: 'MEMBER_LOAN_RECEIVABLE',
            member_id: item.member_id,
            loan_id: item.loan_id,
            direction: 'CREDIT',
            amount: item.scheduled_loan_principal,
            description: `Check-Off Loan Principal (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );

        // Trigger Pro-Rata Guarantor Release from Principal Repayment
        nextGuarantors = triggerGuarantorReleaseForMemberAction(
          nextGuarantors,
          nextLoans,
          tenantId,
          item.member_id,
          item.scheduled_loan_principal,
          'LOAN_REPAYMENT',
          item.loan_id
        );

        // Mark loan SETTLED if remaining balance reaches 0
        const remAfter = computeLoanRemainingBalance(nextLedger, tenantId, item.loan_id);
        if (remAfter <= 0.05) {
          nextLoans = nextLoans.map((l) =>
            l.id === item.loan_id ? { ...l, status: 'SETTLED' } : l
          );
        }
      }

      if (item.scheduled_loan_interest > 0 && item.loan_id) {
        const txLoanI = makeId('txg-chki');
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txLoanI,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: item.scheduled_loan_interest,
            description: `Check-Off Loan Interest (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txLoanI,
            entry_date: entryDate,
            account_type: 'SACCO_INTEREST_INCOME',
            member_id: item.member_id,
            loan_id: item.loan_id,
            direction: 'CREDIT',
            amount: item.scheduled_loan_interest,
            description: `Check-Off Loan Interest (${batch.batch_code}) — ${item.member_name}`,
            reference: batch.cheque_or_bank_ref || batch.batch_code,
            initiated_by_user_id: batch.treasurer_verified_by || actor.id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );
      }
    }
  }

  const nextBatches = db.checkoff_batches.map((b) =>
    b.id === batchId
      ? {
          ...b,
          executive_approvals: updatedApprovals,
          status: quorumMet ? ('APPROVED_AND_POSTED' as const) : b.status,
          posted_at: quorumMet ? now : null,
        }
      : b
  );

  const nextDb: SaccoDatabase = {
    ...db,
    checkoff_batches: nextBatches,
    ledger_entries: nextLedger,
    guarantors: nextGuarantors,
    loans: nextLoans,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: quorumMet ? 'CHECKOFF_POSTED_TO_LEDGER' : 'CHECKOFF_EXEC_APPROVED',
      entityType: 'CHECKOFF_BATCH',
      entityId: batchId,
      details: quorumMet
        ? `Quorum (${updatedApprovals.length}/${requiredQuorum}) completed. Posted ${batch.batch_code} to immutable ledger & triggered Pro-Rata Guarantor Release.`
        : `Executive approval (${updatedApprovals.length}/${requiredQuorum}) recorded for ${batch.batch_code}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// M-PESA PAYBILL SUBMISSIONS & TREASURER MANUAL PAYMENTS
// ============================================================

export function submitMpesaPaymentByMember(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  input: {
    member_id: string;
    purpose: PendingPaymentPurpose;
    loan_id: string | null;
    amount: number;
    mpesa_code: string;
    notes?: string;
  }
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  const member = db.members.find((m) => m.id === input.member_id);
  if (!member) throw new Error('Member not found.');
  assertTenantMatch(member.tenant_id, tenantId);

  const cleanCode = input.mpesa_code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,15}$/.test(cleanCode)) {
    throw new Error('Enter a valid M-Pesa confirmation code (6–15 alphanumeric characters, e.g., UBK9X4M2P1).');
  }
  if (input.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }
  if (input.purpose === 'LOAN_REPAYMENT' && !input.loan_id) {
    throw new Error('Select the active loan for Loan Repayment.');
  }

  const newPayment: PendingPayment = {
    id: makeId('pp'),
    tenant_id: tenantId,
    member_id: input.member_id,
    source: 'MPESA_PAYBILL',
    purpose: input.purpose,
    loan_id: input.purpose === 'LOAN_REPAYMENT' ? input.loan_id : null,
    amount: round2(input.amount),
    mpesa_or_bank_ref: cleanCode,
    submitted_by_user_id: actor.id,
    treasurer_verified_by: null,
    treasurer_verified_at: null,
    executive_approvals: [],
    status: 'PENDING_TREASURER_VERIFICATION',
    notes: input.notes?.trim() || `M-Pesa Paybill payment (${cleanCode})`,
    created_at: new Date().toISOString(),
  };

  const nextDb: SaccoDatabase = {
    ...db,
    pending_payments: [newPayment, ...db.pending_payments],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'MPESA_PAYMENT_SUBMITTED',
      entityType: 'PENDING_PAYMENT',
      entityId: newPayment.id,
      details: `${member.full_name} submitted M-Pesa ref ${cleanCode} for KES ${newPayment.amount.toFixed(2)} (${input.purpose}).`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function postManualPaymentByTreasurer(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  input: {
    member_id: string;
    purpose: PendingPaymentPurpose;
    loan_id: string | null;
    amount: number;
    bank_ref: string;
    notes: string;
  }
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'VERIFY_BANK_PAYMENTS')) {
    throw new Error('Permission Denied: Only Treasurer can post manual bank payments.');
  }
  const member = db.members.find((m) => m.id === input.member_id);
  if (!member) throw new Error('Member not found.');
  assertTenantMatch(member.tenant_id, tenantId);
  if (!input.bank_ref.trim()) throw new Error('Bank / Deposit Reference is required.');
  if (input.amount <= 0) throw new Error('Amount must be greater than zero.');

  const now = new Date().toISOString();
  const newPayment: PendingPayment = {
    id: makeId('pp'),
    tenant_id: tenantId,
    member_id: input.member_id,
    source: 'MANUAL_BANK_POST',
    purpose: input.purpose,
    loan_id: input.purpose === 'LOAN_REPAYMENT' ? input.loan_id : null,
    amount: round2(input.amount),
    mpesa_or_bank_ref: input.bank_ref.trim().toUpperCase(),
    submitted_by_user_id: actor.id,
    treasurer_verified_by: actor.id,
    treasurer_verified_at: now,
    executive_approvals: [], // Strictly requires 2 MORE Executive Management approvals
    status: 'TREASURER_VERIFIED_PENDING_EXEC',
    notes: input.notes.trim() || 'Manual bank deposit posted by Treasurer',
    created_at: now,
  };

  const nextDb: SaccoDatabase = {
    ...db,
    pending_payments: [newPayment, ...db.pending_payments],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'MANUAL_PAYMENT_POSTED',
      entityType: 'PENDING_PAYMENT',
      entityId: newPayment.id,
      details: `Treasurer posted manual payment ${newPayment.mpesa_or_bank_ref} (KES ${newPayment.amount.toFixed(2)}) for ${member.full_name}. Pending 2 executive approvals.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function verifyPaymentByTreasurer(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  paymentId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'VERIFY_BANK_PAYMENTS')) {
    throw new Error('Permission Denied: Only Treasurer can verify M-Pesa / bank receipts.');
  }
  const p = db.pending_payments.find((item) => item.id === paymentId);
  if (!p) throw new Error('Pending payment not found.');
  assertTenantMatch(p.tenant_id, tenantId);
  if (actor.member_id && actor.member_id === p.member_id) {
    throw new Error('Self-Approval Restricted: Handled by secondary quorum members.');
  }
  if (p.status !== 'PENDING_TREASURER_VERIFICATION') {
    throw new Error('Payment is already verified or processed.');
  }

  const now = new Date().toISOString();
  const nextPayments = db.pending_payments.map((item) =>
    item.id === paymentId
      ? {
          ...item,
          treasurer_verified_by: actor.id,
          treasurer_verified_at: now,
          status: 'TREASURER_VERIFIED_PENDING_EXEC' as const,
        }
      : item
  );

  const nextDb: SaccoDatabase = {
    ...db,
    pending_payments: nextPayments,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'PAYMENT_TREASURER_VERIFIED',
      entityType: 'PENDING_PAYMENT',
      entityId: paymentId,
      details: `Treasurer verified M-Pesa/Bank ref ${p.mpesa_or_bank_ref} (KES ${p.amount.toFixed(2)}). Awaiting 2 Executive approvals.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function approvePaymentByExecutive(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  paymentId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!isExecutiveRole(actor.role_category) || !hasPermission(db, actor, tenantId, 'APPROVE_PAYMENTS_EXPENSES')) {
    throw new Error('Permission Denied: Only Executive Management can approve payments (Credit Committee cannot approve payments).');
  }

  const p = db.pending_payments.find((item) => item.id === paymentId);
  if (!p) throw new Error('Payment not found.');
  assertTenantMatch(p.tenant_id, tenantId);

  if (actor.member_id && actor.member_id === p.member_id) {
    throw new Error('Self-Approval Restricted: Handled by secondary quorum members.');
  }
  if (p.submitted_by_user_id === actor.id || p.treasurer_verified_by === actor.id) {
    throw new Error('Segregation of Duties: Submitter/Treasurer cannot provide secondary Executive approval.');
  }
  if (p.status !== 'TREASURER_VERIFIED_PENDING_EXEC') {
    throw new Error('Payment must be verified by Treasurer first.');
  }
  if (p.executive_approvals.includes(actor.id)) {
    throw new Error('You have already approved this payment.');
  }

  const tenant = db.tenants.find((t) => t.id === tenantId)!;
  const requiredQuorum = tenant.executive_quorum_required || 2;
  const updatedApprovals = [...p.executive_approvals, actor.id];
  const quorumMet = updatedApprovals.length >= requiredQuorum;

  let nextLedger = [...db.ledger_entries];
  let nextGuarantors = [...db.guarantors];
  let nextLoans = [...db.loans];
  const now = new Date().toISOString();
  const entryDate = now.slice(0, 10);

  if (quorumMet) {
    const member = db.members.find((m) => m.id === p.member_id);
    const memberName = member?.full_name || p.member_id;

    if (p.purpose === 'SHARE_CAPITAL' || p.purpose === 'BOSA_SAVINGS') {
      const creditAcc =
        p.purpose === 'SHARE_CAPITAL' ? 'MEMBER_SHARE_CAPITAL' : 'MEMBER_BOSA_DEPOSITS';
      const txGroup = makeId('txg-pay');
      nextLedger.push(
        {
          id: makeId('le'),
          tenant_id: tenantId,
          transaction_group_id: txGroup,
          entry_date: entryDate,
          account_type: 'SACCO_BANK_CASH',
          member_id: null,
          loan_id: null,
          direction: 'DEBIT',
          amount: p.amount,
          description: `${p.source === 'MPESA_PAYBILL' ? 'M-Pesa Paybill' : 'Bank Deposit'} ${p.purpose} — ${memberName}`,
          reference: p.mpesa_or_bank_ref,
          initiated_by_user_id: p.submitted_by_user_id,
          verified_by_user_id: actor.id,
          is_correction: false,
          corrects_entry_id: null,
          created_at: now,
        },
        {
          id: makeId('le'),
          tenant_id: tenantId,
          transaction_group_id: txGroup,
          entry_date: entryDate,
          account_type: creditAcc,
          member_id: p.member_id,
          loan_id: null,
          direction: 'CREDIT',
          amount: p.amount,
          description: `${p.source === 'MPESA_PAYBILL' ? 'M-Pesa Paybill' : 'Bank Deposit'} ${p.purpose} — ${memberName}`,
          reference: p.mpesa_or_bank_ref,
          initiated_by_user_id: p.submitted_by_user_id,
          verified_by_user_id: actor.id,
          is_correction: false,
          corrects_entry_id: null,
          created_at: now,
        }
      );

      if (p.purpose === 'BOSA_SAVINGS') {
        nextGuarantors = triggerGuarantorReleaseForMemberAction(
          nextGuarantors,
          nextLoans,
          tenantId,
          p.member_id,
          p.amount,
          'BOSA_SAVINGS_GROWTH'
        );
      }
    } else if (p.purpose === 'LOAN_REPAYMENT' && p.loan_id) {
      const loan = nextLoans.find((l) => l.id === p.loan_id);
      const remainingBefore = computeLoanRemainingBalance(nextLedger, tenantId, p.loan_id);
      const interestDue = loan ? round2(remainingBefore * loan.interest_rate) : 0;
      const interestPaid = round2(Math.min(p.amount, interestDue));
      const principalPaid = round2(Math.min(remainingBefore, Math.max(0, p.amount - interestPaid)));
      const excessToBosa = round2(Math.max(0, p.amount - interestPaid - principalPaid));

      if (principalPaid > 0) {
        const txP = makeId('txg-rep-p');
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txP,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: principalPaid,
            description: `Loan Principal Repayment (${loan?.loan_number || p.loan_id}) — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txP,
            entry_date: entryDate,
            account_type: 'MEMBER_LOAN_RECEIVABLE',
            member_id: p.member_id,
            loan_id: p.loan_id,
            direction: 'CREDIT',
            amount: principalPaid,
            description: `Loan Principal Repayment (${loan?.loan_number || p.loan_id}) — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );

        nextGuarantors = triggerGuarantorReleaseForMemberAction(
          nextGuarantors,
          nextLoans,
          tenantId,
          p.member_id,
          principalPaid,
          'LOAN_REPAYMENT',
          p.loan_id
        );
      }

      if (interestPaid > 0) {
        const txI = makeId('txg-rep-i');
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txI,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: interestPaid,
            description: `Loan Interest Repayment (${loan?.loan_number || p.loan_id}) — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txI,
            entry_date: entryDate,
            account_type: 'SACCO_INTEREST_INCOME',
            member_id: p.member_id,
            loan_id: p.loan_id,
            direction: 'CREDIT',
            amount: interestPaid,
            description: `Loan Interest Repayment (${loan?.loan_number || p.loan_id}) — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );
      }

      if (excessToBosa > 0) {
        const txE = makeId('txg-rep-ex');
        nextLedger.push(
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txE,
            entry_date: entryDate,
            account_type: 'SACCO_BANK_CASH',
            member_id: null,
            loan_id: null,
            direction: 'DEBIT',
            amount: excessToBosa,
            description: `Excess Repayment Credited to BOSA — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          },
          {
            id: makeId('le'),
            tenant_id: tenantId,
            transaction_group_id: txE,
            entry_date: entryDate,
            account_type: 'MEMBER_BOSA_DEPOSITS',
            member_id: p.member_id,
            loan_id: null,
            direction: 'CREDIT',
            amount: excessToBosa,
            description: `Excess Repayment Credited to BOSA — ${memberName}`,
            reference: p.mpesa_or_bank_ref,
            initiated_by_user_id: p.submitted_by_user_id,
            verified_by_user_id: actor.id,
            is_correction: false,
            corrects_entry_id: null,
            created_at: now,
          }
        );
      }

      const remAfter = computeLoanRemainingBalance(nextLedger, tenantId, p.loan_id);
      if (remAfter <= 0.05) {
        nextLoans = nextLoans.map((l) => (l.id === p.loan_id ? { ...l, status: 'SETTLED' } : l));
      }
    }
  }

  const nextPayments = db.pending_payments.map((item) =>
    item.id === paymentId
      ? {
          ...item,
          executive_approvals: updatedApprovals,
          status: quorumMet ? ('POSTED_TO_LEDGER' as const) : item.status,
        }
      : item
  );

  const nextDb: SaccoDatabase = {
    ...db,
    pending_payments: nextPayments,
    ledger_entries: nextLedger,
    guarantors: nextGuarantors,
    loans: nextLoans,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: quorumMet ? 'PAYMENT_POSTED_TO_LEDGER' : 'PAYMENT_EXEC_APPROVED',
      entityType: 'PENDING_PAYMENT',
      entityId: paymentId,
      details: quorumMet
        ? `Posted payment ${p.mpesa_or_bank_ref} (KES ${p.amount.toFixed(2)}) to immutable ledger.`
        : `Executive approval (${updatedApprovals.length}/${requiredQuorum}) recorded for ${p.mpesa_or_bank_ref}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// MANAGEMENT EXPENSE RECORDING & 2-APPROVAL WORKFLOW
// ============================================================

export function submitExpenseRecord(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  input: {
    category: ExpenseCategory;
    amount: number;
    description: string;
    attributed_member_id: string | null;
    receipt_ref: string;
  }
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'RECORD_EXPENSES')) {
    throw new Error('Permission Denied: You do not have permission to record expenses.');
  }
  if (input.amount <= 0) throw new Error('Expense amount must be greater than zero.');
  if (!input.description.trim()) throw new Error('Expense description is required.');
  if (!input.receipt_ref.trim()) throw new Error('Receipt reference is required.');

  const expId = makeId('exp');
  const expRef = `EXP-${new Date().getFullYear()}-${String(
    db.expenses.filter((e) => e.tenant_id === tenantId).length + 101
  )}`;

  const newExp: ExpenseRecord = {
    id: expId,
    tenant_id: tenantId,
    expense_ref: expRef,
    category: input.category,
    amount: round2(input.amount),
    description: input.description.trim(),
    attributed_member_id: input.attributed_member_id || null,
    receipt_ref: input.receipt_ref.trim(),
    submitted_by_user_id: actor.id,
    executive_approvals: [],
    status: 'PENDING_EXEC_QUORUM',
    rejected_by: null,
    created_at: new Date().toISOString(),
    posted_at: null,
  };

  const nextDb: SaccoDatabase = {
    ...db,
    expenses: [newExp, ...db.expenses],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'EXPENSE_SUBMITTED',
      entityType: 'EXPENSE',
      entityId: expId,
      details: `Submitted ${expRef} (${input.category}) for KES ${newExp.amount.toFixed(2)}. Pending 2 Executive approvals.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function approveExpenseByExecutive(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  expenseId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  // Credit Committee is strictly forbidden from approving expenses
  if (
    actor.role_category === 'CREDIT_COMMITTEE' ||
    !isExecutiveRole(actor.role_category) ||
    !hasPermission(db, actor, tenantId, 'APPROVE_PAYMENTS_EXPENSES')
  ) {
    throw new Error(
      'Authority Boundary: Only Executive Management (Chairperson, Vice Chairperson, Treasurer, Secretary) can approve expenses. Credit Committee cannot approve expenses.'
    );
  }

  const exp = db.expenses.find((e) => e.id === expenseId);
  if (!exp) throw new Error('Expense record not found.');
  assertTenantMatch(exp.tenant_id, tenantId);

  if (exp.submitted_by_user_id === actor.id || (actor.member_id && exp.attributed_member_id === actor.member_id)) {
    throw new Error('Self-Approval Restricted: Handled by secondary quorum members.');
  }
  if (exp.status !== 'PENDING_EXEC_QUORUM') {
    throw new Error('Expense is already finalized.');
  }
  if (exp.executive_approvals.includes(actor.id)) {
    throw new Error('You have already approved this expense.');
  }

  const tenant = db.tenants.find((t) => t.id === tenantId)!;
  const requiredQuorum = tenant.executive_quorum_required || 2;
  const updatedApprovals = [...exp.executive_approvals, actor.id];
  const quorumMet = updatedApprovals.length >= requiredQuorum;

  const now = new Date().toISOString();
  const entryDate = now.slice(0, 10);
  let nextLedger = [...db.ledger_entries];

  if (quorumMet) {
    const txGroup = makeId('txg-exp');
    nextLedger.push(
      {
        id: makeId('le'),
        tenant_id: tenantId,
        transaction_group_id: txGroup,
        entry_date: entryDate,
        account_type: 'SACCO_OPERATING_EXPENSE',
        member_id: exp.attributed_member_id,
        loan_id: null,
        direction: 'DEBIT',
        amount: exp.amount,
        description: `${exp.category}: ${exp.description}`,
        reference: exp.expense_ref,
        initiated_by_user_id: exp.submitted_by_user_id,
        verified_by_user_id: actor.id,
        is_correction: false,
        corrects_entry_id: null,
        created_at: now,
      },
      {
        id: makeId('le'),
        tenant_id: tenantId,
        transaction_group_id: txGroup,
        entry_date: entryDate,
        account_type: 'SACCO_BANK_CASH',
        member_id: null,
        loan_id: null,
        direction: 'CREDIT',
        amount: exp.amount,
        description: `${exp.category}: ${exp.description}`,
        reference: exp.expense_ref,
        initiated_by_user_id: exp.submitted_by_user_id,
        verified_by_user_id: actor.id,
        is_correction: false,
        corrects_entry_id: null,
        created_at: now,
      }
    );
  }

  const nextExpenses = db.expenses.map((e) =>
    e.id === expenseId
      ? {
          ...e,
          executive_approvals: updatedApprovals,
          status: quorumMet ? ('APPROVED_AND_POSTED' as const) : e.status,
          posted_at: quorumMet ? now : null,
        }
      : e
  );

  const nextDb: SaccoDatabase = {
    ...db,
    expenses: nextExpenses,
    ledger_entries: nextLedger,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: quorumMet ? 'EXPENSE_POSTED_TO_LEDGER' : 'EXPENSE_EXEC_APPROVED',
      entityType: 'EXPENSE',
      entityId: expenseId,
      details: quorumMet
        ? `Quorum (${updatedApprovals.length}/${requiredQuorum}) reached. Posted ${exp.expense_ref} (KES ${exp.amount.toFixed(2)}) to ledger.`
        : `Executive approval (${updatedApprovals.length}/${requiredQuorum}) recorded for ${exp.expense_ref}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// LOAN APPLICATION, TOP-UP, GUARANTORS, CREDIT APPRAISAL & DISBURSEMENT
// ============================================================

export function applyForLoan(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  input: {
    member_id: string;
    product_code: LoanProductCode;
    gross_amount: number;
    term_months: number;
    purpose: string;
    is_topup: boolean;
    settled_loan_id: string | null;
    guarantor_pledges: { guarantor_member_id: string; amount: number }[];
  }
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  const tenant = db.tenants.find((t) => t.id === tenantId);
  if (!tenant) throw new Error('Tenant not found.');
  const member = db.members.find((m) => m.id === input.member_id);
  if (!member) throw new Error('Member not found.');
  assertTenantMatch(member.tenant_id, tenantId);

  const product = db.loan_products.find(
    (lp) => lp.tenant_id === tenantId && lp.code === input.product_code
  );
  if (!product) throw new Error('Loan product not configured for this SACCO.');

  const balances = computeMemberBalances(db.ledger_entries, db.guarantors, tenantId, input.member_id);
  const nowIso = new Date().toISOString();

  let insuranceFee = 0;
  let topUpFee = 0;
  let settledBalance = 0;
  let netDisbursed = 0;
  let monthlyInstallment = 0;
  let monthlyPrincipal = 0;
  let dueDate = '';
  let termMonths = input.term_months;

  if (input.product_code === 'ADVANCE') {
    termMonths = 1;
    const adv = calculateAdvanceTerms(
      input.gross_amount,
      nowIso,
      product.interest_rate_per_month,
      product.insurance_rate
    );
    insuranceFee = adv.insuranceFee;
    netDisbursed = adv.netDisbursed;
    monthlyInstallment = adv.totalRepayableAtMonthEnd;
    monthlyPrincipal = adv.grossAmount;
    dueDate = adv.dueDateIso;
  } else {
    if (termMonths < 1 || termMonths > product.max_term_months) {
      throw new Error(`Normal Loan term must be between 1 and ${product.max_term_months} months.`);
    }

    const eligibleGross = round2(balances.bosaDeposits * product.bosa_multiplier);
    if (input.gross_amount > eligibleGross + 0.01) {
      throw new Error(
        `Requested amount (KES ${input.gross_amount.toFixed(2)}) exceeds ${product.bosa_multiplier}x BOSA eligibility (KES ${eligibleGross.toFixed(2)}).`
      );
    }

    if (input.is_topup && input.settled_loan_id) {
      const oldLoan = db.loans.find((l) => l.id === input.settled_loan_id);
      if (!oldLoan || oldLoan.member_id !== input.member_id || oldLoan.status !== 'ACTIVE') {
        throw new Error('Selected loan to top up is not an active loan of this member.');
      }
      settledBalance = computeLoanRemainingBalance(db.ledger_entries, tenantId, oldLoan.id);
      const topUp = calculateNormalLoanTopUp({
        memberBosaDeposits: balances.bosaDeposits,
        normalLoanMultiplier: product.bosa_multiplier,
        newGrossLoanAmount: input.gross_amount,
        remainingLoanBalance: settledBalance,
        termMonths,
        monthlyInterestRate: product.interest_rate_per_month,
        insuranceRate: product.insurance_rate,
        topUpFeeRate: product.topup_fee_rate,
      });
      if (!topUp.isPositivePayout) {
        throw new Error(
          `Net Top-Up Payout must be positive (currently KES ${topUp.netTopUpPayout.toFixed(2)}). Increase gross loan amount.`
        );
      }
      insuranceFee = topUp.insuranceFee;
      topUpFee = topUp.topUpFee;
      netDisbursed = topUp.netTopUpPayout;
      monthlyInstallment = topUp.newMonthlyInstallment;
      monthlyPrincipal = round2(input.gross_amount / termMonths);
    } else {
      const norm = calculateNormalLoanTerms(
        input.gross_amount,
        termMonths,
        product.interest_rate_per_month,
        product.insurance_rate
      );
      insuranceFee = norm.insuranceFee;
      netDisbursed = norm.netDisbursed;
      monthlyInstallment = norm.monthlyInstallment;
      monthlyPrincipal = round2(input.gross_amount / termMonths);
    }

    const due = new Date();
    due.setMonth(due.getMonth() + termMonths);
    dueDate = due.toISOString().slice(0, 10);
  }

  // Validate against Treasurer's Max Monthly Deduction cap
  const existingInstallments = db.loans
    .filter(
      (l) =>
        l.tenant_id === tenantId &&
        l.member_id === input.member_id &&
        l.status === 'ACTIVE' &&
        l.id !== input.settled_loan_id
    )
    .reduce((sum, l) => sum + l.monthly_installment, 0);

  const capCheck = validateMaxMonthlyDeduction({
    committedMonthlySavings: member.committed_monthly_savings,
    activeMonthlyLoanInstallments: existingInstallments,
    additionalMonthlyInstallment: monthlyInstallment,
    maxMonthlyDeduction: member.max_monthly_deduction,
  });

  if (!capCheck.isWithinCap) {
    throw new Error(
      `Deduction Cap Exceeded: Savings + Installments (KES ${capCheck.projectedTotalDeduction.toFixed(
        2
      )}) exceed Treasurer Max Deduction (KES ${capCheck.maxMonthlyDeduction.toFixed(2)}).`
    );
  }

  // Check deposit shortfall & guarantors
  const shortfall = calculateDepositShortfall(input.gross_amount, balances.freeBosaDeposits);
  const pledgedTotal = round2(input.guarantor_pledges.reduce((s, g) => s + g.amount, 0));

  if (shortfall > 0 && pledgedTotal + 0.01 < shortfall) {
    throw new Error(
      `Deposit shortfall is KES ${shortfall.toFixed(2)}. Selected guarantors must cover 100% of the shortfall.`
    );
  }

  const loanId = makeId('loan');
  const loanNum = `${input.product_code === 'ADVANCE' ? 'ADV' : 'LN'}-${new Date().getFullYear()}-${String(
    db.loans.filter((l) => l.tenant_id === tenantId).length + 1
  ).padStart(3, '0')}`;

  const newLoan: Loan = {
    id: loanId,
    tenant_id: tenantId,
    loan_number: loanNum,
    member_id: input.member_id,
    product_code: input.product_code,
    product_name: product.name,
    gross_amount: round2(input.gross_amount),
    insurance_fee: insuranceFee,
    topup_fee: topUpFee,
    settled_loan_id: input.is_topup ? input.settled_loan_id : null,
    settled_loan_balance: settledBalance,
    net_disbursed_amount: netDisbursed,
    interest_rate: product.interest_rate_per_month,
    term_months: termMonths,
    monthly_installment: monthlyInstallment,
    monthly_principal_component: monthlyPrincipal,
    status: shortfall > 0 ? 'STAGE_1_GUARANTORS' : 'STAGE_2_CREDIT_APPRAISAL',
    purpose: input.purpose.trim() || `${product.name} Facility`,
    applied_at: nowIso,
    due_date: dueDate,
    disbursed_at: null,
    credit_approvals: [],
    executive_approvals: [],
    rejected_by: null,
    rejection_reason: null,
  };

  const newPledges: GuarantorPledge[] =
    shortfall > 0
      ? input.guarantor_pledges.map((gp) => ({
          id: makeId('gp'),
          tenant_id: tenantId,
          loan_id: loanId,
          borrower_member_id: input.member_id,
          guarantor_member_id: gp.guarantor_member_id,
          initial_pledge_amount: round2(gp.amount),
          share_percentage: pledgedTotal > 0 ? gp.amount / pledgedTotal : 0,
          released_from_repayments: 0,
          released_from_savings_growth: 0,
          status: 'PENDING_ACCEPTANCE',
          accepted_at: null,
        }))
      : [];

  const nextDb: SaccoDatabase = {
    ...db,
    loans: [newLoan, ...db.loans],
    guarantors: [...db.guarantors, ...newPledges],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'LOAN_APPLIED',
      entityType: 'LOAN',
      entityId: loanId,
      details: `${member.full_name} applied for ${newLoan.loan_number} (${newLoan.product_name}, Gross KES ${newLoan.gross_amount.toFixed(2)}, Net KES ${newLoan.net_disbursed_amount.toFixed(2)}).`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function acceptGuarantorPledge(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  pledgeId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  const pledge = db.guarantors.find((g) => g.id === pledgeId);
  if (!pledge) throw new Error('Guarantor pledge not found.');
  assertTenantMatch(pledge.tenant_id, tenantId);

  const now = new Date().toISOString();
  const nextGuarantors = db.guarantors.map((g) =>
    g.id === pledgeId ? { ...g, status: 'ACCEPTED' as const, accepted_at: now } : g
  );

  // Check if all pledges for this loan are now ACCEPTED
  const loanPledges = nextGuarantors.filter((g) => g.loan_id === pledge.loan_id);
  const allAccepted = loanPledges.every((g) => g.status === 'ACCEPTED');

  const nextLoans = db.loans.map((l) =>
    l.id === pledge.loan_id && l.status === 'STAGE_1_GUARANTORS' && allAccepted
      ? { ...l, status: 'STAGE_2_CREDIT_APPRAISAL' as const }
      : l
  );

  const nextDb: SaccoDatabase = {
    ...db,
    guarantors: nextGuarantors,
    loans: nextLoans,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'GUARANTOR_PLEDGE_ACCEPTED',
      entityType: 'GUARANTOR',
      entityId: pledgeId,
      details: `Guarantor pledge of KES ${pledge.initial_pledge_amount.toFixed(2)} accepted for loan ${pledge.loan_id}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function approveLoanCreditStage2(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  loanId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'CREDIT_APPRAISAL')) {
    throw new Error('Permission Denied: Missing CREDIT_APPRAISAL permission.');
  }

  const loan = db.loans.find((l) => l.id === loanId);
  if (!loan) throw new Error('Loan not found.');
  assertTenantMatch(loan.tenant_id, tenantId);

  if (actor.member_id && actor.member_id === loan.member_id) {
    throw new Error('Self-Approval Restricted: Handled by secondary quorum members.');
  }
  if (loan.status !== 'STAGE_2_CREDIT_APPRAISAL') {
    throw new Error('Loan is not in Stage 2 Credit Appraisal.');
  }
  if (loan.credit_approvals.includes(actor.id)) {
    throw new Error('You have already appraised this loan.');
  }

  const tenant = db.tenants.find((t) => t.id === tenantId)!;
  const required = tenant.credit_quorum_required || 2;
  const updated = [...loan.credit_approvals, actor.id];
  const movedToStage3 = updated.length >= required;

  const nextLoans = db.loans.map((l) =>
    l.id === loanId
      ? {
          ...l,
          credit_approvals: updated,
          status: movedToStage3 ? ('STAGE_3_EXECUTIVE_DISBURSEMENT' as const) : l.status,
        }
      : l
  );

  const nextDb: SaccoDatabase = {
    ...db,
    loans: nextLoans,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: movedToStage3 ? 'LOAN_CREDIT_APPROVED_STAGE2' : 'LOAN_CREDIT_SIGNED',
      entityType: 'LOAN',
      entityId: loanId,
      details: `${loan.loan_number} Credit Appraisal (${updated.length}/${required}).`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

export function approveLoanDisbursementStage3(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  loanId: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!isExecutiveRole(actor.role_category) || !hasPermission(db, actor, tenantId, 'DISBURSEMENT_SIGNOFF')) {
    throw new Error('Permission Denied: Only Executive Management with DISBURSEMENT_SIGNOFF can disburse loans.');
  }

  const loan = db.loans.find((l) => l.id === loanId);
  if (!loan) throw new Error('Loan not found.');
  assertTenantMatch(loan.tenant_id, tenantId);

  if (actor.member_id && actor.member_id === loan.member_id) {
    throw new Error('Self-Approval Restricted: Handled by secondary quorum members.');
  }
  if (loan.status !== 'STAGE_3_EXECUTIVE_DISBURSEMENT') {
    throw new Error('Loan is not in Stage 3 Executive Disbursement.');
  }
  if (loan.executive_approvals.includes(actor.id)) {
    throw new Error('You have already signed off on this disbursement.');
  }

  const tenant = db.tenants.find((t) => t.id === tenantId)!;
  const required = tenant.executive_quorum_required || 2;
  const updated = [...loan.executive_approvals, actor.id];
  const quorumMet = updated.length >= required;

  const now = new Date().toISOString();
  const entryDate = now.slice(0, 10);
  let nextLedger = [...db.ledger_entries];
  let nextGuarantors = [...db.guarantors];
  let nextLoans = db.loans.map((l) =>
    l.id === loanId
      ? {
          ...l,
          executive_approvals: updated,
          status: quorumMet ? ('ACTIVE' as const) : l.status,
          disbursed_at: quorumMet ? now : null,
        }
      : l
  );

  if (quorumMet) {
    const txGroup = makeId('txg-disb');

    // Debit new Loan Receivable (Gross)
    nextLedger.push({
      id: makeId('le'),
      tenant_id: tenantId,
      transaction_group_id: txGroup,
      entry_date: entryDate,
      account_type: 'MEMBER_LOAN_RECEIVABLE',
      member_id: loan.member_id,
      loan_id: loan.id,
      direction: 'DEBIT',
      amount: loan.gross_amount,
      description: `Loan Principal Disbursed (${loan.loan_number})`,
      reference: loan.loan_number,
      initiated_by_user_id: actor.id,
      verified_by_user_id: updated[0],
      is_correction: false,
      corrects_entry_id: null,
      created_at: now,
    });

    // Credit 3% Insurance Fee Income
    if (loan.insurance_fee > 0) {
      nextLedger.push({
        id: makeId('le'),
        tenant_id: tenantId,
        transaction_group_id: txGroup,
        entry_date: entryDate,
        account_type: 'SACCO_INSURANCE_FEE_INCOME',
        member_id: loan.member_id,
        loan_id: loan.id,
        direction: 'CREDIT',
        amount: loan.insurance_fee,
        description: `3% Loan Insurance Fee (${loan.loan_number})`,
        reference: `INS-${loan.loan_number}`,
        initiated_by_user_id: actor.id,
        verified_by_user_id: updated[0],
        is_correction: false,
        corrects_entry_id: null,
        created_at: now,
      });
    }

    // If Top-Up: Settle old loan receivable + credit 10% Top-Up Fee + release old guarantors
    if (loan.settled_loan_id && loan.settled_loan_balance > 0) {
      nextLedger.push({
        id: makeId('le'),
        tenant_id: tenantId,
        transaction_group_id: txGroup,
        entry_date: entryDate,
        account_type: 'MEMBER_LOAN_RECEIVABLE',
        member_id: loan.member_id,
        loan_id: loan.settled_loan_id,
        direction: 'CREDIT',
        amount: loan.settled_loan_balance,
        description: `Loan Settled via Top-Up (${loan.loan_number})`,
        reference: loan.loan_number,
        initiated_by_user_id: actor.id,
        verified_by_user_id: updated[0],
        is_correction: false,
        corrects_entry_id: null,
        created_at: now,
      });

      if (loan.topup_fee > 0) {
        nextLedger.push({
          id: makeId('le'),
          tenant_id: tenantId,
          transaction_group_id: txGroup,
          entry_date: entryDate,
          account_type: 'SACCO_TOPUP_FEE_INCOME',
          member_id: loan.member_id,
          loan_id: loan.id,
          direction: 'CREDIT',
          amount: loan.topup_fee,
          description: `10% Top-Up Fee on Settled Balance (${loan.loan_number})`,
          reference: `TOP-${loan.loan_number}`,
          initiated_by_user_id: actor.id,
          verified_by_user_id: updated[0],
          is_correction: false,
          corrects_entry_id: null,
          created_at: now,
        });
      }

      nextLoans = nextLoans.map((l) =>
        l.id === loan.settled_loan_id ? { ...l, status: 'SETTLED' } : l
      );

      nextGuarantors = applyProRataGuarantorRelease({
        pledges: nextGuarantors,
        tenantId,
        loanId: loan.settled_loan_id,
        freedAmount: loan.settled_loan_balance,
        triggerSource: 'LOAN_REPAYMENT',
      });
    }

    // Credit Bank Cash for Net Cash Disbursed
    nextLedger.push({
      id: makeId('le'),
      tenant_id: tenantId,
      transaction_group_id: txGroup,
      entry_date: entryDate,
      account_type: 'SACCO_BANK_CASH',
      member_id: null,
      loan_id: null,
      direction: 'CREDIT',
      amount: loan.net_disbursed_amount,
      description: `Net Cash Disbursed (${loan.loan_number})`,
      reference: loan.loan_number,
      initiated_by_user_id: actor.id,
      verified_by_user_id: updated[0],
      is_correction: false,
      corrects_entry_id: null,
      created_at: now,
    });
  }

  const nextDb: SaccoDatabase = {
    ...db,
    loans: nextLoans,
    ledger_entries: nextLedger,
    guarantors: nextGuarantors,
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: quorumMet ? 'LOAN_DISBURSED' : 'LOAN_EXEC_SIGNED',
      entityType: 'LOAN',
      entityId: loanId,
      details: quorumMet
        ? `Disbursed ${loan.loan_number} (Gross KES ${loan.gross_amount.toFixed(2)}, Net Payout KES ${loan.net_disbursed_amount.toFixed(2)}).`
        : `Executive disbursement sign-off (${updated.length}/${required}) for ${loan.loan_number}.`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// IMMUTABLE LEDGER CORRECTION (EXPLICIT OFFSETTING ENTRIES)
// ============================================================

export function postLedgerCorrection(
  db: SaccoDatabase,
  actor: UserAccount,
  tenantId: string,
  verifierUserId: string,
  originalEntryId: string,
  reason: string
): SaccoDatabase {
  assertNotSuperAdminOperational(actor);
  if (!hasPermission(db, actor, tenantId, 'MANAGE_CORRECTIONS')) {
    throw new Error('Permission Denied: Missing MANAGE_CORRECTIONS permission.');
  }
  const target = db.ledger_entries.find((e) => e.id === originalEntryId);
  if (!target) throw new Error('Target ledger entry not found.');
  assertTenantMatch(target.tenant_id, tenantId);
  if (verifierUserId === actor.id) {
    throw new Error('Supervisory verification requires a second officer.');
  }

  // Reverses the entire transaction group cleanly to keep Trial Balance Debits === Credits
  const groupEntries = db.ledger_entries.filter(
    (e) => e.tenant_id === tenantId && e.transaction_group_id === target.transaction_group_id
  );
  const now = new Date().toISOString();
  const correctionGroup = makeId('txg-corr');

  const offsetting: LedgerEntry[] = groupEntries.map((orig) => ({
    id: makeId('le-corr'),
    tenant_id: tenantId,
    transaction_group_id: correctionGroup,
    entry_date: now.slice(0, 10),
    account_type: orig.account_type,
    member_id: orig.member_id,
    loan_id: orig.loan_id,
    direction: orig.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
    amount: orig.amount,
    description: `CORRECTION REVERSAL (${orig.reference}): ${reason.trim()}`,
    reference: `REV-${orig.reference}`,
    initiated_by_user_id: actor.id,
    verified_by_user_id: verifierUserId,
    is_correction: true,
    corrects_entry_id: orig.id,
    created_at: now,
  }));

  const nextDb: SaccoDatabase = {
    ...db,
    ledger_entries: [...db.ledger_entries, ...offsetting],
    audit_logs: appendAudit(db, {
      tenantId,
      actor,
      action: 'LEDGER_CORRECTION_POSTED',
      entityType: 'LEDGER_ENTRY',
      entityId: originalEntryId,
      details: `Posted offsetting reversal entries for ${target.transaction_group_id}. Reason: ${reason.trim()}`,
    }),
  };
  saveDatabase(nextDb);
  return nextDb;
}

// ============================================================
// CSV DOWNLOAD HELPER
// ============================================================

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join(
    '\n'
  );
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

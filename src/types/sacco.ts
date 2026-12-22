export type RoleCategory =
  | 'SUPER_ADMIN'
  | 'CHAIRPERSON'
  | 'VICE_CHAIRPERSON'
  | 'TREASURER'
  | 'SECRETARY'
  | 'CREDIT_COMMITTEE'
  | 'SUPERVISORY_COMMITTEE'
  | 'EXTERNAL_AUDITOR'
  | 'CUSTOM_COMMITTEE'
  | 'MEMBER';

export type PermissionKey =
  | 'DOWNLOAD_ALL_REPORTS'
  | 'RECORD_EXPENSES'
  | 'VERIFY_BANK_PAYMENTS'
  | 'APPROVE_PAYMENTS_EXPENSES'
  | 'CREDIT_APPRAISAL'
  | 'DISBURSEMENT_SIGNOFF'
  | 'SET_MAX_DEDUCTIONS'
  | 'AUDIT_EXPORT'
  | 'GENERATE_CHECKOFF'
  | 'MANAGE_CORRECTIONS';

export type ThemeMode = 'light' | 'dark';

export interface Tenant {
  id: string;
  name: string;
  subdomain: string;
  registration_number: string;
  primary_color: string;
  theme_mode: ThemeMode;
  logo_initials: string;
  paybill_number: string;
  account_number: string;
  account_display_name: string;
  support_phone: string;
  support_email: string;
  status: 'ACTIVE' | 'SUSPENDED';
  // Financial parameters configurable by Super Admin
  min_monthly_savings: number;
  normal_loan_multiplier: number;
  max_loan_term_months: number;
  normal_loan_monthly_interest_rate: number; // e.g., 0.01 for 1% reducing balance
  advance_interest_rate: number; // e.g., 0.10 for 10%
  insurance_rate: number; // e.g., 0.03 for 3%
  topup_fee_rate: number; // e.g., 0.10 for 10% on remaining balance
  default_max_monthly_deduction: number;
  executive_quorum_required: number; // e.g., 2
  credit_quorum_required: number; // e.g., 2
  created_at: string;
}

export interface SaccoBilling {
  id: string;
  tenant_id: string;
  plan_name: string;
  subscription_fee_kes: number;
  billing_cycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  next_due_date: string;
  total_paid_ytd: number;
  payment_status: 'PAID' | 'PENDING' | 'OVERDUE';
  last_payment_date: string;
  invoice_ref: string;
}

export interface MemberGroup {
  id: string;
  tenant_id: string;
  name: string; // e.g., ASL, WSML, SONY LIMITED
  code: string;
  contact_person: string;
  contact_email: string;
  payroll_cutoff_day: number;
  default_max_deduction: number;
}

export interface RoleDefinition {
  id: string;
  tenant_id: string;
  category: RoleCategory;
  display_name: string;
  is_executive_management: boolean;
  is_custom: boolean;
  description: string;
}

export interface RolePermission {
  id: string;
  tenant_id: string;
  role_id: string;
  role_category: RoleCategory;
  permissions: PermissionKey[];
}

export interface UserAccount {
  id: string;
  tenant_id: string; // 'SYSTEM' for Super Admin
  full_name: string;
  email: string;
  phone: string;
  role_category: RoleCategory;
  role_id: string;
  member_id: string | null; // Links official to their personal member account if applicable
  member_group_id: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
}

export interface Member {
  id: string;
  tenant_id: string;
  member_group_id: string;
  member_number: string;
  employee_code: string;
  full_name: string;
  national_id: string;
  kra_pin: string;
  phone: string; // 2547...
  email: string;
  next_of_kin_name: string;
  next_of_kin_relation: string;
  next_of_kin_phone: string;
  committed_monthly_savings: number;
  max_monthly_deduction: number; // Set by Treasurer
  initial_bosa_baseline_for_guarantor_release: number; // Tracks BOSA level when active guarantees started or cumulatively
  joined_at: string;
  status: 'ACTIVE' | 'SUSPENDED';
}

export type LoanProductCode = 'NORMAL_LOAN' | 'ADVANCE';

export interface LoanProduct {
  id: string;
  tenant_id: string;
  code: LoanProductCode;
  name: string;
  description: string;
  bosa_multiplier: number; // 2 for Normal, 0 (salary/savings backed cap) or 0.5 for Advance
  max_term_months: number; // 24 for Normal, 1 (end of month) for Advance
  interest_rate_per_month: number; // 0.01 reducing balance or 0.10 flat for Advance
  interest_method: 'REDUCING_BALANCE' | 'FLAT_EOM';
  insurance_rate: number; // 0.03 (3%)
  topup_fee_rate: number; // 0.10 (10%) on remaining balance
  allow_topup: boolean;
}

export type LoanStatus =
  | 'STAGE_1_GUARANTORS'
  | 'STAGE_2_CREDIT_APPRAISAL'
  | 'STAGE_3_EXECUTIVE_DISBURSEMENT'
  | 'ACTIVE'
  | 'SETTLED'
  | 'REJECTED';

export interface Loan {
  id: string;
  tenant_id: string;
  loan_number: string;
  member_id: string;
  product_code: LoanProductCode;
  product_name: string;
  gross_amount: number;
  insurance_fee: number; // 3% of gross_amount
  topup_fee: number; // 10% of settled remaining balance if topup
  settled_loan_id: string | null;
  settled_loan_balance: number;
  net_disbursed_amount: number;
  interest_rate: number;
  term_months: number;
  monthly_installment: number; // Scheduled principal + estimated interest or EMI
  monthly_principal_component: number;
  status: LoanStatus;
  purpose: string;
  applied_at: string;
  due_date: string; // For Advance, auto-set to last calendar day of application month
  disbursed_at: string | null;
  credit_approvals: string[]; // User IDs from Credit Committee
  executive_approvals: string[]; // User IDs from Executive Management
  rejected_by: string | null;
  rejection_reason: string | null;
}

export interface GuarantorPledge {
  id: string;
  tenant_id: string;
  loan_id: string;
  borrower_member_id: string;
  guarantor_member_id: string;
  initial_pledge_amount: number;
  share_percentage: number; // initial_pledge_amount / total_initial_guarantees (0..1)
  released_from_repayments: number;
  released_from_savings_growth: number;
  status: 'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'RELEASED' | 'DECLINED';
  accepted_at: string | null;
}

export type AccountType =
  | 'MEMBER_SHARE_CAPITAL'
  | 'MEMBER_BOSA_DEPOSITS'
  | 'MEMBER_FOSA_SAVINGS'
  | 'MEMBER_LOAN_RECEIVABLE'
  | 'SACCO_BANK_CASH'
  | 'SACCO_INTEREST_INCOME'
  | 'SACCO_INSURANCE_FEE_INCOME'
  | 'SACCO_TOPUP_FEE_INCOME'
  | 'SACCO_OPERATING_EXPENSE';

export type LedgerDirection = 'CREDIT' | 'DEBIT';

export interface LedgerEntry {
  id: string;
  tenant_id: string;
  transaction_group_id: string;
  entry_date: string;
  account_type: AccountType;
  member_id: string | null; // Nullable for SACCO-wide GL accounts or attributed for per-member P&L
  loan_id: string | null;
  direction: LedgerDirection;
  amount: number;
  description: string;
  reference: string;
  initiated_by_user_id: string;
  verified_by_user_id: string | null;
  is_correction: boolean;
  corrects_entry_id: string | null;
  created_at: string;
}

export type PendingPaymentPurpose = 'SHARE_CAPITAL' | 'BOSA_SAVINGS' | 'LOAN_REPAYMENT';

export type PendingPaymentStatus =
  | 'PENDING_TREASURER_VERIFICATION'
  | 'TREASURER_VERIFIED_PENDING_EXEC'
  | 'POSTED_TO_LEDGER'
  | 'REJECTED';

export interface PendingPayment {
  id: string;
  tenant_id: string;
  member_id: string;
  source: 'MPESA_PAYBILL' | 'MANUAL_BANK_POST';
  purpose: PendingPaymentPurpose;
  loan_id: string | null;
  amount: number;
  mpesa_or_bank_ref: string;
  submitted_by_user_id: string;
  treasurer_verified_by: string | null;
  treasurer_verified_at: string | null;
  executive_approvals: string[]; // User IDs from Executive Management (excluding Treasurer & submitter)
  status: PendingPaymentStatus;
  notes: string;
  created_at: string;
}

export interface CheckoffLineItem {
  member_id: string;
  employee_code: string;
  member_name: string;
  committed_savings: number;
  scheduled_loan_principal: number;
  scheduled_loan_interest: number;
  loan_id: string | null;
  total_deduction: number;
}

export type CheckoffBatchStatus =
  | 'GENERATED_AWAITING_CHEQUE'
  | 'BANK_VERIFIED_BY_TREASURER'
  | 'APPROVED_AND_POSTED';

export interface CheckoffBatch {
  id: string;
  tenant_id: string;
  batch_code: string;
  member_group_id: string;
  member_group_name: string;
  period_month: string; // YYYY-MM
  line_items: CheckoffLineItem[];
  expected_total: number;
  received_amount: number | null;
  cheque_or_bank_ref: string | null;
  generated_by_user_id: string;
  treasurer_verified_by: string | null;
  treasurer_verified_at: string | null;
  executive_approvals: string[]; // 2 approvals from Chairperson, Vice Chairperson, Secretary (excluding Treasurer)
  status: CheckoffBatchStatus;
  created_at: string;
  posted_at: string | null;
}

export type ExpenseCategory =
  | 'BANK_CHARGES'
  | 'COMMITTEE_ALLOWANCES'
  | 'OPERATIONS_ADMIN'
  | 'PRINTING_STATIONERY'
  | 'MEMBER_WELFARE_SUPPORT'
  | 'AUDIT_LEGAL_FEES'
  | 'SOFTWARE_INFRASTRUCTURE';

export type ExpenseStatus = 'PENDING_EXEC_QUORUM' | 'APPROVED_AND_POSTED' | 'REJECTED';

export interface ExpenseRecord {
  id: string;
  tenant_id: string;
  expense_ref: string;
  category: ExpenseCategory;
  amount: number;
  description: string;
  attributed_member_id: string | null; // Optional direct member attribution; unattributed is allocated pro-rata
  receipt_ref: string;
  submitted_by_user_id: string;
  executive_approvals: string[]; // Strictly 2 approvals from Executive Management (excluding submitter)
  status: ExpenseStatus;
  rejected_by: string | null;
  created_at: string;
  posted_at: string | null;
}

export interface AuditLog {
  id: string;
  tenant_id: string; // 'SYSTEM' or tenant uuid
  timestamp: string;
  actor_user_id: string;
  actor_name: string;
  actor_role: RoleCategory;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  sha256_hash: string;
}

export interface SaccoDatabase {
  tenants: Tenant[];
  sacco_billing: SaccoBilling[];
  member_groups: MemberGroup[];
  roles: RoleDefinition[];
  role_permissions: RolePermission[];
  users: UserAccount[];
  members: Member[];
  loan_products: LoanProduct[];
  loans: Loan[];
  guarantors: GuarantorPledge[];
  ledger_entries: LedgerEntry[];
  pending_payments: PendingPayment[];
  checkoff_batches: CheckoffBatch[];
  expenses: ExpenseRecord[];
  audit_logs: AuditLog[];
}

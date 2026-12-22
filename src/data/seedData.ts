import {
  AuditLog,
  CheckoffBatch,
  ExpenseRecord,
  GuarantorPledge,
  LedgerEntry,
  Loan,
  LoanProduct,
  Member,
  MemberGroup,
  PendingPayment,
  RoleCategory,
  RoleDefinition,
  RolePermission,
  SaccoBilling,
  SaccoDatabase,
  Tenant,
  UserAccount,
  PermissionKey,
} from '../types/sacco';
import { round2, simulatedSha256 } from '../utils/formatters';

export const ALTHAM_TENANT_ID = '11111111-1111-4111-8111-111111111111';

export const ALL_PERMISSION_KEYS: { key: PermissionKey; label: string; description: string }[] = [
  { key: 'DOWNLOAD_ALL_REPORTS', label: 'Download All Reports', description: 'Export CSV & PDF for all financial, member, and cashflow statements' },
  { key: 'RECORD_EXPENSES', label: 'Record Expenses', description: 'Submit SACCO operating expenses for executive approval' },
  { key: 'VERIFY_BANK_PAYMENTS', label: 'Verify Bank Payments', description: 'Verify M-Pesa Paybill codes and employer check-off cheques' },
  { key: 'APPROVE_PAYMENTS_EXPENSES', label: 'Approve Payments / Expenses', description: 'Provide Executive Management quorum sign-off on payments & expenses' },
  { key: 'CREDIT_APPRAISAL', label: 'Credit Appraisal', description: 'Appraise and approve Stage 2 loan applications' },
  { key: 'DISBURSEMENT_SIGNOFF', label: 'Disbursement Sign-off', description: 'Executive Stage 3 sign-off to release approved loan funds' },
  { key: 'SET_MAX_DEDUCTIONS', label: 'Set Max Deductions', description: 'Configure Treasurer monthly deduction caps per employee' },
  { key: 'GENERATE_CHECKOFF', label: 'Generate Check-Off', description: 'Generate monthly employer payroll deduction schedules' },
  { key: 'AUDIT_EXPORT', label: 'Audit Export', description: 'Download immutable audit trails and hash proofs' },
  { key: 'MANAGE_CORRECTIONS', label: 'Ledger Corrections', description: 'Post offsetting double-entry correction entries' },
];

export function buildDefaultRolesAndPermissions(tenantId: string): {
  roles: RoleDefinition[];
  permissions: RolePermission[];
} {
  const specs: {
    category: RoleCategory;
    display_name: string;
    is_exec: boolean;
    desc: string;
    perms: PermissionKey[];
  }[] = [
    {
      category: 'CHAIRPERSON',
      display_name: 'Chairperson',
      is_exec: true,
      desc: 'Executive head of Board Management; signs off loans, check-offs, payments, and expenses.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'RECORD_EXPENSES', 'APPROVE_PAYMENTS_EXPENSES', 'DISBURSEMENT_SIGNOFF', 'GENERATE_CHECKOFF', 'AUDIT_EXPORT'],
    },
    {
      category: 'VICE_CHAIRPERSON',
      display_name: 'Vice Chairperson',
      is_exec: true,
      desc: 'Deputy executive management officer with quorum sign-off authority.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'RECORD_EXPENSES', 'APPROVE_PAYMENTS_EXPENSES', 'DISBURSEMENT_SIGNOFF', 'GENERATE_CHECKOFF'],
    },
    {
      category: 'TREASURER',
      display_name: 'Treasurer',
      is_exec: true,
      desc: 'Verifies bank & M-Pesa receipts, sets max monthly deductions, posts manual payments, and approves expenses.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'RECORD_EXPENSES', 'VERIFY_BANK_PAYMENTS', 'APPROVE_PAYMENTS_EXPENSES', 'DISBURSEMENT_SIGNOFF', 'SET_MAX_DEDUCTIONS', 'GENERATE_CHECKOFF', 'MANAGE_CORRECTIONS'],
    },
    {
      category: 'SECRETARY',
      display_name: 'Secretary',
      is_exec: true,
      desc: 'Maintains governance records and provides executive management quorum approvals.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'RECORD_EXPENSES', 'APPROVE_PAYMENTS_EXPENSES', 'DISBURSEMENT_SIGNOFF', 'GENERATE_CHECKOFF', 'AUDIT_EXPORT'],
    },
    {
      category: 'CREDIT_COMMITTEE',
      display_name: 'Credit Committee',
      is_exec: false,
      desc: 'Appraises and approves ONLY loans (Stage 2). Cannot approve expenses or manual payments.',
      perms: ['CREDIT_APPRAISAL'],
    },
    {
      category: 'SUPERVISORY_COMMITTEE',
      display_name: 'Supervisory Committee',
      is_exec: false,
      desc: 'Read-only oversight committee with full permission to download all reports and audit logs.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'AUDIT_EXPORT'],
    },
    {
      category: 'EXTERNAL_AUDITOR',
      display_name: 'External Auditor',
      is_exec: false,
      desc: 'Independent read-only audit access with full report and trial balance downloads.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'AUDIT_EXPORT'],
    },
    {
      category: 'CUSTOM_COMMITTEE',
      display_name: 'Welfare & Investment Committee',
      is_exec: false,
      desc: 'Custom tenant committee configurable by System Super-Admin.',
      perms: ['DOWNLOAD_ALL_REPORTS', 'RECORD_EXPENSES'],
    },
    {
      category: 'MEMBER',
      display_name: 'SACCO Member',
      is_exec: false,
      desc: 'Standard member access to savings, M-Pesa submissions, loans, and guarantor tracker.',
      perms: [],
    },
  ];

  const roles: RoleDefinition[] = [];
  const permissions: RolePermission[] = [];

  for (const s of specs) {
    const roleId = `role-${tenantId.slice(0, 8)}-${s.category.toLowerCase()}`;
    roles.push({
      id: roleId,
      tenant_id: tenantId,
      category: s.category,
      display_name: s.display_name,
      is_executive_management: s.is_exec,
      is_custom: s.category === 'CUSTOM_COMMITTEE',
      description: s.desc,
    });
    permissions.push({
      id: `perm-${tenantId.slice(0, 8)}-${s.category.toLowerCase()}`,
      tenant_id: tenantId,
      role_id: roleId,
      role_category: s.category,
      permissions: s.perms,
    });
  }

  return { roles, permissions };
}

function makeDoubleEntryPair(params: {
  idPrefix: string;
  tenantId: string;
  date: string;
  debitAccount: LedgerEntry['account_type'];
  creditAccount: LedgerEntry['account_type'];
  memberId: string | null;
  loanId?: string | null;
  amount: number;
  description: string;
  reference: string;
  initiatedBy: string;
  verifiedBy: string | null;
}): LedgerEntry[] {
  const {
    idPrefix,
    tenantId,
    date,
    debitAccount,
    creditAccount,
    memberId,
    loanId = null,
    amount,
    description,
    reference,
    initiatedBy,
    verifiedBy,
  } = params;
  const groupId = `txg-${idPrefix}`;
  const createdAt = `${date}T09:00:00Z`;
  const cleanAmount = round2(amount);

  return [
    {
      id: `le-${idPrefix}-d`,
      tenant_id: tenantId,
      transaction_group_id: groupId,
      entry_date: date,
      account_type: debitAccount,
      member_id: debitAccount === 'SACCO_BANK_CASH' ? null : memberId,
      loan_id: debitAccount === 'MEMBER_LOAN_RECEIVABLE' ? loanId : null,
      direction: 'DEBIT',
      amount: cleanAmount,
      description,
      reference,
      initiated_by_user_id: initiatedBy,
      verified_by_user_id: verifiedBy,
      is_correction: false,
      corrects_entry_id: null,
      created_at: createdAt,
    },
    {
      id: `le-${idPrefix}-c`,
      tenant_id: tenantId,
      transaction_group_id: groupId,
      entry_date: date,
      account_type: creditAccount,
      member_id:
        creditAccount === 'SACCO_BANK_CASH' ? null : memberId,
      loan_id: creditAccount === 'MEMBER_LOAN_RECEIVABLE' ? loanId : null,
      direction: 'CREDIT',
      amount: cleanAmount,
      description,
      reference,
      initiated_by_user_id: initiatedBy,
      verified_by_user_id: verifiedBy,
      is_correction: false,
      corrects_entry_id: null,
      created_at: createdAt,
    },
  ];
}

export function createInitialSeedData(): SaccoDatabase {
  const tId = ALTHAM_TENANT_ID;

  const althamTenant: Tenant = {
    id: tId,
    name: 'ALTHAM SACCO',
    subdomain: 'altham.jafric.com',
    registration_number: 'CS/04892/2021',
    primary_color: '#064E3B',
    theme_mode: 'light',
    logo_initials: 'AS',
    paybill_number: '516600',
    account_number: '947870',
    account_display_name: 'Altham Sacco',
    support_phone: '+254 722 814 900',
    support_email: 'desk@altham.jafric.com',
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
    created_at: '2025-01-15T08:00:00Z',
  };

  const billing: SaccoBilling[] = [
    {
      id: 'bill-altham-01',
      tenant_id: tId,
      plan_name: 'Enterprise Multi-Employer SACCO Suite',
      subscription_fee_kes: 35000,
      billing_cycle: 'MONTHLY',
      next_due_date: '2027-01-01',
      total_paid_ytd: 420000,
      payment_status: 'PAID',
      last_payment_date: '2026-12-01',
      invoice_ref: 'JAF-INV-2026-1201',
    },
  ];

  const memberGroups: MemberGroup[] = [
    {
      id: 'grp-asl',
      tenant_id: tId,
      name: 'ASL',
      code: 'ASL',
      contact_person: 'Grace Wambui (Payroll HR)',
      contact_email: 'payroll@asl.co.ke',
      payroll_cutoff_day: 22,
      default_max_deduction: 45000,
    },
    {
      id: 'grp-wsml',
      tenant_id: tId,
      name: 'WSML',
      code: 'WSML',
      contact_person: 'Peter Omondi (Finance Lead)',
      contact_email: 'hr-payroll@wsml.co.ke',
      payroll_cutoff_day: 24,
      default_max_deduction: 45000,
    },
    {
      id: 'grp-sony',
      tenant_id: tId,
      name: 'SONY LIMITED',
      code: 'SONY',
      contact_person: 'Mercy Chebet (Payroll Controller)',
      contact_email: 'payroll@sonylimited.co.ke',
      payroll_cutoff_day: 25,
      default_max_deduction: 45000,
    },
  ];

  const { roles, permissions } = buildDefaultRolesAndPermissions(tId);

  const memberSeeds: {
    id: string;
    groupId: string;
    num: string;
    empCode: string;
    name: string;
    natId: string;
    kra: string;
    phone: string;
    email: string;
    kinName: string;
    kinRel: string;
    kinPhone: string;
    savings: number;
    maxDed: number;
    shareCap: number;
    bosaHist: { date: string; amount: number }[];
  }[] = [
    // ASL (4 employees)
    {
      id: 'mem-01',
      groupId: 'grp-asl',
      num: 'ALT-001',
      empCode: 'ASL-101',
      name: 'Samuel Kiprop Ngeno',
      natId: '28451092',
      kra: 'A004918201K',
      phone: '254712340101',
      email: 'samuel.ngeno@asl.co.ke',
      kinName: 'Joyce Chepkemoi',
      kinRel: 'Spouse',
      kinPhone: '254722110101',
      savings: 6500,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 160000 },
        { date: '2026-08-25', amount: 6500 },
        { date: '2026-09-25', amount: 6500 },
        { date: '2026-10-25', amount: 6500 },
        { date: '2026-11-25', amount: 6500 },
      ],
    },
    {
      id: 'mem-02',
      groupId: 'grp-asl',
      num: 'ALT-002',
      empCode: 'ASL-104',
      name: 'Beatrice Muthoni Karanja',
      natId: '30118422',
      kra: 'A006129384M',
      phone: '254722890202',
      email: 'beatrice.karanja@asl.co.ke',
      kinName: 'David Karanja',
      kinRel: 'Brother',
      kinPhone: '254733990202',
      savings: 5000,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 140000 },
        { date: '2026-08-25', amount: 5000 },
        { date: '2026-09-25', amount: 5000 },
        { date: '2026-10-25', amount: 5000 },
        { date: '2026-11-25', amount: 5000 },
      ],
    },
    {
      id: 'mem-03',
      groupId: 'grp-asl',
      num: 'ALT-003',
      empCode: 'ASL-112',
      name: 'Josephat Mwangi Kamau',
      natId: '27904511',
      kra: 'A003881920P',
      phone: '254711445303',
      email: 'josephat.kamau@asl.co.ke',
      kinName: 'Mary Wanjiku',
      kinRel: 'Spouse',
      kinPhone: '254712445303',
      savings: 7500,
      maxDed: 50000,
      shareCap: 30000,
      bosaHist: [
        { date: '2026-07-25', amount: 210000 },
        { date: '2026-08-25', amount: 7500 },
        { date: '2026-09-25', amount: 7500 },
        { date: '2026-10-25', amount: 7500 },
        { date: '2026-11-25', amount: 7500 },
      ],
    },
    {
      id: 'mem-04',
      groupId: 'grp-asl',
      num: 'ALT-004',
      empCode: 'ASL-119',
      name: 'Faith Atieno Otieno',
      natId: '32891045',
      kra: 'A008291042N',
      phone: '254728771404',
      email: 'faith.otieno@asl.co.ke',
      kinName: 'George Otieno',
      kinRel: 'Father',
      kinPhone: '254720771404',
      savings: 4500,
      maxDed: 45000,
      shareCap: 20000,
      bosaHist: [
        { date: '2026-07-25', amount: 112000 },
        { date: '2026-08-25', amount: 4500 },
        { date: '2026-09-25', amount: 4500 },
        { date: '2026-10-25', amount: 4500 },
        { date: '2026-11-25', amount: 4500 },
      ],
    },
    // WSML (4 employees)
    {
      id: 'mem-05',
      groupId: 'grp-wsml',
      num: 'ALT-005',
      empCode: 'WSML-201',
      name: 'Kennedy Ochieng Owino',
      natId: '29540182',
      kra: 'A005201938Q',
      phone: '254724556505',
      email: 'kennedy.owino@wsml.co.ke',
      kinName: 'Eunice Achieng',
      kinRel: 'Spouse',
      kinPhone: '254725556505',
      savings: 5500,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 128000 },
        { date: '2026-08-25', amount: 5500 },
        { date: '2026-09-25', amount: 5500 },
        { date: '2026-10-25', amount: 5500 },
        { date: '2026-11-25', amount: 5500 },
      ],
    },
    {
      id: 'mem-06',
      groupId: 'grp-wsml',
      num: 'ALT-006',
      empCode: 'WSML-208',
      name: 'Miriam Wanjiru Ndungu',
      natId: '31094827',
      kra: 'A007401928L',
      phone: '254719883606',
      email: 'miriam.ndungu@wsml.co.ke',
      kinName: 'Patrick Ndungu',
      kinRel: 'Spouse',
      kinPhone: '254721883606',
      savings: 6000,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 156000 },
        { date: '2026-08-25', amount: 6000 },
        { date: '2026-09-25', amount: 6000 },
        { date: '2026-10-25', amount: 6000 },
        { date: '2026-11-25', amount: 6000 },
      ],
    },
    {
      id: 'mem-07',
      groupId: 'grp-wsml',
      num: 'ALT-007',
      empCode: 'WSML-215',
      name: 'Brian Kipchumba Cheruiyot',
      natId: '33710294',
      kra: 'A009128374R',
      phone: '254701223707',
      email: 'brian.cheruiyot@wsml.co.ke',
      kinName: 'Ruth Jepkosgei',
      kinRel: 'Mother',
      kinPhone: '254723223707',
      savings: 4000,
      maxDed: 45000,
      shareCap: 20000,
      bosaHist: [
        { date: '2026-07-25', amount: 84000 },
        { date: '2026-08-25', amount: 4000 },
        { date: '2026-09-25', amount: 4000 },
        { date: '2026-10-25', amount: 4000 },
        { date: '2026-11-25', amount: 4000 },
      ],
    },
    {
      id: 'mem-08',
      groupId: 'grp-wsml',
      num: 'ALT-008',
      empCode: 'WSML-224',
      name: 'Daniel Mutua Musyoka',
      natId: '28901234',
      kra: 'A004567891T',
      phone: '254714998808',
      email: 'daniel.musyoka@wsml.co.ke',
      kinName: 'Agnes Kavinya',
      kinRel: 'Spouse',
      kinPhone: '254715998808',
      savings: 5000,
      maxDed: 45000,
      shareCap: 20000,
      bosaHist: [
        { date: '2026-07-25', amount: 100000 },
        { date: '2026-08-25', amount: 5000 },
        { date: '2026-09-25', amount: 5000 },
        { date: '2026-10-25', amount: 5000 },
        { date: '2026-11-25', amount: 5000 },
      ],
    },
    // SONY LIMITED (4 employees)
    {
      id: 'mem-09',
      groupId: 'grp-sony',
      num: 'ALT-009',
      empCode: 'SONY-302',
      name: 'Esther Nyambura Maina',
      natId: '30567891',
      kra: 'A006789123B',
      phone: '254726334909',
      email: 'esther.maina@sonylimited.co.ke',
      kinName: 'John Maina',
      kinRel: 'Spouse',
      kinPhone: '254727334909',
      savings: 5500,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 138000 },
        { date: '2026-08-25', amount: 5500 },
        { date: '2026-09-25', amount: 5500 },
        { date: '2026-10-25', amount: 5500 },
        { date: '2026-11-25', amount: 5500 },
      ],
    },
    {
      id: 'mem-10',
      groupId: 'grp-sony',
      num: 'ALT-010',
      empCode: 'SONY-310',
      name: 'Victor Wafula Wekesa',
      natId: '31892345',
      kra: 'A007891234C',
      phone: '254710667010',
      email: 'victor.wekesa@sonylimited.co.ke',
      kinName: 'Sarah Naliaka',
      kinRel: 'Sister',
      kinPhone: '254711667010',
      savings: 3500,
      maxDed: 45000,
      shareCap: 20000,
      bosaHist: [
        { date: '2026-07-25', amount: 66000 },
        { date: '2026-08-25', amount: 3500 },
        { date: '2026-09-25', amount: 3500 },
        { date: '2026-10-25', amount: 3500 },
        { date: '2026-11-25', amount: 3500 },
      ],
    },
    {
      id: 'mem-11',
      groupId: 'grp-sony',
      num: 'ALT-011',
      empCode: 'SONY-318',
      name: 'Lydia Moraa Nyangau',
      natId: '34219087',
      kra: 'A009876543D',
      phone: '254729441111',
      email: 'lydia.nyangau@sonylimited.co.ke',
      kinName: 'Peter Nyangau',
      kinRel: 'Father',
      kinPhone: '254720441111',
      savings: 3000,
      maxDed: 45000,
      shareCap: 20000,
      bosaHist: [
        { date: '2026-07-25', amount: 58000 },
        { date: '2026-08-25', amount: 3000 },
        { date: '2026-09-25', amount: 3000 },
        { date: '2026-10-25', amount: 3000 },
        { date: '2026-11-25', amount: 3000 },
      ],
    },
    {
      id: 'mem-12',
      groupId: 'grp-sony',
      num: 'ALT-012',
      empCode: 'SONY-325',
      name: 'Hassan Abdullahi Mohamed',
      natId: '29987123',
      kra: 'A005998877F',
      phone: '254721552212',
      email: 'hassan.mohamed@sonylimited.co.ke',
      kinName: 'Amina Hassan',
      kinRel: 'Spouse',
      kinPhone: '254722552212',
      savings: 4500,
      maxDed: 45000,
      shareCap: 25000,
      bosaHist: [
        { date: '2026-07-25', amount: 102000 },
        { date: '2026-08-25', amount: 4500 },
        { date: '2026-09-25', amount: 4500 },
        { date: '2026-10-25', amount: 4500 },
        { date: '2026-11-25', amount: 4500 },
      ],
    },
  ];

  const members: Member[] = memberSeeds.map((m) => ({
    id: m.id,
    tenant_id: tId,
    member_group_id: m.groupId,
    member_number: m.num,
    employee_code: m.empCode,
    full_name: m.name,
    national_id: m.natId,
    kra_pin: m.kra,
    phone: m.phone,
    email: m.email,
    next_of_kin_name: m.kinName,
    next_of_kin_relation: m.kinRel,
    next_of_kin_phone: m.kinPhone,
    committed_monthly_savings: m.savings,
    max_monthly_deduction: m.maxDed,
    initial_bosa_baseline_for_guarantor_release: m.bosaHist[0].amount,
    joined_at: '2025-02-01T08:00:00Z',
    status: 'ACTIVE',
  }));

  const roleMap = new Map(roles.map((r) => [r.category, r.id]));

  const users: UserAccount[] = [
    {
      id: 'usr-super-admin',
      tenant_id: 'SYSTEM',
      full_name: 'Platform Super-Admin',
      email: 'superadmin@jafric.com',
      phone: '254700000001',
      role_category: 'SUPER_ADMIN',
      role_id: 'role-system-super-admin',
      member_id: null,
      member_group_id: null,
      status: 'ACTIVE',
      created_at: '2025-01-01T08:00:00Z',
    },
    {
      id: 'usr-chair',
      tenant_id: tId,
      full_name: 'Samuel Kiprop Ngeno',
      email: 'samuel.ngeno@asl.co.ke',
      phone: '254712340101',
      role_category: 'CHAIRPERSON',
      role_id: roleMap.get('CHAIRPERSON')!,
      member_id: 'mem-01',
      member_group_id: 'grp-asl',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-vchair',
      tenant_id: tId,
      full_name: 'Beatrice Muthoni Karanja',
      email: 'beatrice.karanja@asl.co.ke',
      phone: '254722890202',
      role_category: 'VICE_CHAIRPERSON',
      role_id: roleMap.get('VICE_CHAIRPERSON')!,
      member_id: 'mem-02',
      member_group_id: 'grp-asl',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-treasurer',
      tenant_id: tId,
      full_name: 'Josephat Mwangi Kamau',
      email: 'josephat.kamau@asl.co.ke',
      phone: '254711445303',
      role_category: 'TREASURER',
      role_id: roleMap.get('TREASURER')!,
      member_id: 'mem-03',
      member_group_id: 'grp-asl',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-secretary',
      tenant_id: tId,
      full_name: 'Faith Atieno Otieno',
      email: 'faith.otieno@asl.co.ke',
      phone: '254728771404',
      role_category: 'SECRETARY',
      role_id: roleMap.get('SECRETARY')!,
      member_id: 'mem-04',
      member_group_id: 'grp-asl',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-credit-1',
      tenant_id: tId,
      full_name: 'Kennedy Ochieng Owino',
      email: 'kennedy.owino@wsml.co.ke',
      phone: '254724556505',
      role_category: 'CREDIT_COMMITTEE',
      role_id: roleMap.get('CREDIT_COMMITTEE')!,
      member_id: 'mem-05',
      member_group_id: 'grp-wsml',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-credit-2',
      tenant_id: tId,
      full_name: 'Miriam Wanjiru Ndungu',
      email: 'miriam.ndungu@wsml.co.ke',
      phone: '254719883606',
      role_category: 'CREDIT_COMMITTEE',
      role_id: roleMap.get('CREDIT_COMMITTEE')!,
      member_id: 'mem-06',
      member_group_id: 'grp-wsml',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-supervisory',
      tenant_id: tId,
      full_name: 'Brian Kipchumba Cheruiyot',
      email: 'brian.cheruiyot@wsml.co.ke',
      phone: '254701223707',
      role_category: 'SUPERVISORY_COMMITTEE',
      role_id: roleMap.get('SUPERVISORY_COMMITTEE')!,
      member_id: 'mem-07',
      member_group_id: 'grp-wsml',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-auditor',
      tenant_id: tId,
      full_name: 'CPA Pauline Akinyi (RSM Audit)',
      email: 'audit@altham.jafric.com',
      phone: '254733110099',
      role_category: 'EXTERNAL_AUDITOR',
      role_id: roleMap.get('EXTERNAL_AUDITOR')!,
      member_id: null,
      member_group_id: null,
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: 'usr-member-daniel',
      tenant_id: tId,
      full_name: 'Daniel Mutua Musyoka',
      email: 'daniel.musyoka@wsml.co.ke',
      phone: '254714998808',
      role_category: 'MEMBER',
      role_id: roleMap.get('MEMBER')!,
      member_id: 'mem-08',
      member_group_id: 'grp-wsml',
      status: 'ACTIVE',
      created_at: '2025-02-01T08:00:00Z',
    },
  ];

  // Strictly ONLY 2 Loan Products for ALTHAM SACCO
  const loanProducts: LoanProduct[] = [
    {
      id: 'lp-altham-normal',
      tenant_id: tId,
      code: 'NORMAL_LOAN',
      name: 'Normal Loan',
      description: '2x BOSA deposit multiplier, up to 24 months at 1% per month reducing balance, 3% insurance.',
      bosa_multiplier: 2,
      max_term_months: 24,
      interest_rate_per_month: 0.01,
      interest_method: 'REDUCING_BALANCE',
      insurance_rate: 0.03,
      topup_fee_rate: 0.1,
      allow_topup: true,
    },
    {
      id: 'lp-altham-advance',
      tenant_id: tId,
      code: 'ADVANCE',
      name: 'Advance',
      description: 'Short-term salary advance at 10% interest & 3% insurance. Must be repaid in full by month-end.',
      bosa_multiplier: 1,
      max_term_months: 1,
      interest_rate_per_month: 0.1,
      interest_method: 'FLAT_EOM',
      insurance_rate: 0.03,
      topup_fee_rate: 0.1,
      allow_topup: false,
    },
  ];

  const ledgerEntries: LedgerEntry[] = [];

  // 1. Seed Share Capital & BOSA Savings history for all 12 members
  memberSeeds.forEach((ms) => {
    ledgerEntries.push(
      ...makeDoubleEntryPair({
        idPrefix: `sc-${ms.id}`,
        tenantId: tId,
        date: '2026-07-01',
        debitAccount: 'SACCO_BANK_CASH',
        creditAccount: 'MEMBER_SHARE_CAPITAL',
        memberId: ms.id,
        amount: ms.shareCap,
        description: `Share Capital subscription — ${ms.name}`,
        reference: `SC-${ms.empCode}`,
        initiatedBy: 'usr-treasurer',
        verifiedBy: 'usr-chair',
      })
    );

    ms.bosaHist.forEach((bh, idx) => {
      ledgerEntries.push(
        ...makeDoubleEntryPair({
          idPrefix: `bosa-${ms.id}-${idx}`,
          tenantId: tId,
          date: bh.date,
          debitAccount: 'SACCO_BANK_CASH',
          creditAccount: 'MEMBER_BOSA_DEPOSITS',
          memberId: ms.id,
          amount: bh.amount,
          description:
            idx === 0
              ? `Opening BOSA deposits brought forward — ${ms.name}`
              : `Monthly Check-Off BOSA Savings — ${ms.name}`,
          reference: `CHK-${bh.date.slice(0, 7)}-${ms.empCode}`,
          initiatedBy: 'usr-treasurer',
          verifiedBy: 'usr-chair',
        })
      );
    });
  });

  // 2. Seed Active Loans (Normal Loans + Advances) + Pending Loan Applications
  const loans: Loan[] = [
    {
      id: 'loan-001',
      tenant_id: tId,
      loan_number: 'LN-2026-001',
      member_id: 'mem-08', // Daniel Mutua Musyoka (BOSA 120,000 -> Eligible 240,000; Active Normal Loan 210,000 -> shortfall 90,000)
      product_code: 'NORMAL_LOAN',
      product_name: 'Normal Loan',
      gross_amount: 210000,
      insurance_fee: 6300,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 203700,
      interest_rate: 0.01,
      term_months: 18,
      monthly_installment: 12806.26,
      monthly_principal_component: 11666.67,
      status: 'ACTIVE',
      purpose: 'Home construction & plot development in Machakos',
      applied_at: '2026-08-10T09:00:00Z',
      due_date: '2028-02-28',
      disbursed_at: '2026-08-14T14:00:00Z',
      credit_approvals: ['usr-credit-1', 'usr-credit-2'],
      executive_approvals: ['usr-chair', 'usr-treasurer'],
      rejected_by: null,
      rejection_reason: null,
    },
    {
      id: 'loan-002',
      tenant_id: tId,
      loan_number: 'LN-2026-002',
      member_id: 'mem-04', // Faith Atieno Otieno (BOSA 130,000)
      product_code: 'NORMAL_LOAN',
      product_name: 'Normal Loan',
      gross_amount: 180000,
      insurance_fee: 5400,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 174600,
      interest_rate: 0.01,
      term_months: 15,
      monthly_installment: 12982.29,
      monthly_principal_component: 12000,
      status: 'ACTIVE',
      purpose: 'University tuition & family agribusiness expansion',
      applied_at: '2026-09-05T10:00:00Z',
      due_date: '2027-12-31',
      disbursed_at: '2026-09-08T15:00:00Z',
      credit_approvals: ['usr-credit-1', 'usr-credit-2'],
      executive_approvals: ['usr-chair', 'usr-vchair'],
      rejected_by: null,
      rejection_reason: null,
    },
    {
      id: 'loan-003',
      tenant_id: tId,
      loan_number: 'LN-2026-003',
      member_id: 'mem-10', // Victor Wafula Wekesa (SONY LIMITED)
      product_code: 'NORMAL_LOAN',
      product_name: 'Normal Loan',
      gross_amount: 120000,
      insurance_fee: 3600,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 116400,
      interest_rate: 0.01,
      term_months: 12,
      monthly_installment: 10661.85,
      monthly_principal_component: 10000,
      status: 'ACTIVE',
      purpose: 'Agri-processing machinery purchase',
      applied_at: '2026-10-03T11:00:00Z',
      due_date: '2027-10-31',
      disbursed_at: '2026-10-07T16:00:00Z',
      credit_approvals: ['usr-credit-1', 'usr-credit-2'],
      executive_approvals: ['usr-treasurer', 'usr-secretary'],
      rejected_by: null,
      rejection_reason: null,
    },
    {
      id: 'loan-004',
      tenant_id: tId,
      loan_number: 'ADV-2026-004',
      member_id: 'mem-11', // Lydia Moraa Nyangau (SONY LIMITED) - December Advance
      product_code: 'ADVANCE',
      product_name: 'Advance',
      gross_amount: 20000,
      insurance_fee: 600,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 19400,
      interest_rate: 0.1,
      term_months: 1,
      monthly_installment: 22000,
      monthly_principal_component: 20000,
      status: 'ACTIVE',
      purpose: 'December emergency medical & travel advance',
      applied_at: '2026-12-03T09:30:00Z',
      due_date: '2026-12-31',
      disbursed_at: '2026-12-03T16:00:00Z',
      credit_approvals: ['usr-credit-1', 'usr-credit-2'],
      executive_approvals: ['usr-chair', 'usr-treasurer'],
      rejected_by: null,
      rejection_reason: null,
    },
    {
      id: 'loan-005',
      tenant_id: tId,
      loan_number: 'LN-2026-005',
      member_id: 'mem-01', // Samuel Kiprop Ngeno (Chairman!) - Pending Stage 2 to showcase self-approval guard!
      product_code: 'NORMAL_LOAN',
      product_name: 'Normal Loan',
      gross_amount: 150000,
      insurance_fee: 4500,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 145500,
      interest_rate: 0.01,
      term_months: 12,
      monthly_installment: 13327.32,
      monthly_principal_component: 12500,
      status: 'STAGE_3_EXECUTIVE_DISBURSEMENT',
      purpose: 'Solar borehole pump installation',
      applied_at: '2026-12-10T11:00:00Z',
      due_date: '2027-12-31',
      disbursed_at: null,
      credit_approvals: ['usr-credit-1', 'usr-credit-2'],
      executive_approvals: ['usr-vchair'], // Needs 1 more executive approval (Chair cannot approve his own!)
      rejected_by: null,
      rejection_reason: null,
    },
    {
      id: 'loan-006',
      tenant_id: tId,
      loan_number: 'LN-2026-006',
      member_id: 'mem-09', // Esther Nyambura Maina - Pending Stage 2 Credit Appraisal
      product_code: 'NORMAL_LOAN',
      product_name: 'Normal Loan',
      gross_amount: 140000,
      insurance_fee: 4200,
      topup_fee: 0,
      settled_loan_id: null,
      settled_loan_balance: 0,
      net_disbursed_amount: 135800,
      interest_rate: 0.01,
      term_months: 12,
      monthly_installment: 12438.83,
      monthly_principal_component: 11666.67,
      status: 'STAGE_2_CREDIT_APPRAISAL',
      purpose: 'Retail shop inventory restocking',
      applied_at: '2026-12-12T10:00:00Z',
      due_date: '2027-12-31',
      disbursed_at: null,
      credit_approvals: ['usr-credit-1'],
      executive_approvals: [],
      rejected_by: null,
      rejection_reason: null,
    },
  ];

  // Disbursement & Insurance Ledger Entries for active loans (loan-001 .. loan-004)
  // Plus historical repayments & interest revenue across Aug - Nov 2026
  const loanLedgerSeeds = [
    // LOAN-001 (mem-08 Daniel): Disbursed 210,000 on 2026-08-14, 3% insurance = 6,300
    {
      id: 'l1-disb',
      date: '2026-08-14',
      memberId: 'mem-08',
      loanId: 'loan-001',
      gross: 210000,
      ins: 6300,
      repayments: [
        { date: '2026-09-25', principal: 10706, interest: 2100 },
        { date: '2026-10-25', principal: 10813, interest: 1993 },
        { date: '2026-11-25', principal: 10921, interest: 1885 },
      ],
    },
    // LOAN-002 (mem-04 Faith): Disbursed 180,000 on 2026-09-08, 3% insurance = 5,400
    {
      id: 'l2-disb',
      date: '2026-09-08',
      memberId: 'mem-04',
      loanId: 'loan-002',
      gross: 180000,
      ins: 5400,
      repayments: [
        { date: '2026-10-25', principal: 11182, interest: 1800 },
        { date: '2026-11-25', principal: 11294, interest: 1688 },
      ],
    },
    // LOAN-003 (mem-10 Victor): Disbursed 120,000 on 2026-10-07, 3% insurance = 3,600
    {
      id: 'l3-disb',
      date: '2026-10-07',
      memberId: 'mem-10',
      loanId: 'loan-003',
      gross: 120000,
      ins: 3600,
      repayments: [{ date: '2026-11-25', principal: 9462, interest: 1200 }],
    },
    // LOAN-004 (mem-11 Lydia): Advance 20,000 on 2026-12-03, 3% insurance = 600
    {
      id: 'l4-disb',
      date: '2026-12-03',
      memberId: 'mem-11',
      loanId: 'loan-004',
      gross: 20000,
      ins: 600,
      repayments: [],
    },
  ];

  loanLedgerSeeds.forEach((ls) => {
    // Loan Receivable Debit = Gross, Bank Credit = Net Disbursed, Insurance Income Credit = 3%
    const netDisb = round2(ls.gross - ls.ins);
    const groupId = `txg-${ls.id}`;
    ledgerEntries.push(
      {
        id: `le-${ls.id}-rec`,
        tenant_id: tId,
        transaction_group_id: groupId,
        entry_date: ls.date,
        account_type: 'MEMBER_LOAN_RECEIVABLE',
        member_id: ls.memberId,
        loan_id: ls.loanId,
        direction: 'DEBIT',
        amount: ls.gross,
        description: `Loan Principal Disbursed (${ls.loanId.toUpperCase()})`,
        reference: ls.loanId.toUpperCase(),
        initiated_by_user_id: 'usr-treasurer',
        verified_by_user_id: 'usr-chair',
        is_correction: false,
        corrects_entry_id: null,
        created_at: `${ls.date}T14:00:00Z`,
      },
      {
        id: `le-${ls.id}-cash`,
        tenant_id: tId,
        transaction_group_id: groupId,
        entry_date: ls.date,
        account_type: 'SACCO_BANK_CASH',
        member_id: null,
        loan_id: null,
        direction: 'CREDIT',
        amount: netDisb,
        description: `Net Loan Cash Payout (${ls.loanId.toUpperCase()})`,
        reference: ls.loanId.toUpperCase(),
        initiated_by_user_id: 'usr-treasurer',
        verified_by_user_id: 'usr-chair',
        is_correction: false,
        corrects_entry_id: null,
        created_at: `${ls.date}T14:00:00Z`,
      },
      {
        id: `le-${ls.id}-ins`,
        tenant_id: tId,
        transaction_group_id: groupId,
        entry_date: ls.date,
        account_type: 'SACCO_INSURANCE_FEE_INCOME',
        member_id: ls.memberId,
        loan_id: ls.loanId,
        direction: 'CREDIT',
        amount: ls.ins,
        description: `3% Loan Insurance Fee (${ls.loanId.toUpperCase()})`,
        reference: `INS-${ls.loanId.toUpperCase()}`,
        initiated_by_user_id: 'usr-treasurer',
        verified_by_user_id: 'usr-chair',
        is_correction: false,
        corrects_entry_id: null,
        created_at: `${ls.date}T14:00:00Z`,
      }
    );

    ls.repayments.forEach((rep, rIdx) => {
      ledgerEntries.push(
        ...makeDoubleEntryPair({
          idPrefix: `${ls.id}-rp-${rIdx}`,
          tenantId: tId,
          date: rep.date,
          debitAccount: 'SACCO_BANK_CASH',
          creditAccount: 'MEMBER_LOAN_RECEIVABLE',
          memberId: ls.memberId,
          loanId: ls.loanId,
          amount: rep.principal,
          description: `Loan Principal Repayment (${ls.loanId.toUpperCase()})`,
          reference: `REP-${rep.date.slice(0, 7)}-${ls.loanId}`,
          initiatedBy: 'usr-treasurer',
          verifiedBy: 'usr-chair',
        }),
        ...makeDoubleEntryPair({
          idPrefix: `${ls.id}-ri-${rIdx}`,
          tenantId: tId,
          date: rep.date,
          debitAccount: 'SACCO_BANK_CASH',
          creditAccount: 'SACCO_INTEREST_INCOME',
          memberId: ls.memberId,
          loanId: ls.loanId,
          amount: rep.interest,
          description: `Loan Interest Collected (${ls.loanId.toUpperCase()})`,
          reference: `INT-${rep.date.slice(0, 7)}-${ls.loanId}`,
          initiatedBy: 'usr-treasurer',
          verifiedBy: 'usr-chair',
        })
      );
    });
  });

  // 3. Seed historical approved Expenses + 1 pending Expense
  const seededApprovedExpenses: {
    id: string;
    ref: string;
    date: string;
    cat: ExpenseRecord['category'];
    amount: number;
    desc: string;
    memberId: string | null;
    receipt: string;
  }[] = [
    {
      id: 'exp-001',
      ref: 'EXP-2026-081',
      date: '2026-08-28',
      cat: 'BANK_CHARGES',
      amount: 1850,
      desc: 'KCB Corporate Paybill & RTGS settlement fees — Aug 2026',
      memberId: null,
      receipt: 'KCB-FEE-0826',
    },
    {
      id: 'exp-002',
      ref: 'EXP-2026-091',
      date: '2026-09-27',
      cat: 'COMMITTEE_ALLOWANCES',
      amount: 4200,
      desc: 'Q3 Credit Committee Loan Appraisal Sitting Allowance',
      memberId: null,
      receipt: 'VCH-2026-094',
    },
    {
      id: 'exp-003',
      ref: 'EXP-2026-102',
      date: '2026-10-29',
      cat: 'MEMBER_WELFARE_SUPPORT',
      amount: 2500,
      desc: 'Direct cheque dispatch & documentation charge — LN-2026-003',
      memberId: 'mem-10',
      receipt: 'DSP-1029',
    },
    {
      id: 'exp-004',
      ref: 'EXP-2026-114',
      date: '2026-11-26',
      cat: 'OPERATIONS_ADMIN',
      amount: 3400,
      desc: 'AGM member circulars & stationery printing — Nov 2026',
      memberId: null,
      receipt: 'INV-PRN-882',
    },
  ];

  const expenses: ExpenseRecord[] = seededApprovedExpenses.map((e) => {
    ledgerEntries.push(
      ...makeDoubleEntryPair({
        idPrefix: e.id,
        tenantId: tId,
        date: e.date,
        debitAccount: 'SACCO_OPERATING_EXPENSE',
        creditAccount: 'SACCO_BANK_CASH',
        memberId: e.memberId,
        amount: e.amount,
        description: e.desc,
        reference: e.ref,
        initiatedBy: 'usr-treasurer',
        verifiedBy: 'usr-chair',
      })
    );
    return {
      id: e.id,
      tenant_id: tId,
      expense_ref: e.ref,
      category: e.cat,
      amount: e.amount,
      description: e.desc,
      attributed_member_id: e.memberId,
      receipt_ref: e.receipt,
      submitted_by_user_id: 'usr-treasurer',
      executive_approvals: ['usr-chair', 'usr-secretary'],
      status: 'APPROVED_AND_POSTED',
      rejected_by: null,
      created_at: `${e.date}T10:00:00Z`,
      posted_at: `${e.date}T15:00:00Z`,
    };
  });

  // Add 1 Pending Expense awaiting 2nd Executive Approval
  expenses.push({
    id: 'exp-005',
    tenant_id: tId,
    expense_ref: 'EXP-2026-125',
    category: 'AUDIT_LEGAL_FEES',
    amount: 4500,
    description: 'Annual External Audit Interim Review Fee — Dec 2026',
    attributed_member_id: null,
    receipt_ref: 'RSM-INT-1226',
    submitted_by_user_id: 'usr-treasurer',
    executive_approvals: ['usr-chair'], // Needs 1 more exec approval (Vice Chair or Secretary)
    status: 'PENDING_EXEC_QUORUM',
    rejected_by: null,
    created_at: '2026-12-11T10:30:00Z',
    posted_at: null,
  });

  // 4. Seed Guarantors with pre-calculated Pro-Rata Releases from historical repayments & savings growth
  // Loan-001 (mem-08 Daniel): Gross 210,000; BOSA at loan time = 105,000 -> Shortfall = 105,000
  // Guarantors: mem-03 Josephat (63,000 -> 60%) & mem-06 Miriam (42,000 -> 40%)
  // Repayments so far on loan-001 = 10706 + 10813 + 10921 = 32,440; Savings growth = 15,000
  const guarantors: GuarantorPledge[] = [
    {
      id: 'gp-001',
      tenant_id: tId,
      loan_id: 'loan-001',
      borrower_member_id: 'mem-08',
      guarantor_member_id: 'mem-03',
      initial_pledge_amount: 63000,
      share_percentage: 0.6,
      released_from_repayments: 19464, // 60% of 32,440
      released_from_savings_growth: 9000, // 60% of 15,000
      status: 'ACCEPTED',
      accepted_at: '2026-08-12T10:00:00Z',
    },
    {
      id: 'gp-002',
      tenant_id: tId,
      loan_id: 'loan-001',
      borrower_member_id: 'mem-08',
      guarantor_member_id: 'mem-06',
      initial_pledge_amount: 42000,
      share_percentage: 0.4,
      released_from_repayments: 12976, // 40% of 32,440
      released_from_savings_growth: 6000, // 40% of 15,000
      status: 'ACCEPTED',
      accepted_at: '2026-08-12T11:30:00Z',
    },
    // Loan-002 (mem-04 Faith): Shortfall 59,000 -> mem-01 (35,400 -> 60%) & mem-02 (23,600 -> 40%)
    {
      id: 'gp-003',
      tenant_id: tId,
      loan_id: 'loan-002',
      borrower_member_id: 'mem-04',
      guarantor_member_id: 'mem-01',
      initial_pledge_amount: 35400,
      share_percentage: 0.6,
      released_from_repayments: 13485.6,
      released_from_savings_growth: 5400,
      status: 'ACCEPTED',
      accepted_at: '2026-09-06T09:00:00Z',
    },
    {
      id: 'gp-004',
      tenant_id: tId,
      loan_id: 'loan-002',
      borrower_member_id: 'mem-04',
      guarantor_member_id: 'mem-02',
      initial_pledge_amount: 23600,
      share_percentage: 0.4,
      released_from_repayments: 8990.4,
      released_from_savings_growth: 3600,
      status: 'ACCEPTED',
      accepted_at: '2026-09-06T09:15:00Z',
    },
    // Loan-003 (mem-10 Victor): Shortfall 47,000 -> mem-09 (28,200 -> 60%) & mem-12 (18,800 -> 40%)
    {
      id: 'gp-005',
      tenant_id: tId,
      loan_id: 'loan-003',
      borrower_member_id: 'mem-10',
      guarantor_member_id: 'mem-09',
      initial_pledge_amount: 28200,
      share_percentage: 0.6,
      released_from_repayments: 5677.2,
      released_from_savings_growth: 2100,
      status: 'ACCEPTED',
      accepted_at: '2026-10-05T10:00:00Z',
    },
    {
      id: 'gp-006',
      tenant_id: tId,
      loan_id: 'loan-003',
      borrower_member_id: 'mem-10',
      guarantor_member_id: 'mem-12',
      initial_pledge_amount: 18800,
      share_percentage: 0.4,
      released_from_repayments: 3784.8,
      released_from_savings_growth: 1400,
      status: 'ACCEPTED',
      accepted_at: '2026-10-05T10:20:00Z',
    },
  ];

  // 5. Seed Pending Payments (1 M-Pesa Paybill code submission awaiting Treasurer verification)
  const pendingPayments: PendingPayment[] = [
    {
      id: 'pp-001',
      tenant_id: tId,
      member_id: 'mem-08', // Daniel Mutua Musyoka
      source: 'MPESA_PAYBILL',
      purpose: 'LOAN_REPAYMENT',
      loan_id: 'loan-001',
      amount: 15000,
      mpesa_or_bank_ref: 'UBK9X4M2P1',
      submitted_by_user_id: 'usr-member-daniel',
      treasurer_verified_by: null,
      treasurer_verified_at: null,
      executive_approvals: [],
      status: 'PENDING_TREASURER_VERIFICATION',
      notes: 'Extra M-Pesa repayment towards Normal Loan LN-2026-001',
      created_at: '2026-12-13T14:20:00Z',
    },
  ];

  // 6. Seed 1 Check-Off Batch for December 2026 (ASL) awaiting cheque verification by Treasurer
  const checkoffBatches: CheckoffBatch[] = [
    {
      id: 'chk-2026-12-asl',
      tenant_id: tId,
      batch_code: 'CHK-2026-12-ASL',
      member_group_id: 'grp-asl',
      member_group_name: 'ASL',
      period_month: '2026-12',
      line_items: [
        {
          member_id: 'mem-01',
          employee_code: 'ASL-101',
          member_name: 'Samuel Kiprop Ngeno',
          committed_savings: 6500,
          scheduled_loan_principal: 0,
          scheduled_loan_interest: 0,
          loan_id: null,
          total_deduction: 6500,
        },
        {
          member_id: 'mem-02',
          employee_code: 'ASL-104',
          member_name: 'Beatrice Muthoni Karanja',
          committed_savings: 5000,
          scheduled_loan_principal: 0,
          scheduled_loan_interest: 0,
          loan_id: null,
          total_deduction: 5000,
        },
        {
          member_id: 'mem-03',
          employee_code: 'ASL-112',
          member_name: 'Josephat Mwangi Kamau',
          committed_savings: 7500,
          scheduled_loan_principal: 0,
          scheduled_loan_interest: 0,
          loan_id: null,
          total_deduction: 7500,
        },
        {
          member_id: 'mem-04',
          employee_code: 'ASL-119',
          member_name: 'Faith Atieno Otieno',
          committed_savings: 4500,
          scheduled_loan_principal: 11407.05,
          scheduled_loan_interest: 1575.24,
          loan_id: 'loan-002',
          total_deduction: 17482.29,
        },
      ],
      expected_total: 36482.29,
      received_amount: null,
      cheque_or_bank_ref: null,
      generated_by_user_id: 'usr-treasurer',
      treasurer_verified_by: null,
      treasurer_verified_at: null,
      executive_approvals: [],
      status: 'GENERATED_AWAITING_CHEQUE',
      created_at: '2026-12-01T08:00:00Z',
      posted_at: null,
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-001',
      tenant_id: tId,
      timestamp: '2026-12-01T08:05:00Z',
      actor_user_id: 'usr-treasurer',
      actor_name: 'Josephat Mwangi Kamau',
      actor_role: 'TREASURER',
      action: 'CHECKOFF_BATCH_GENERATED',
      entity_type: 'CHECKOFF_BATCH',
      entity_id: 'chk-2026-12-asl',
      details: 'Generated December 2026 monthly deduction schedule for ASL (KES 36,482.29).',
      sha256_hash: simulatedSha256('chk-2026-12-asl|2026-12-01|36482.29'),
    },
    {
      id: 'aud-002',
      tenant_id: tId,
      timestamp: '2026-12-03T16:00:00Z',
      actor_user_id: 'usr-chair',
      actor_name: 'Samuel Kiprop Ngeno',
      actor_role: 'CHAIRPERSON',
      action: 'LOAN_DISBURSED',
      entity_type: 'LOAN',
      entity_id: 'loan-004',
      details: 'Disbursed Advance ADV-2026-004 (Gross KES 20,000.00, 3% Insurance KES 600.00, Net KES 19,400.00) due 2026-12-31.',
      sha256_hash: simulatedSha256('loan-004|2026-12-03|20000'),
    },
    {
      id: 'aud-003',
      tenant_id: tId,
      timestamp: '2026-12-11T10:30:00Z',
      actor_user_id: 'usr-treasurer',
      actor_name: 'Josephat Mwangi Kamau',
      actor_role: 'TREASURER',
      action: 'EXPENSE_SUBMITTED',
      entity_type: 'EXPENSE',
      entity_id: 'exp-005',
      details: 'Submitted EXP-2026-125 (KES 4,500.00) for Executive Management quorum approval.',
      sha256_hash: simulatedSha256('exp-005|2026-12-11|4500'),
    },
  ];

  return {
    tenants: [althamTenant],
    sacco_billing: billing,
    member_groups: memberGroups,
    roles,
    role_permissions: permissions,
    users,
    members,
    loan_products: loanProducts,
    loans,
    guarantors,
    ledger_entries: ledgerEntries,
    pending_payments: pendingPayments,
    checkoff_batches: checkoffBatches,
    expenses,
    audit_logs: auditLogs,
  };
}

import React, { useMemo, useState } from 'react';
import { Building2, Check, Lock, Plus, Shield, Sliders, UserPlus } from 'lucide-react';
import { formatRoleLabel, useSacco } from '../context/SaccoContext';
import { ALL_PERMISSION_KEYS } from '../data/seedData';
import {
  createTenantBySuperAdmin,
  createUserAndOptionalMemberBySuperAdmin,
  updateRolePermissionsBySuperAdmin,
  updateTenantBillingBySuperAdmin,
  updateTenantConfigBySuperAdmin,
} from '../services/saccoService';
import { PermissionKey, RoleCategory, SaccoBilling } from '../types/sacco';
import { formatKES, formatShortDate } from '../utils/formatters';
import { StatusIndicator } from '../components/StatusIndicator';

type AdminTab = 'tenants' | 'variances' | 'users' | 'permissions';

const OFFICIAL_ROLE_CATEGORIES: RoleCategory[] = [
  'CHAIRPERSON',
  'VICE_CHAIRPERSON',
  'TREASURER',
  'SECRETARY',
  'CREDIT_COMMITTEE',
  'SUPERVISORY_COMMITTEE',
  'EXTERNAL_AUDITOR',
  'CUSTOM_COMMITTEE',
];

export function SuperAdminTenantsPage() {
  const { db, currentUser, runServiceAction, activeTenantId, switchTenant } = useSacco();
  const [activeTab, setActiveTab] = useState<AdminTab>('tenants');
  const [selectedTenantId, setSelectedTenantId] = useState<string>(activeTenantId);
  const [showOnboardModal, setShowOnboardModal] = useState(false);

  const selectedTenant = useMemo(
    () => db.tenants.find((t) => t.id === selectedTenantId) ?? db.tenants[0],
    [db.tenants, selectedTenantId]
  );

  const selectedBilling = useMemo(
    () => db.sacco_billing.find((b) => b.tenant_id === selectedTenant.id) ?? null,
    [db.sacco_billing, selectedTenant.id]
  );

  // Onboard Tenant Form State
  const [newName, setNewName] = useState('');
  const [newSubdomain, setNewSubdomain] = useState('');
  const [newRegNo, setNewRegNo] = useState('CS/05120/2026');
  const [newColor, setNewColor] = useState('#0F4C81');
  const [newPaybill, setNewPaybill] = useState('522533');
  const [newAccNo, setNewAccNo] = useState('789012');
  const [newAccName, setNewAccName] = useState('');
  const [newPhone, setNewPhone] = useState('+254 711 000 222');
  const [newEmail, setNewEmail] = useState('support@newsacco.jafric.com');
  const [newSubFee, setNewSubFee] = useState('28000');
  const [newCycle, setNewCycle] = useState<SaccoBilling['billing_cycle']>('MONTHLY');
  const [newGroupsText, setNewGroupsText] = useState('Head Office, Logistics Division');

  // Tenant Variance Form State
  const [varForm, setVarForm] = useState({
    primary_color: selectedTenant.primary_color,
    paybill_number: selectedTenant.paybill_number,
    account_number: selectedTenant.account_number,
    account_display_name: selectedTenant.account_display_name,
    min_monthly_savings: String(selectedTenant.min_monthly_savings),
    normal_loan_multiplier: String(selectedTenant.normal_loan_multiplier),
    max_loan_term_months: String(selectedTenant.max_loan_term_months),
    normal_loan_monthly_interest_rate: String(selectedTenant.normal_loan_monthly_interest_rate * 100),
    advance_interest_rate: String(selectedTenant.advance_interest_rate * 100),
    insurance_rate: String(selectedTenant.insurance_rate * 100),
    topup_fee_rate: String(selectedTenant.topup_fee_rate * 100),
    default_max_monthly_deduction: String(selectedTenant.default_max_monthly_deduction),
    executive_quorum_required: String(selectedTenant.executive_quorum_required),
    credit_quorum_required: String(selectedTenant.credit_quorum_required),
  });

  const syncVarForm = (tenantId: string) => {
    const t = db.tenants.find((x) => x.id === tenantId);
    if (!t) return;
    setSelectedTenantId(tenantId);
    setVarForm({
      primary_color: t.primary_color,
      paybill_number: t.paybill_number,
      account_number: t.account_number,
      account_display_name: t.account_display_name,
      min_monthly_savings: String(t.min_monthly_savings),
      normal_loan_multiplier: String(t.normal_loan_multiplier),
      max_loan_term_months: String(t.max_loan_term_months),
      normal_loan_monthly_interest_rate: String(t.normal_loan_monthly_interest_rate * 100),
      advance_interest_rate: String(t.advance_interest_rate * 100),
      insurance_rate: String(t.insurance_rate * 100),
      topup_fee_rate: String(t.topup_fee_rate * 100),
      default_max_monthly_deduction: String(t.default_max_monthly_deduction),
      executive_quorum_required: String(t.executive_quorum_required),
      credit_quorum_required: String(t.credit_quorum_required),
    });
  };

  // Billing Edit State
  const [editingBillingTenantId, setEditingBillingTenantId] = useState<string | null>(null);
  const [billFee, setBillFee] = useState('35000');
  const [billCycle, setBillCycle] = useState<SaccoBilling['billing_cycle']>('MONTHLY');
  const [billStatus, setBillStatus] = useState<SaccoBilling['payment_status']>('PAID');
  const [billDueDate, setBillDueDate] = useState('2027-01-01');
  const [billPaidYtd, setBillPaidYtd] = useState('420000');

  // Universal User Creation Form
  const [uTenantId, setUTenantId] = useState(selectedTenant.id);
  const [uFullName, setUFullName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('2547');
  const [uRole, setURole] = useState<RoleCategory>('MEMBER');
  const [uGroupId, setUGroupId] = useState('');
  const [uCreateMember, setUCreateMember] = useState(true);
  const [uEmpCode, setUEmpCode] = useState('');
  const [uNatId, setUNatId] = useState('');
  const [uKraPin, setUKraPin] = useState('');

  const tenantGroups = useMemo(
    () => db.member_groups.filter((g) => g.tenant_id === uTenantId),
    [db.member_groups, uTenantId]
  );

  const selectedTenantUsers = useMemo(
    () => db.users.filter((u) => u.tenant_id === selectedTenant.id),
    [db.users, selectedTenant.id]
  );

  const selectedTenantPerms = useMemo(
    () => db.role_permissions.filter((rp) => rp.tenant_id === selectedTenant.id),
    [db.role_permissions, selectedTenant.id]
  );

  const handleOnboardTenant = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newSubdomain.trim()) return;
    let createdId = '';
    const ok = runServiceAction((cur) => {
      const res = createTenantBySuperAdmin(cur, currentUser, {
        name: newName,
        subdomain: newSubdomain,
        registration_number: newRegNo,
        primary_color: newColor,
        paybill_number: newPaybill,
        account_number: newAccNo,
        account_display_name: newAccName || newName,
        support_phone: newPhone,
        support_email: newEmail,
        subscription_fee_kes: Number(newSubFee) || 25000,
        billing_cycle: newCycle,
        employer_groups: newGroupsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      createdId = res.newTenantId;
      return res.db;
    }, `Onboarded ${newName.trim()} successfully.`);

    if (ok) {
      setShowOnboardModal(false);
      setNewName('');
      setNewSubdomain('');
      if (createdId) {
        setSelectedTenantId(createdId);
        setUTenantId(createdId);
      }
    }
  };

  const handleSaveVariances = (e: React.FormEvent) => {
    e.preventDefault();
    runServiceAction(
      (cur) =>
        updateTenantConfigBySuperAdmin(cur, currentUser, selectedTenant.id, {
          primary_color: varForm.primary_color,
          paybill_number: varForm.paybill_number,
          account_number: varForm.account_number,
          account_display_name: varForm.account_display_name,
          min_monthly_savings: Number(varForm.min_monthly_savings),
          normal_loan_multiplier: Number(varForm.normal_loan_multiplier),
          max_loan_term_months: Number(varForm.max_loan_term_months),
          normal_loan_monthly_interest_rate: Number(varForm.normal_loan_monthly_interest_rate) / 100,
          advance_interest_rate: Number(varForm.advance_interest_rate) / 100,
          insurance_rate: Number(varForm.insurance_rate) / 100,
          topup_fee_rate: Number(varForm.topup_fee_rate) / 100,
          default_max_monthly_deduction: Number(varForm.default_max_monthly_deduction),
          executive_quorum_required: Number(varForm.executive_quorum_required),
          credit_quorum_required: Number(varForm.credit_quorum_required),
        }),
      `Saved financial variances and white-label tokens for ${selectedTenant.name}.`
    );
  };

  const handleSaveBilling = (tenantId: string) => {
    const ok = runServiceAction(
      (cur) =>
        updateTenantBillingBySuperAdmin(cur, currentUser, tenantId, {
          subscription_fee_kes: Number(billFee),
          billing_cycle: billCycle,
          payment_status: billStatus,
          next_due_date: billDueDate,
          total_paid_ytd: Number(billPaidYtd),
        }),
      'Updated SACCO subscription billing schedule.'
    );
    if (ok) setEditingBillingTenantId(null);
  };

  const handleTogglePermission = (roleCategory: RoleCategory, perm: PermissionKey) => {
    const current =
      selectedTenantPerms.find((p) => p.role_category === roleCategory)?.permissions ?? [];
    const exists = current.includes(perm);
    const updated = exists ? current.filter((x) => x !== perm) : [...current, perm];
    runServiceAction((cur) =>
      updateRolePermissionsBySuperAdmin(cur, currentUser, selectedTenant.id, roleCategory, updated)
    );
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uFullName.trim() || !uEmail.trim()) return;
    const ok = runServiceAction(
      (cur) =>
        createUserAndOptionalMemberBySuperAdmin(cur, currentUser, {
          tenant_id: uTenantId,
          full_name: uFullName,
          email: uEmail,
          phone: uPhone,
          role_category: uRole,
          member_group_id: uGroupId || tenantGroups[0]?.id || null,
          also_create_member_profile: uCreateMember,
          employee_code: uEmpCode,
          national_id: uNatId,
          kra_pin: uKraPin,
        }),
      `Provisioned ${uFullName.trim()} (${formatRoleLabel(uRole)}).`
    );
    if (ok) {
      setUFullName('');
      setUEmail('');
      setUEmpCode('');
      setUNatId('');
      setUKraPin('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Operational Separation Firewall Banner */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              System Super-Admin Provisioning &amp; Governance Plane
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
              Strict Operational Separation: Super-Admin manages tenant onboarding, subscription billing, financial variances, user provisioning, and role permission matrices. Super-Admin cannot approve/disburse loans, verify payments or check-offs, approve expenses, or modify member balances.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowOnboardModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#064E3B] hover:bg-[#053E2F] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Onboard New SACCO</span>
        </button>
      </section>

      {/* Navigation Tabs & Tenant Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Super Admin Sections"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
        >
          {(
            [
              { id: 'tenants', label: 'Tenants & Billing', icon: Building2 },
              { id: 'variances', label: 'Financial Variances', icon: Sliders },
              { id: 'users', label: 'Universal Users', icon: UserPlus },
              { id: 'permissions', label: 'Role Authority Matrix', icon: Shield },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="admin-tenant-select" className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
            Configuring Tenant:
          </label>
          <select
            id="admin-tenant-select"
            value={selectedTenant.id}
            onChange={(e) => {
              syncVarForm(e.target.value);
              setUTenantId(e.target.value);
              switchTenant(e.target.value);
            }}
            className="text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
          >
            {db.tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.subdomain})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* TAB 1: TENANTS & SUBSCRIPTION BILLING */}
      {activeTab === 'tenants' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Provisioned SACCO Tenants &amp; Subscription Billing
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage SACCO activation status, subscription fees in KES, billing cadence, and YTD collections.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 font-medium">
                  <th className="py-3 px-4">SACCO Tenant</th>
                  <th className="py-3 px-4">Registration &amp; Paybill</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Subscription Fee</th>
                  <th className="py-3 px-4">Billing Cycle</th>
                  <th className="py-3 px-4">Next Due</th>
                  <th className="py-3 px-4 text-right">Total Paid YTD</th>
                  <th className="py-3 px-4">Payment Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {db.tenants.map((t) => {
                  const bill = db.sacco_billing.find((b) => b.tenant_id === t.id);
                  const isEditing = editingBillingTenantId === t.id;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-7 h-7 rounded-md text-white font-bold text-[11px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: t.primary_color }}
                          >
                            {t.logo_initials}
                          </span>
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{t.name}</div>
                            <div className="text-slate-500 dark:text-slate-400">{t.subdomain}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <div>{t.registration_number}</div>
                        <div className="text-slate-500 font-mono-num">
                          Paybill {t.paybill_number} · Acc {t.account_number}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator
                          tone={t.status === 'ACTIVE' ? 'emerald' : 'red'}
                          label={t.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                        />
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-medium text-slate-900 dark:text-slate-100">
                        {isEditing ? (
                          <input
                            type="number"
                            aria-label="Subscription Fee KES"
                            value={billFee}
                            onChange={(e) => setBillFee(e.target.value)}
                            className="w-28 text-right border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                          />
                        ) : (
                          formatKES(bill?.subscription_fee_kes ?? 0)
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <select
                            aria-label="Billing Cycle"
                            value={billCycle}
                            onChange={(e) => setBillCycle(e.target.value as SaccoBilling['billing_cycle'])}
                            className="border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                          >
                            <option value="MONTHLY">MONTHLY</option>
                            <option value="QUARTERLY">QUARTERLY</option>
                            <option value="ANNUAL">ANNUAL</option>
                          </select>
                        ) : (
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {bill?.billing_cycle ?? 'MONTHLY'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-400">
                        {isEditing ? (
                          <input
                            type="date"
                            aria-label="Next Due Date"
                            value={billDueDate}
                            onChange={(e) => setBillDueDate(e.target.value)}
                            className="border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                          />
                        ) : (
                          formatShortDate(bill?.next_due_date)
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-slate-900 dark:text-slate-100">
                        {isEditing ? (
                          <input
                            type="number"
                            aria-label="Total Paid YTD"
                            value={billPaidYtd}
                            onChange={(e) => setBillPaidYtd(e.target.value)}
                            className="w-28 text-right border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                          />
                        ) : (
                          formatKES(bill?.total_paid_ytd ?? 0)
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <select
                            aria-label="Payment Status"
                            value={billStatus}
                            onChange={(e) => setBillStatus(e.target.value as SaccoBilling['payment_status'])}
                            className="border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                          >
                            <option value="PAID">PAID</option>
                            <option value="PENDING">PENDING</option>
                            <option value="OVERDUE">OVERDUE</option>
                          </select>
                        ) : (
                          <StatusIndicator
                            tone={
                              bill?.payment_status === 'PAID'
                                ? 'emerald'
                                : bill?.payment_status === 'PENDING'
                                  ? 'amber'
                                  : 'red'
                            }
                            label={bill?.payment_status ?? 'PAID'}
                          />
                        )}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveBilling(t.id)}
                              className="px-2.5 py-1 text-xs font-medium bg-[#064E3B] text-white rounded hover:bg-[#053E2F]"
                            >
                              Save Billing
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBillingTenantId(null)}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBillingTenantId(t.id);
                                setBillFee(String(bill?.subscription_fee_kes ?? 35000));
                                setBillCycle(bill?.billing_cycle ?? 'MONTHLY');
                                setBillStatus(bill?.payment_status ?? 'PAID');
                                setBillDueDate(bill?.next_due_date ?? '2027-01-01');
                                setBillPaidYtd(String(bill?.total_paid_ytd ?? 0));
                              }}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              Edit Billing
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runServiceAction(
                                  (cur) =>
                                    updateTenantConfigBySuperAdmin(cur, currentUser, t.id, {
                                      status: t.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                                    }),
                                  `${t.name} ${t.status === 'ACTIVE' ? 'suspended' : 'activated'}.`
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {t.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: PER-SACCO FINANCIAL VARIANCES */}
      {activeTab === 'variances' && (
        <form
          onSubmit={handleSaveVariances}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Financial Parameters &amp; White-Label Configuration — {selectedTenant.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Adjust SACCO-wide lending rules, insurance/top-up percentages, minimum savings, and Paybill branding.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#064E3B] hover:bg-[#053E2F] rounded-lg whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save SACCO Parameters</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-color">
                Brand Primary Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="var-color"
                  type="color"
                  value={varForm.primary_color}
                  onChange={(e) => setVarForm({ ...varForm, primary_color: e.target.value })}
                  className="h-9 w-12 rounded border border-slate-300 dark:border-slate-700"
                />
                <input
                  type="text"
                  value={varForm.primary_color}
                  onChange={(e) => setVarForm({ ...varForm, primary_color: e.target.value })}
                  className="flex-1 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-paybill">
                M-Pesa Paybill Number
              </label>
              <input
                id="var-paybill"
                type="text"
                value={varForm.paybill_number}
                onChange={(e) => setVarForm({ ...varForm, paybill_number: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-acc">
                Paybill Account Number
              </label>
              <input
                id="var-acc"
                type="text"
                value={varForm.account_number}
                onChange={(e) => setVarForm({ ...varForm, account_number: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-mult">
                Normal Loan BOSA Multiplier (x)
              </label>
              <input
                id="var-mult"
                type="number"
                step="0.5"
                value={varForm.normal_loan_multiplier}
                onChange={(e) => setVarForm({ ...varForm, normal_loan_multiplier: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-term">
                Max Normal Loan Term (Months)
              </label>
              <input
                id="var-term"
                type="number"
                value={varForm.max_loan_term_months}
                onChange={(e) => setVarForm({ ...varForm, max_loan_term_months: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-minsav">
                Minimum Monthly Savings (KES)
              </label>
              <input
                id="var-minsav"
                type="number"
                value={varForm.min_monthly_savings}
                onChange={(e) => setVarForm({ ...varForm, min_monthly_savings: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-normint">
                Normal Loan Reducing Interest (% / month)
              </label>
              <input
                id="var-normint"
                type="number"
                step="0.1"
                value={varForm.normal_loan_monthly_interest_rate}
                onChange={(e) => setVarForm({ ...varForm, normal_loan_monthly_interest_rate: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-advint">
                Advance Interest (% End-of-Month)
              </label>
              <input
                id="var-advint"
                type="number"
                step="0.5"
                value={varForm.advance_interest_rate}
                onChange={(e) => setVarForm({ ...varForm, advance_interest_rate: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-ins">
                Loan Insurance Rate (% of Gross)
              </label>
              <input
                id="var-ins"
                type="number"
                step="0.5"
                value={varForm.insurance_rate}
                onChange={(e) => setVarForm({ ...varForm, insurance_rate: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-topup">
                Top-Up Fee (% of Remaining Balance)
              </label>
              <input
                id="var-topup"
                type="number"
                step="0.5"
                value={varForm.topup_fee_rate}
                onChange={(e) => setVarForm({ ...varForm, topup_fee_rate: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-maxded">
                Default Max Employee Deduction (KES)
              </label>
              <input
                id="var-maxded"
                type="number"
                value={varForm.default_max_monthly_deduction}
                onChange={(e) => setVarForm({ ...varForm, default_max_monthly_deduction: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="var-quorum">
                Executive Sign-off Quorum Required
              </label>
              <input
                id="var-quorum"
                type="number"
                min="1"
                max="4"
                value={varForm.executive_quorum_required}
                onChange={(e) => setVarForm({ ...varForm, executive_quorum_required: e.target.value })}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
              />
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: UNIVERSAL USER CREATION */}
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateUser}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Create Universal SACCO User
            </h3>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-tenant">
                Assign to SACCO Tenant
              </label>
              <select
                id="u-tenant"
                value={uTenantId}
                onChange={(e) => setUTenantId(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              >
                {db.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-role">
                Governance / Portal Role
              </label>
              <select
                id="u-role"
                value={uRole}
                onChange={(e) => setURole(e.target.value as RoleCategory)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              >
                {[...OFFICIAL_ROLE_CATEGORIES, 'MEMBER' as RoleCategory].map((r) => (
                  <option key={r} value={r}>
                    {formatRoleLabel(r)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-group">
                Employer Business / Member Group
              </label>
              <select
                id="u-group"
                value={uGroupId}
                onChange={(e) => setUGroupId(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              >
                {tenantGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-name">
                Full Name
              </label>
              <input
                id="u-name"
                type="text"
                required
                placeholder="e.g., Grace Wanjiku Njoroge"
                value={uFullName}
                onChange={(e) => setUFullName(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-email">
                  Email
                </label>
                <input
                  id="u-email"
                  type="email"
                  required
                  placeholder="grace@asl.co.ke"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="u-phone">
                  Phone (2547...)
                </label>
                <input
                  id="u-phone"
                  type="text"
                  required
                  value={uPhone}
                  onChange={(e) => setUPhone(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={uCreateMember}
                onChange={(e) => setUCreateMember(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Provision linked SACCO Member ledger profile</span>
            </label>
            {uCreateMember && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="Employee Code"
                  placeholder="Emp Code"
                  value={uEmpCode}
                  onChange={(e) => setUEmpCode(e.target.value)}
                  className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  aria-label="National ID"
                  placeholder="National ID"
                  value={uNatId}
                  onChange={(e) => setUNatId(e.target.value)}
                  className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  aria-label="KRA PIN"
                  placeholder="KRA PIN"
                  value={uKraPin}
                  onChange={(e) => setUKraPin(e.target.value)}
                  className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-800"
                />
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#064E3B] hover:bg-[#053E2F] rounded-lg transition-colors"
            >
              Provision User Account
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                Provisioned Users — {selectedTenant.name} ({selectedTenantUsers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Full Name</th>
                    <th className="py-3 px-4">Role Category</th>
                    <th className="py-3 px-4">Business Group</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Member Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedTenantUsers.map((u) => {
                    const grp = db.member_groups.find((g) => g.id === u.member_group_id);
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {u.full_name}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {formatRoleLabel(u.role_category)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {grp ? grp.name : 'All / Independent'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          <div>{u.email}</div>
                          <div className="font-mono-num">{u.phone}</div>
                        </td>
                        <td className="py-3 px-4 font-mono-num text-slate-500">
                          {u.member_id ? u.member_id : 'External / Non-Member'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ROLE AUTHORITY & PERMISSION MATRIX */}
      {activeTab === 'permissions' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              Role Authority &amp; Permission Matrix — {selectedTenant.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Changes take effect immediately across both service layer checks and official portal controls. Credit Committee cannot approve payments or expenses.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4 min-w-[210px]">Permission Capability</th>
                  {OFFICIAL_ROLE_CATEGORIES.map((rc) => (
                    <th key={rc} className="py-3 px-2 text-center max-w-[96px] leading-tight">
                      {formatRoleLabel(rc)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ALL_PERMISSION_KEYS.map((perm) => (
                  <tr key={perm.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{perm.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{perm.description}</div>
                    </td>
                    {OFFICIAL_ROLE_CATEGORIES.map((rc) => {
                      const rp = selectedTenantPerms.find((p) => p.role_category === rc);
                      const checked = rp?.permissions.includes(perm.key) ?? false;
                      const lockedForCredit =
                        rc === 'CREDIT_COMMITTEE' &&
                        (perm.key === 'APPROVE_PAYMENTS_EXPENSES' ||
                          perm.key === 'VERIFY_BANK_PAYMENTS');
                      return (
                        <td key={rc} className="py-3 px-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${perm.label} for ${formatRoleLabel(rc)}`}
                            checked={checked}
                            disabled={lockedForCredit}
                            onChange={() => handleTogglePermission(rc, perm.key)}
                            className="w-4 h-4 accent-[#064E3B] rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ONBOARD NEW SACCO MODAL */}
      {showOnboardModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboard-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleOnboardTenant}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 id="onboard-modal-title" className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                Onboard New White-Label SACCO Tenant
              </h3>
              <button
                type="button"
                onClick={() => setShowOnboardModal(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-name">
                  SACCO Name
                </label>
                <input
                  id="nb-name"
                  type="text"
                  required
                  placeholder="e.g. Rift Valley Welfare SACCO"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-sub">
                  Subdomain
                </label>
                <input
                  id="nb-sub"
                  type="text"
                  required
                  placeholder="riftvalley.jafric.com"
                  value={newSubdomain}
                  onChange={(e) => setNewSubdomain(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-reg">
                  Registration Number
                </label>
                <input
                  id="nb-reg"
                  type="text"
                  required
                  value={newRegNo}
                  onChange={(e) => setNewRegNo(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-color">
                  Brand Primary Color
                </label>
                <input
                  id="nb-color"
                  type="color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="w-full h-9 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-paybill">
                  M-Pesa Paybill
                </label>
                <input
                  id="nb-paybill"
                  type="text"
                  required
                  value={newPaybill}
                  onChange={(e) => setNewPaybill(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-accno">
                  Account Number
                </label>
                <input
                  id="nb-accno"
                  type="text"
                  required
                  value={newAccNo}
                  onChange={(e) => setNewAccNo(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-fee">
                  Subscription Fee (KES)
                </label>
                <input
                  id="nb-fee"
                  type="number"
                  required
                  value={newSubFee}
                  onChange={(e) => setNewSubFee(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium mb-1" htmlFor="nb-cycle">
                  Billing Cycle
                </label>
                <select
                  id="nb-cycle"
                  value={newCycle}
                  onChange={(e) => setNewCycle(e.target.value as SaccoBilling['billing_cycle'])}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
                >
                  <option value="MONTHLY">MONTHLY</option>
                  <option value="QUARTERLY">QUARTERLY</option>
                  <option value="ANNUAL">ANNUAL</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1" htmlFor="nb-groups">
                Employer Businesses / Member Groups (comma-separated)
              </label>
              <input
                id="nb-groups"
                type="text"
                value={newGroupsText}
                onChange={(e) => setNewGroupsText(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOnboardModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 font-semibold text-white bg-[#064E3B] hover:bg-[#053E2F] rounded-lg"
              >
                Provision SACCO Tenant
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

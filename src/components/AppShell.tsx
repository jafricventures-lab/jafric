import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CheckSquare,
  CreditCard,
  FileBarChart2,
  Landmark,
  LayoutDashboard,
  Menu,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppRoute, formatRoleLabel, useSacco } from '../context/SaccoContext';
import { hasPermission } from '../services/saccoService';

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const {
    db,
    activeTenant,
    activeTenantId,
    currentUser,
    workspaceMode,
    route,
    navigate,
    switchUserById,
    switchTenant,
    toggleWorkspaceMode,
    toggleTenantTheme,
    resetDemoData,
    toasts,
    dismissToast,
  } = useSacco();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isSuperAdmin = currentUser.role_category === 'SUPER_ADMIN';
  const canSwitchToMember = !isSuperAdmin && Boolean(currentUser.member_id);
  const canSwitchToOfficial = !isSuperAdmin && currentUser.role_category !== 'MEMBER';

  const canDownloadReports =
    !isSuperAdmin &&
    (hasPermission(db, currentUser, activeTenantId, 'DOWNLOAD_ALL_REPORTS') ||
      hasPermission(db, currentUser, activeTenantId, 'AUDIT_EXPORT'));

  const officialNavItems: { route: AppRoute; label: string; icon: typeof LayoutDashboard; show: boolean }[] = [
    {
      route: '/portal/officials/overview',
      label: 'SACCO Overview & P&L',
      icon: LayoutDashboard,
      show: true,
    },
    {
      route: '/portal/officials/checkoff',
      label: 'Employer Check-Off',
      icon: CheckSquare,
      show: true,
    },
    {
      route: '/portal/officials/loans',
      label: 'Loan Approvals',
      icon: Landmark,
      show: true,
    },
    {
      route: '/portal/officials/payments-expenses',
      label: 'Payments & Expenses',
      icon: CreditCard,
      show: true,
    },
    {
      route: '/portal/officials/members',
      label: 'Members & Ledger',
      icon: Users,
      show: true,
    },
    {
      route: '/portal/officials/reports',
      label: 'Revenue & Reports',
      icon: FileBarChart2,
      show: canDownloadReports || currentUser.role_category !== 'CREDIT_COMMITTEE',
    },
  ];

  const routeTitleMap: Record<AppRoute, string> = {
    '/admin/system/tenants': 'System Super-Admin · Tenant Provisioning & Authority',
    '/portal/officials/overview': 'Officials Workspace · Overview & Per-Member Profit',
    '/portal/officials/checkoff': 'Officials Workspace · Employer Check-Off & Deductions',
    '/portal/officials/loans': 'Officials Workspace · Loan Appraisal & Disbursement',
    '/portal/officials/payments-expenses': 'Officials Workspace · Payments & Expenses',
    '/portal/officials/members': 'Officials Workspace · Members & Double-Entry Ledger',
    '/portal/officials/reports': 'Officials Workspace · Revenue Engine & Reports',
    '/portal/member/dashboard': 'Member Portal · Savings, Paybill & Guarantor Tracker',
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand Header */}
      <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white font-display font-bold text-sm shrink-0"
            style={{ backgroundColor: isSuperAdmin ? '#0F172A' : activeTenant.primary_color }}
          >
            {isSuperAdmin ? 'JF' : activeTenant.logo_initials}
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
              {isSuperAdmin ? 'Jafric.com Platform' : activeTenant.name}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {isSuperAdmin
                ? 'Multi-Tenant Authority'
                : `${activeTenant.subdomain} · ${activeTenant.registration_number}`}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Primary Sidebar Navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {workspaceMode === 'SUPER_ADMIN' && (
          <button
            type="button"
            onClick={() => {
              navigate('/admin/system/tenants');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              route === '/admin/system/tenants'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Tenants & Authority</span>
          </button>
        )}

        {workspaceMode === 'OFFICIAL' &&
          officialNavItems
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const active = route === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => {
                    navigate(item.route);
                    setMobileMenuOpen(false);
                  }}
                  style={active ? { backgroundColor: activeTenant.primary_color } : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}

        {workspaceMode === 'MEMBER' && (
          <button
            type="button"
            onClick={() => {
              navigate('/portal/member/dashboard');
              setMobileMenuOpen(false);
            }}
            style={{ backgroundColor: activeTenant.primary_color }}
            className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg text-white whitespace-nowrap"
          >
            <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>My Member Dashboard</span>
          </button>
        )}

        {/* Quick Direct Entry Shortcuts */}
        <div className="pt-5 mt-5 border-t border-slate-200 dark:border-slate-800">
          <p className="px-3 pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            Quick Portal Entry
          </p>
          <button
            type="button"
            onClick={() => {
              switchUserById('usr-super-admin');
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>System Super-Admin</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const official = db.users.find(
                (u) => u.tenant_id === activeTenantId && u.role_category === 'TREASURER'
              );
              if (official) switchUserById(official.id);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <LayoutDashboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>SACCO Official Portal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const member = db.users.find(
                (u) => u.tenant_id === activeTenantId && u.role_category === 'MEMBER'
              );
              if (member) switchUserById(member.id);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Standard Member Portal</span>
          </button>
        </div>
      </nav>

      {/* Localized Support & White-Label Paybill Footer */}
      {!isSuperAdmin && (
        <div className="px-4 py-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <div className="font-medium text-slate-700 dark:text-slate-200">
            Paybill {activeTenant.paybill_number} · Acc {activeTenant.account_number}
          </div>
          <div>{activeTenant.account_display_name}</div>
          <div>Support: {activeTenant.support_phone}</div>
          <div className="truncate">{activeTenant.support_email}</div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3 right-3 p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navigation Bar */}
        <header className="no-print sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3">
          <div className="flex items-center justify-between gap-4">
            {/* Zone 1: Mobile Menu + Breadcrumb Title */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display font-semibold text-xs sm:text-sm lg:text-base text-slate-900 dark:text-slate-100 truncate">
                  {routeTitleMap[route]}
                </h1>
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                  {currentUser.full_name} · {formatRoleLabel(currentUser.role_category)}
                </div>
              </div>
            </div>

            {/* Zone 2 & 3: Workspace Switcher + Role/Tenant Switcher + Theme + Reset */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {/* Official <-> Member Persistent Workspace Toggle */}
              {(canSwitchToMember || canSwitchToOfficial) && (
                <div
                  role="group"
                  aria-label="Workspace Mode Switcher"
                  className="hidden sm:flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  {canSwitchToOfficial && (
                    <button
                      type="button"
                      onClick={() => toggleWorkspaceMode('OFFICIAL')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        workspaceMode === 'OFFICIAL'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Official Mode
                    </button>
                  )}
                  {canSwitchToMember && (
                    <button
                      type="button"
                      onClick={() => toggleWorkspaceMode('MEMBER')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        workspaceMode === 'MEMBER'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Member Mode
                    </button>
                  )}
                </div>
              )}

              {/* Quick Tenant Switcher (when multiple tenants exist) */}
              {db.tenants.length > 1 && !isSuperAdmin && (
                <label className="sr-only" htmlFor="tenant-switcher">
                  Switch SACCO Tenant
                </label>
              )}
              {db.tenants.length > 1 && !isSuperAdmin && (
                <select
                  id="tenant-switcher"
                  aria-label="Switch SACCO Tenant"
                  value={activeTenantId}
                  onChange={(e) => switchTenant(e.target.value)}
                  className="hidden md:block text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-700 dark:text-slate-200 max-w-[150px]"
                >
                  {db.tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}

              {/* Quick Role & User Switcher */}
              <div className="flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400 hidden md:block" aria-hidden="true" />
                <select
                  id="role-user-switcher"
                  aria-label="Switch Active User Role"
                  value={currentUser.id}
                  onChange={(e) => switchUserById(e.target.value)}
                  className="text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 sm:px-2.5 py-2 text-slate-700 dark:text-slate-200 max-w-[120px] sm:max-w-[230px]"
                >
                  {db.users.map((u) => {
                    const tName =
                      u.tenant_id === 'SYSTEM'
                        ? 'Jafric System'
                        : db.tenants.find((t) => t.id === u.tenant_id)?.name || 'SACCO';
                    return (
                      <option key={u.id} value={u.id}>
                        {formatRoleLabel(u.role_category)} — {u.full_name} ({tName})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Light / Dark White-Label Theme Toggle */}
              <button
                type="button"
                onClick={toggleTenantTheme}
                aria-label={
                  activeTenant.theme_mode === 'dark'
                    ? 'Switch to Light Mode'
                    : 'Switch to Dark Mode'
                }
                title="Toggle Light/Dark Theme"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                {activeTenant.theme_mode === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>

              {/* Reset Demo Data */}
              <button
                type="button"
                onClick={resetDemoData}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">Reset Demo Data</span>
                <span className="xl:hidden">Reset</span>
              </button>
            </div>
          </div>

          {/* Mobile Workspace Mode Switcher Row if needed */}
          {(canSwitchToMember || canSwitchToOfficial) && (
            <div className="flex sm:hidden items-center gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {canSwitchToOfficial && (
                <button
                  type="button"
                  onClick={() => toggleWorkspaceMode('OFFICIAL')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md border ${
                    workspaceMode === 'OFFICIAL'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Official Mode
                </button>
              )}
              {canSwitchToMember && (
                <button
                  type="button"
                  onClick={() => toggleWorkspaceMode('MEMBER')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md border ${
                    workspaceMode === 'MEMBER'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Member Mode
                </button>
              )}
            </div>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto print-full">
          {children}
        </main>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md no-print"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-start justify-between gap-3 px-4 py-3 rounded-lg border shadow-sm text-xs font-medium ${
                t.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                  : t.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
              }`}
            >
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="text-current opacity-70 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

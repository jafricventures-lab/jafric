import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  RoleCategory,
  SaccoDatabase,
  Tenant,
  UserAccount,
} from '../types/sacco';
import { ALTHAM_TENANT_ID } from '../data/seedData';
import {
  getTenantScopedData,
  loadDatabase,
  resetDatabaseToSeed,
} from '../services/saccoService';

export type AppRoute =
  | '/admin/system/tenants'
  | '/portal/officials/overview'
  | '/portal/officials/checkoff'
  | '/portal/officials/loans'
  | '/portal/officials/payments-expenses'
  | '/portal/officials/members'
  | '/portal/officials/reports'
  | '/portal/member/dashboard';

export type WorkspaceMode = 'SUPER_ADMIN' | 'OFFICIAL' | 'MEMBER';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface SaccoContextValue {
  db: SaccoDatabase;
  setDb: React.Dispatch<React.SetStateAction<SaccoDatabase>>;
  activeTenantId: string;
  activeTenant: Tenant;
  currentUser: UserAccount;
  workspaceMode: WorkspaceMode;
  route: AppRoute;
  navigate: (route: AppRoute) => void;
  switchUserById: (userId: string) => void;
  switchTenant: (tenantId: string) => void;
  toggleWorkspaceMode: (mode: 'OFFICIAL' | 'MEMBER') => void;
  toggleTenantTheme: () => void;
  resetDemoData: () => void;
  scoped: ReturnType<typeof getTenantScopedData>;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
  runServiceAction: (fn: (currentDb: SaccoDatabase) => SaccoDatabase, successMsg?: string) => boolean;
}

const SaccoContext = createContext<SaccoContextValue | null>(null);

function resolveInitialRoute(user: UserAccount): AppRoute {
  const path = window.location.pathname;
  if (path === '/admin/system/tenants') return '/admin/system/tenants';
  if (path === '/portal/member/dashboard') return '/portal/member/dashboard';
  if (path.startsWith('/portal/officials/')) {
    const valid: AppRoute[] = [
      '/portal/officials/overview',
      '/portal/officials/checkoff',
      '/portal/officials/loans',
      '/portal/officials/payments-expenses',
      '/portal/officials/members',
      '/portal/officials/reports',
    ];
    if (valid.includes(path as AppRoute)) return path as AppRoute;
  }
  if (user.role_category === 'SUPER_ADMIN') return '/admin/system/tenants';
  if (user.role_category === 'MEMBER') return '/portal/member/dashboard';
  return '/portal/officials/overview';
}

export function SaccoProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<SaccoDatabase>(() => loadDatabase());
  const [activeTenantId, setActiveTenantId] = useState<string>(() => ALTHAM_TENANT_ID);
  const [currentUserId, setCurrentUserId] = useState<string>(() => {
    const path = window.location.pathname;
    if (path === '/admin/system/tenants') return 'usr-super-admin';
    if (path === '/portal/member/dashboard') return 'usr-member-daniel';
    return 'usr-treasurer'; // Default to Treasurer inside ALTHAM SACCO Official Overview
  });

  const currentUser = useMemo(() => {
    return (
      db.users.find((u) => u.id === currentUserId) ??
      db.users.find((u) => u.role_category !== 'SUPER_ADMIN') ??
      db.users[0]
    );
  }, [db.users, currentUserId]);

  const activeTenant = useMemo(() => {
    return db.tenants.find((t) => t.id === activeTenantId) ?? db.tenants[0];
  }, [db.tenants, activeTenantId]);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    if (currentUser.role_category === 'SUPER_ADMIN') return 'SUPER_ADMIN';
    if (currentUser.role_category === 'MEMBER') return 'MEMBER';
    return 'OFFICIAL';
  });

  const [route, setRoute] = useState<AppRoute>(() => resolveInitialRoute(currentUser));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Apply dynamic white-label CSS tokens & light/dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', activeTenant.primary_color || '#064E3B');
    if (activeTenant.theme_mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [activeTenant.primary_color, activeTenant.theme_mode]);

  const navigate = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (nextRoute === '/admin/system/tenants') {
      setWorkspaceMode('SUPER_ADMIN');
    } else if (nextRoute === '/portal/member/dashboard') {
      setWorkspaceMode('MEMBER');
    } else {
      setWorkspaceMode('OFFICIAL');
    }
    try {
      window.history.replaceState(null, '', nextRoute);
    } catch {
      // ignore in restricted iframe
    }
  };

  const notify = (type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-1), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const switchUserById = (userId: string) => {
    const target = db.users.find((u) => u.id === userId);
    if (!target) return;
    setCurrentUserId(target.id);
    if (target.role_category === 'SUPER_ADMIN') {
      setWorkspaceMode('SUPER_ADMIN');
      navigate('/admin/system/tenants');
    } else {
      setActiveTenantId(target.tenant_id);
      if (target.role_category === 'MEMBER') {
        setWorkspaceMode('MEMBER');
        navigate('/portal/member/dashboard');
      } else {
        setWorkspaceMode('OFFICIAL');
        navigate('/portal/officials/overview');
      }
    }
  };

  const switchTenant = (tenantId: string) => {
    const t = db.tenants.find((x) => x.id === tenantId);
    if (!t) return;
    setActiveTenantId(tenantId);
    if (currentUser.role_category !== 'SUPER_ADMIN') {
      const firstTenantUser =
        db.users.find(
          (u) => u.tenant_id === tenantId && u.role_category !== 'MEMBER'
        ) ?? db.users.find((u) => u.tenant_id === tenantId);
      if (firstTenantUser) {
        setCurrentUserId(firstTenantUser.id);
        setWorkspaceMode(firstTenantUser.role_category === 'MEMBER' ? 'MEMBER' : 'OFFICIAL');
        navigate(
          firstTenantUser.role_category === 'MEMBER'
            ? '/portal/member/dashboard'
            : '/portal/officials/overview'
        );
      }
    }
  };

  const toggleWorkspaceMode = (mode: 'OFFICIAL' | 'MEMBER') => {
    if (currentUser.role_category === 'SUPER_ADMIN') {
      notify('error', 'System Super-Admin has no operational SACCO member/official workspace.');
      return;
    }
    if (mode === 'OFFICIAL' && currentUser.role_category === 'MEMBER') {
      notify('error', 'Standard members do not have an Official Governance workspace.');
      return;
    }
    if (mode === 'MEMBER' && !currentUser.member_id) {
      notify('info', 'This official account is an external non-member role (e.g., External Auditor).');
      return;
    }
    setWorkspaceMode(mode);
    navigate(mode === 'MEMBER' ? '/portal/member/dashboard' : '/portal/officials/overview');
  };

  const toggleTenantTheme = () => {
    const nextMode: 'light' | 'dark' = activeTenant.theme_mode === 'light' ? 'dark' : 'light';
    setDb((prev) => {
      const updated: SaccoDatabase = {
        ...prev,
        tenants: prev.tenants.map((t) =>
          t.id === activeTenant.id ? { ...t, theme_mode: nextMode } : t
        ),
      };
      localStorage.setItem('jafric86_sacco_platform_db_v1', JSON.stringify(updated));
      return updated;
    });
  };

  const resetDemoData = () => {
    const seeded = resetDatabaseToSeed();
    setDb(seeded);
    setActiveTenantId(ALTHAM_TENANT_ID);
    setCurrentUserId('usr-treasurer');
    setWorkspaceMode('OFFICIAL');
    navigate('/portal/officials/overview');
    notify('success', 'Demo data reset to clean ALTHAM SACCO baseline.');
  };

  const runServiceAction = (
    fn: (currentDb: SaccoDatabase) => SaccoDatabase,
    successMsg?: string
  ): boolean => {
    try {
      const nextDb = fn(db);
      setDb(nextDb);
      if (successMsg) notify('success', successMsg);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Operation failed.';
      notify('error', message);
      return false;
    }
  };

  const scoped = useMemo(() => getTenantScopedData(db, activeTenantId), [db, activeTenantId]);

  return (
    <SaccoContext.Provider
      value={{
        db,
        setDb,
        activeTenantId,
        activeTenant,
        currentUser,
        workspaceMode,
        route,
        navigate,
        switchUserById,
        switchTenant,
        toggleWorkspaceMode,
        toggleTenantTheme,
        resetDemoData,
        scoped,
        toasts,
        notify,
        dismissToast,
        runServiceAction,
      }}
    >
      {children}
    </SaccoContext.Provider>
  );
}

export function useSacco(): SaccoContextValue {
  const ctx = useContext(SaccoContext);
  if (!ctx) throw new Error('useSacco must be used within SaccoProvider');
  return ctx;
}

export function formatRoleLabel(role: RoleCategory): string {
  const map: Record<RoleCategory, string> = {
    SUPER_ADMIN: 'System Super-Admin',
    CHAIRPERSON: 'Chairperson',
    VICE_CHAIRPERSON: 'Vice Chairperson',
    TREASURER: 'Treasurer',
    SECRETARY: 'Secretary',
    CREDIT_COMMITTEE: 'Credit Committee',
    SUPERVISORY_COMMITTEE: 'Supervisory Committee',
    EXTERNAL_AUDITOR: 'External Auditor',
    CUSTOM_COMMITTEE: 'Welfare & Investment Committee',
    MEMBER: 'Standard Member',
  };
  return map[role] || role;
}

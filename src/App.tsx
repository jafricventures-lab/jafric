import { SaccoProvider, useSacco } from './context/SaccoContext';
import { AppShell } from './components/AppShell';
import { SuperAdminTenantsPage } from './pages/SuperAdminTenantsPage';
import { OfficialsOverviewPage } from './pages/OfficialsOverviewPage';
import { CheckoffPage } from './pages/CheckoffPage';
import { LoansManagementPage } from './pages/LoansManagementPage';
import { PaymentsExpensesPage } from './pages/PaymentsExpensesPage';
import { MembersDirectoryPage } from './pages/MembersDirectoryPage';
import { ReportsCenterPage } from './pages/ReportsCenterPage';
import { MemberPortalPage } from './pages/MemberPortalPage';

function ActiveRouteView() {
  const { route } = useSacco();

  switch (route) {
    case '/admin/system/tenants':
      return <SuperAdminTenantsPage />;
    case '/portal/officials/overview':
      return <OfficialsOverviewPage />;
    case '/portal/officials/checkoff':
      return <CheckoffPage />;
    case '/portal/officials/loans':
      return <LoansManagementPage />;
    case '/portal/officials/payments-expenses':
      return <PaymentsExpensesPage />;
    case '/portal/officials/members':
      return <MembersDirectoryPage />;
    case '/portal/officials/reports':
      return <ReportsCenterPage />;
    case '/portal/member/dashboard':
      return <MemberPortalPage />;
    default:
      return <OfficialsOverviewPage />;
  }
}

export default function App() {
  return (
    <SaccoProvider>
      <AppShell>
        <ActiveRouteView />
      </AppShell>
    </SaccoProvider>
  );
}

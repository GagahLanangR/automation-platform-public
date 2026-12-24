import dynamic from 'next/dynamic';

import { DashboardPageLoading } from '@/components/dashboard/dashboard-page-loading';

const DashboardPage = dynamic(() => import('@/components/dashboard/dashboard-page'), {
  loading: () => <DashboardPageLoading />,
});

export default function Page() {
  return <DashboardPage />;
}

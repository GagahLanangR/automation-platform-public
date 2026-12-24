import dynamic from 'next/dynamic';

import { TestSuitesPageLoading } from '@/components/test-suites/test-suites-page-loading';

const TestSuitesPage = dynamic(() => import('@/components/test-suites/test-suites-page'), {
  loading: () => <TestSuitesPageLoading />,
});

export default function Page() {
  return <TestSuitesPage />;
}

import dynamic from 'next/dynamic';

import { TestCasesPageLoading } from '@/components/test-cases/test-cases-page-loading';

const TestCasesPage = dynamic(() => import('@/components/test-cases/test-cases-page'), {
  loading: () => <TestCasesPageLoading />,
});

export default function Page() {
  return <TestCasesPage />;
}

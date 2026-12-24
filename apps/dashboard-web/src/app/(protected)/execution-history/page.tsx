import dynamic from 'next/dynamic';

import { ExecutionHistoryPageLoading } from '@/components/execution-history/execution-history-page-loading';

const ExecutionHistoryPage = dynamic(
  () => import('@/components/execution-history/execution-history-page'),
  {
    loading: () => <ExecutionHistoryPageLoading />,
  }
);

export default function Page() {
  return <ExecutionHistoryPage />;
}

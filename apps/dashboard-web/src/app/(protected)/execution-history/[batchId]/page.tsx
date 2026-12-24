import ExecutionHistoryDetailPage from '@/components/execution-history/execution-history-detail-page';

interface PageProps {
  params: Promise<{ batchId: string }>;
}

export default async function Page({ params }: PageProps) {
  const resolvedParams = await params;
  return <ExecutionHistoryDetailPage batchId={resolvedParams.batchId} />;
}
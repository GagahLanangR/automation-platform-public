import { handleQueueAction } from '@/lib/admin-queue/queue-actions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  req: Request,
  context: { params: Promise<{ queueItemId: string }> }
) {
  const params = await context.params;
  return handleQueueAction(req, {
    queueItemId: params.queueItemId,
    action: 'dead-letter',
  });
}

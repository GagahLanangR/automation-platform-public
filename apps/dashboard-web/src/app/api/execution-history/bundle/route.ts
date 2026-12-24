import { NextResponse } from 'next/server';

import { GET as getExecutionHistoryListResponse } from '@/app/api/execution-history/route';
import { GET as getExecutionHistorySummaryResponse } from '@/app/api/execution-history/summary/route';

export const dynamic = 'force-dynamic';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export async function GET(req: Request) {
  try {
    const [historyResponse, summaryResponse] = await Promise.all([
      getExecutionHistoryListResponse(req),
      getExecutionHistorySummaryResponse(req),
    ]);
    const [history, summary] = await Promise.all([
      historyResponse.json(),
      summaryResponse.json(),
    ]);
    const status = !historyResponse.ok
      ? historyResponse.status
      : !summaryResponse.ok
        ? summaryResponse.status
        : 200;
    const error =
      toText(history?.error) ||
      toText(summary?.error) ||
      (status >= 400 ? 'Failed to load execution history bundle' : '');

    return NextResponse.json(
      {
        success: status < 400,
        history,
        summary,
        error: error || undefined,
      },
      { status }
    );
  } catch (error) {
    console.error('GET /api/execution-history/bundle unexpected error', error);
    return NextResponse.json(
      {
        success: false,
        history: { executions: [], error: 'Failed to load execution history bundle' },
        summary: { success: false, enabled: false, error: 'Failed to load execution history bundle' },
        error: 'Failed to load execution history bundle',
      },
      { status: 500 }
    );
  }
}

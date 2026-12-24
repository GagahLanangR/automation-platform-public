import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  batchId?: unknown;
};

type QueueStatusTone =
  | 'queued'
  | 'claimed'
  | 'running'
  | 'retry'
  | 'completed'
  | 'failed'
  | 'unknown';

type QueueItemSummary = {
  queueItemId: string;
  batchItemId?: string;
  queueStatus: string;
  attemptCount: number;
  workerName?: string;
  updatedAt?: string;
  nextRetryAt?: string;
};

type LogSummaryRow = {
  createdAt: string;
  logLevel: string;
  message: string;
};

type StepFailureRow = {
  batchItemId: string;
  stepNo: number;
  stepName: string;
  stepStatus: string;
  actionType: string;
  target: string;
  actualResult?: string;
  expectedResult?: string;
  errorMessage?: string;
  startedAt?: string;
  finishedAt?: string;
};

type QueuedSmokeFailureDetail = {
  source: 'step_result' | 'log' | 'queue_item' | 'batch_status';
  severity: 'failed' | 'error' | 'warning';
  title: string;
  message: string;
  phase?: string;
  batchItemId?: string;
  queueItemId?: string;
  stepNo?: number;
  stepName?: string;
  actionType?: string;
  target?: string;
  actualResult?: string;
  expectedResult?: string;
  workerName?: string;
  createdAt?: string;
  updatedAt?: string;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeQueueStatus(value: unknown): string {
  return asText(value).toLowerCase();
}

function firstDefined(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function normalizeStepStatus(value: unknown): string {
  const status = asText(value).toLowerCase();
  if (!status) return 'unknown';
  return status;
}

function deriveQueueStatus(input: {
  batchStatus: string;
  queueStatuses: string[];
}): QueueStatusTone {
  const statuses = input.queueStatuses;
  if (
    statuses.includes('failed') ||
    statuses.includes('error') ||
    statuses.includes('cancelled') ||
    statuses.includes('dead_letter')
  ) {
    return 'failed';
  }
  if (
    statuses.length > 0 &&
    statuses.every((status) => status === 'passed' || status === 'completed' || status === 'skipped')
  ) {
    return 'completed';
  }
  if (statuses.includes('retry_wait')) return 'retry';
  if (statuses.includes('claimed')) return 'claimed';
  if (statuses.includes('running')) return 'running';
  if (statuses.includes('pending')) return 'queued';

  const batchStatus = input.batchStatus.toLowerCase();
  if (batchStatus === 'passed' || batchStatus === 'skipped' || batchStatus === 'completed') {
    return 'completed';
  }
  if (
    batchStatus === 'failed' ||
    batchStatus === 'error' ||
    batchStatus === 'cancelled' ||
    batchStatus === 'dead_letter'
  ) {
    return 'failed';
  }
  if (batchStatus === 'running') return 'running';
  if (batchStatus === 'pending' || batchStatus === 'queued') return 'queued';
  return 'unknown';
}

function looksLikeMissingColumnError(message: string, columnName: string): boolean {
  const text = message.toLowerCase();
  return text.includes('does not exist') && text.includes(`"${columnName.toLowerCase()}"`);
}

async function fetchQueueRows(
  supabaseServer: any,
  batchId: string
): Promise<{
  data: unknown[];
  warnings: string[];
  error?: string;
}> {
  const fullSelect = [
    'id',
    'batch_item_id',
    'queue_status',
    'attempt_count',
    'worker_name',
    'updated_at',
    'next_retry_at',
  ].join(', ');

  const baseSelect = [
    'id',
    'batch_item_id',
    'queue_status',
    'attempt_count',
    'updated_at',
    'next_retry_at',
  ].join(', ');

  const primaryResult = await supabaseServer
    .from('execution_queue_items')
    .select(fullSelect)
    .eq('batch_id', batchId)
    .order('updated_at', { ascending: false })
    .limit(30);

  if (!primaryResult?.error) {
    return {
      data: Array.isArray(primaryResult?.data) ? primaryResult.data : [],
      warnings: [],
    };
  }

  const primaryMessage = asText(primaryResult.error?.message);
  if (!looksLikeMissingColumnError(primaryMessage, 'worker_name')) {
    return {
      data: [],
      warnings: [],
      error: primaryMessage || 'unknown error',
    };
  }

  const fallbackResult = await supabaseServer
    .from('execution_queue_items')
    .select(baseSelect)
    .eq('batch_id', batchId)
    .order('updated_at', { ascending: false })
    .limit(30);

  if (fallbackResult?.error) {
    return {
      data: [],
      warnings: [],
      error: asText(fallbackResult.error?.message) || primaryMessage || 'unknown error',
    };
  }

  return {
    data: Array.isArray(fallbackResult?.data) ? fallbackResult.data : [],
    warnings: [
      'execution_queue_items.worker_name belum tersedia di schema aktif. Status queued tetap dimuat tanpa worker name.',
    ],
  };
}

function toStepFailureRows(rows: Array<Record<string, unknown>>): StepFailureRow[] {
  return rows
    .map((row): StepFailureRow | null => {
      const batchItemId = asText(firstDefined(row, ['batch_item_id', 'batchItemId']));
      if (!batchItemId) return null;

      const stepNo = asNumber(firstDefined(row, ['step_no', 'step_index', 'stepNo']));
      const stepName =
        asText(firstDefined(row, ['step_name', 'action_name', 'stepName'])) || `Step ${stepNo || '-'}`;

      const step: StepFailureRow = {
        batchItemId,
        stepNo,
        stepName,
        stepStatus: normalizeStepStatus(firstDefined(row, ['step_status', 'status', 'stepStatus'])),
        actionType:
          asText(firstDefined(row, ['action_type', 'action', 'actionType'])) || 'worker_stage',
        target: asText(firstDefined(row, ['target', 'selector', 'locator'])) || '-',
        actualResult: asText(firstDefined(row, ['actual_result', 'actualResult'])) || undefined,
        expectedResult: asText(firstDefined(row, ['expected_result', 'expectedResult'])) || undefined,
        errorMessage: asText(firstDefined(row, ['error_message', 'errorMessage'])) || undefined,
        startedAt: asText(firstDefined(row, ['started_at', 'startedAt'])) || undefined,
        finishedAt: asText(firstDefined(row, ['finished_at', 'finishedAt'])) || undefined,
      };
      return step;
    })
    .filter((row): row is StepFailureRow => Boolean(row))
    .sort((a, b) => a.stepNo - b.stepNo);
}

function deriveFailureDetail(input: {
  batchId: string;
  batchStatus: string;
  queueStatus: QueueStatusTone;
  queueItems: QueueItemSummary[];
  logs: LogSummaryRow[];
  stepRows: StepFailureRow[];
}): QueuedSmokeFailureDetail | undefined {
  const failedStep = input.stepRows.find((row) =>
    ['failed', 'error'].includes(row.stepStatus)
  );
  if (failedStep) {
    const message =
      failedStep.errorMessage ||
      failedStep.actualResult ||
      `Step berstatus ${failedStep.stepStatus}.`;
    return {
      source: 'step_result',
      severity: failedStep.stepStatus === 'error' ? 'error' : 'failed',
      title: `Gagal di langkah: ${failedStep.stepName}`,
      message,
      phase: failedStep.stepName,
      batchItemId: failedStep.batchItemId,
      stepNo: failedStep.stepNo || undefined,
      stepName: failedStep.stepName,
      actionType: failedStep.actionType,
      target: failedStep.target,
      actualResult: failedStep.actualResult,
      expectedResult: failedStep.expectedResult,
      updatedAt: failedStep.finishedAt || failedStep.startedAt,
    };
  }

  const failedLog = input.logs.find((log) => {
    const level = log.logLevel.toLowerCase();
    const message = log.message.toLowerCase();
    return (
      ['error', 'fatal', 'failed', 'warning'].includes(level) ||
      message.includes('failed') ||
      message.includes('error') ||
      message.includes('exception') ||
      message.includes('traceback') ||
      message.includes('assert')
    );
  });
  if (failedLog) {
    return {
      source: 'log',
      severity: failedLog.logLevel.toLowerCase() === 'warning' ? 'warning' : 'error',
      title: 'Gagal saat proses worker',
      message: failedLog.message,
      phase: failedLog.logLevel,
      createdAt: failedLog.createdAt,
    };
  }

  const failedQueueItem = input.queueItems.find((item) =>
    ['failed', 'error', 'cancelled', 'dead_letter'].includes(normalizeQueueStatus(item.queueStatus))
  );
  if (failedQueueItem) {
    return {
      source: 'queue_item',
      severity: 'failed',
      title: 'Gagal pada item antrean',
      message: `Queue item berstatus ${failedQueueItem.queueStatus} pada percobaan ${failedQueueItem.attemptCount}.`,
      batchItemId: failedQueueItem.batchItemId,
      queueItemId: failedQueueItem.queueItemId,
      workerName: failedQueueItem.workerName,
      updatedAt: failedQueueItem.updatedAt,
    };
  }

  if (input.queueStatus === 'failed' || input.batchStatus.toLowerCase().includes('fail')) {
    return {
      source: 'batch_status',
      severity: 'failed',
      title: 'Batch validasi selesai dengan kegagalan',
      message: `Batch ${input.batchId} berstatus ${input.batchStatus || 'failed'}.`,
    };
  }

  return undefined;
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('queued_smoke_status');
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const batchId = asText(body.batchId);
    if (!batchId) {
      return NextResponse.json(
        {
          success: false,
          error: 'batchId wajib diisi.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;

    const { data: batchRow, error: batchError } = await supabaseServer
      .from('execution_batches')
      .select(
        [
          'id',
          'batch_status',
          'requested_at',
          'started_at',
          'finished_at',
        ].join(', ')
      )
      .eq('id', batchId)
      .maybeSingle();

    if (batchError) {
      return NextResponse.json(
        {
          success: false,
          error: `Gagal membaca execution_batches: ${asText(batchError.message) || 'unknown error'}`,
        },
        { status: 500 }
      );
    }

    if (!batchRow) {
      return NextResponse.json(
        {
          success: false,
          error: 'Batch tidak ditemukan.',
        },
        { status: 404 }
      );
    }

    const queueFetch = await fetchQueueRows(supabaseServer, batchId);
    if (queueFetch.error) {
      return NextResponse.json(
        {
          success: false,
          error: `Gagal membaca execution_queue_items: ${queueFetch.error}`,
        },
        { status: 500 }
      );
    }

    const queueRows = Array.isArray(queueFetch.data)
      ? (queueFetch.data as Array<Record<string, unknown>>)
      : [];

    const queueItems = queueRows
      .map((row) => ({
          queueItemId: asText(row.id),
          batchItemId: asText(row.batch_item_id) || undefined,
          queueStatus: asText(row.queue_status) || 'unknown',
          attemptCount: asNumber(row.attempt_count),
          workerName: asText(row.worker_name) || undefined,
          updatedAt: asText(row.updated_at) || undefined,
          nextRetryAt: asText(row.next_retry_at) || undefined,
        }))
      .filter((item) => Boolean(item.queueItemId));

    const batchItemIds = Array.from(
      new Set(
        queueItems
          .map((item) => asText(item.batchItemId))
          .filter(Boolean)
      )
    );

    let logs: LogSummaryRow[] = [];
    let stepRowsForFailure: StepFailureRow[] = [];
    let stepSummary = {
      total: 0,
      passed: 0,
      failed: 0,
      error: 0,
      running: 0,
      pending: 0,
      skipped: 0,
    };

    if (batchItemIds.length > 0) {
      const { data: logRows } = await supabaseServer
        .from('execution_item_logs')
        .select('created_at, log_level, message')
        .in('batch_item_id', batchItemIds)
        .order('created_at', { ascending: false })
        .limit(80);

      logs = Array.isArray(logRows)
        ? logRows
            .map((row: Record<string, unknown>) => ({
              createdAt: asText(row.created_at),
              logLevel: asText(row.log_level) || 'info',
              message: asText(row.message),
            }))
            .filter((row) => Boolean(row.message))
        : [];

      const { data: stepRows } = await supabaseServer
        .from('execution_item_step_results')
        .select('*')
        .in('batch_item_id', batchItemIds)
        .limit(300);

      if (Array.isArray(stepRows)) {
        stepRowsForFailure = toStepFailureRows(stepRows as Array<Record<string, unknown>>);
        for (const row of stepRows as Array<Record<string, unknown>>) {
          const status = normalizeStepStatus(firstDefined(row, ['step_status', 'status']));
          stepSummary.total += 1;
          if (status === 'passed') stepSummary.passed += 1;
          else if (status === 'failed') stepSummary.failed += 1;
          else if (status === 'error') stepSummary.error += 1;
          else if (status === 'running') stepSummary.running += 1;
          else if (status === 'pending') stepSummary.pending += 1;
          else if (status === 'skipped') stepSummary.skipped += 1;
        }
      }
    }

    const batchStatus = asText((batchRow as Record<string, unknown>).batch_status) || 'unknown';
    const queueStatus = deriveQueueStatus({
      batchStatus,
      queueStatuses: queueItems.map((item) => normalizeQueueStatus(item.queueStatus)),
    });
    const failureDetail = deriveFailureDetail({
      batchId,
      batchStatus,
      queueStatus,
      queueItems,
      logs,
      stepRows: stepRowsForFailure,
    });

    console.info('POST /api/create-scenarios/ai/queued-smoke-status result', {
      batchId,
      batchStatus,
      queueStatus,
      queueItemCount: queueItems.length,
      logCount: logs.length,
      stepTotal: stepSummary.total,
      failureSource: failureDetail?.source,
    });

    return NextResponse.json({
      success: true,
      batchId: asText((batchRow as Record<string, unknown>).id) || batchId,
      batchStatus: asText((batchRow as Record<string, unknown>).batch_status) || 'unknown',
      queueStatus,
      requestedAt: asText((batchRow as Record<string, unknown>).requested_at) || undefined,
      startedAt: asText((batchRow as Record<string, unknown>).started_at) || undefined,
      finishedAt: asText((batchRow as Record<string, unknown>).finished_at) || undefined,
      detailUrl: `/execution-history/${encodeURIComponent(batchId)}`,
      queueItems,
      logSummary: {
        total: logs.length,
        recent: logs.slice(0, 8),
      },
      stepSummary,
      failureDetail,
      warnings: queueFetch.warnings,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/queued-smoke-status failed', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Gagal membaca status queued smoke test.',
      },
      { status: 500 }
    );
  }
}

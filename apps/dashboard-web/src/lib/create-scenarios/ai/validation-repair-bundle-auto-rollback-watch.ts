import type { AiFixRepairBundle } from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { syncAiFixRepairBundleValidationStatus } from '@/lib/create-scenarios/ai/validation-repair-bundle-validation';
import { listPendingAutoHealRepairBundlesDurable } from '@/lib/create-scenarios/ai/validation-repair-bundle-store';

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

type AutoRollbackWatchItem = {
  bundleId: string;
  workspaceCode: string;
  projectCode: string;
  validationBatchId?: string;
  status: 'checked' | 'skipped' | 'error';
  validationStatus?: string;
  bundleStatus?: string;
  autoRollbackTriggered?: boolean;
  autoRollbackError?: string;
  error?: string;
};

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function firstDefined(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function normalizeQueueStatus(value: unknown): string {
  return asText(value).toLowerCase();
}

function normalizeStepStatus(value: unknown): string {
  const status = asText(value).toLowerCase();
  return status || 'unknown';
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

function toStepFailureRows(rows: Array<Record<string, unknown>>): StepFailureRow[] {
  return rows
    .map((row): StepFailureRow | null => {
      const batchItemId = asText(firstDefined(row, ['batch_item_id', 'batchItemId']));
      if (!batchItemId) return null;

      const stepNo = asNumber(firstDefined(row, ['step_no', 'step_index', 'stepNo']));
      const stepName =
        asText(firstDefined(row, ['step_name', 'action_name', 'stepName'])) || `Step ${stepNo || '-'}`;

      return {
        batchItemId,
        stepNo,
        stepName,
        stepStatus: normalizeStepStatus(firstDefined(row, ['step_status', 'status', 'stepStatus'])),
        actionType: asText(firstDefined(row, ['action_type', 'action', 'actionType'])) || 'worker_stage',
        target: asText(firstDefined(row, ['target', 'selector', 'locator'])) || '-',
        actualResult: asText(firstDefined(row, ['actual_result', 'actualResult'])) || undefined,
        expectedResult: asText(firstDefined(row, ['expected_result', 'expectedResult'])) || undefined,
        errorMessage: asText(firstDefined(row, ['error_message', 'errorMessage'])) || undefined,
        startedAt: asText(firstDefined(row, ['started_at', 'startedAt'])) || undefined,
        finishedAt: asText(firstDefined(row, ['finished_at', 'finishedAt'])) || undefined,
      };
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
}) {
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

async function readQueuedValidationStatusPayload(input: {
  supabaseServer: any;
  batchId: string;
}): Promise<{ payload?: Record<string, unknown>; error?: string }> {
  const { data: batchRow, error: batchError } = await input.supabaseServer
    .from('execution_batches')
    .select(['id', 'batch_status', 'requested_at', 'started_at', 'finished_at'].join(', '))
    .eq('id', input.batchId)
    .maybeSingle();

  if (batchError) {
    return { error: `Gagal membaca execution_batches: ${asText(batchError.message) || 'unknown error'}` };
  }
  if (!batchRow) {
    return { error: 'Batch validasi tidak ditemukan.' };
  }

  const { data: queueRows, error: queueError } = await input.supabaseServer
    .from('execution_queue_items')
    .select(['id', 'batch_item_id', 'queue_status', 'attempt_count', 'updated_at', 'next_retry_at'].join(', '))
    .eq('batch_id', input.batchId)
    .order('updated_at', { ascending: false })
    .limit(30);

  if (queueError) {
    return { error: `Gagal membaca execution_queue_items: ${asText(queueError.message) || 'unknown error'}` };
  }

  const queueItems = (Array.isArray(queueRows) ? queueRows : [])
    .map((row: Record<string, unknown>) => ({
      queueItemId: asText(row.id),
      batchItemId: asText(row.batch_item_id) || undefined,
      queueStatus: asText(row.queue_status) || 'unknown',
      attemptCount: asNumber(row.attempt_count),
      updatedAt: asText(row.updated_at) || undefined,
      nextRetryAt: asText(row.next_retry_at) || undefined,
    }))
    .filter((item: QueueItemSummary) => Boolean(item.queueItemId));

  const batchItemIds = Array.from(
    new Set(
      queueItems
        .map((item) => asText(item.batchItemId))
        .filter(Boolean)
    )
  );

  let logs: LogSummaryRow[] = [];
  let stepRowsForFailure: StepFailureRow[] = [];
  const stepSummary = {
    total: 0,
    passed: 0,
    failed: 0,
    error: 0,
    running: 0,
    pending: 0,
    skipped: 0,
  };

  if (batchItemIds.length > 0) {
    const { data: logRows } = await input.supabaseServer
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
          .filter((row: LogSummaryRow) => Boolean(row.message))
      : [];

    const { data: stepRows } = await input.supabaseServer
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
    batchId: input.batchId,
    batchStatus,
    queueStatus,
    queueItems,
    logs,
    stepRows: stepRowsForFailure,
  });

  return {
    payload: {
      success: true,
      batchId: asText((batchRow as Record<string, unknown>).id) || input.batchId,
      batchStatus,
      queueStatus,
      requestedAt: asText((batchRow as Record<string, unknown>).requested_at) || undefined,
      startedAt: asText((batchRow as Record<string, unknown>).started_at) || undefined,
      finishedAt: asText((batchRow as Record<string, unknown>).finished_at) || undefined,
      detailUrl: `/execution-history/${encodeURIComponent(input.batchId)}`,
      queueItems,
      logSummary: {
        total: logs.length,
        recent: logs.slice(0, 8),
      },
      stepSummary,
      failureDetail,
      warnings: [],
    },
  };
}

function buildSkippedItem(bundle: AiFixRepairBundle, error: string): AutoRollbackWatchItem {
  return {
    bundleId: bundle.id,
    workspaceCode: bundle.workspaceCode,
    projectCode: bundle.projectCode,
    validationBatchId: bundle.validationBatchId,
    status: 'skipped',
    error,
  };
}

export async function runAiFixAutoRollbackWatch(input: {
  supabaseServer: any;
  actor?: string;
  limit?: number;
  workspaceCode?: string;
}): Promise<{
  checked: number;
  rolledBack: number;
  validationPassed: number;
  pending: number;
  errors: number;
  items: AutoRollbackWatchItem[];
}> {
  const actor = input.actor || 'ai-fix-auto-rollback-watch';
  const bundles = await listPendingAutoHealRepairBundlesDurable({
    limit: input.limit,
    workspaceCode: input.workspaceCode,
  });
  const items: AutoRollbackWatchItem[] = [];

  for (const bundle of bundles) {
    const batchId = asText(bundle.validationBatchId, 120);
    if (!batchId) {
      items.push(buildSkippedItem(bundle, 'validationBatchId tidak tersedia.'));
      continue;
    }

    try {
      const statusPayload = await readQueuedValidationStatusPayload({
        supabaseServer: input.supabaseServer,
        batchId,
      });
      if (!statusPayload.payload || statusPayload.payload.success === false) {
        items.push({
          ...buildSkippedItem(bundle, statusPayload.error || 'Status validasi belum bisa dibaca.'),
          status: 'error',
        });
        continue;
      }

      const synced = await syncAiFixRepairBundleValidationStatus({
        bundleId: bundle.id,
        workspaceCode: bundle.workspaceCode,
        actor,
        queuedStatusPayload: statusPayload.payload,
      });
      items.push({
        bundleId: bundle.id,
        workspaceCode: bundle.workspaceCode,
        projectCode: bundle.projectCode,
        validationBatchId: batchId,
        status: 'checked',
        validationStatus: synced.result.status,
        bundleStatus: synced.result.bundleStatus,
        autoRollbackTriggered: synced.result.autoRollback?.triggered === true,
        autoRollbackError: synced.result.autoRollback?.error,
      });
    } catch (error) {
      items.push({
        bundleId: bundle.id,
        workspaceCode: bundle.workspaceCode,
        projectCode: bundle.projectCode,
        validationBatchId: batchId,
        status: 'error',
        error: error instanceof Error ? error.message : 'Auto-rollback watcher gagal.',
      });
    }
  }

  return {
    checked: items.filter((item) => item.status === 'checked').length,
    rolledBack: items.filter((item) => item.autoRollbackTriggered).length,
    validationPassed: items.filter((item) => item.validationStatus === 'passed').length,
    pending: items.filter((item) =>
      item.validationStatus === 'pending' || item.validationStatus === 'running' || item.validationStatus === 'unknown'
    ).length,
    errors: items.filter((item) => item.status === 'error').length,
    items,
  };
}

/**
 * Shared validation and status formatter functions for Create Scenarios component
 * Extracted from create-scenarios-page.tsx
 */

import {
  formatCreateScenariosActionableError,
  type CreateScenariosErrorContext,
} from '@/components/create-scenarios/create-scenarios-error-action-copy';
import type {
  AiReviewProjectConfigActionResult,
  ApplyWriteSmokeTestResult,
  CreateScenariosGenerationHistoryRecord,
} from '@/features/create-scenarios/services/create-scenarios-service';

/**
 * Text extraction utility
 */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Get UI config for recommendation type
 */
export function getConfigRecommendationUi(type: AiReviewProjectConfigActionResult['recommendationType']) {
  if (type === 'project_patch_suggested' || type === 'project_config_suggested') {
    return {
      title: 'Saran perubahan file project',
      desc: 'Ada saran perubahan tingkat project. Sensitif: wajib review manual sebelum dipakai.',
      tone: 'project' as const,
    };
  }
  if (type === 'db_scope_recommendation_only') {
    return {
      title: 'Rekomendasi cakupan database saja',
      desc: 'Rekomendasi cakupan project/module/global hanya sebagai catatan, tanpa tombol simpan.',
      tone: 'db' as const,
    };
  }
  if (type === 'global_warning_only') {
    return {
      title: 'Peringatan global/shared saja',
      desc: 'Ada peringatan tingkat global/shared runtime. Tidak ada simpan otomatis pada langkah ini.',
      tone: 'global' as const,
    };
  }
  return {
    title: 'Tidak perlu perubahan konfigurasi',
    desc: 'Tidak ada perubahan konfigurasi yang perlu diterapkan sekarang.',
    tone: 'nochange' as const,
  };
}

/**
 * Format validation status label
 */
export function formatValidationStatusLabel(status?: ApplyWriteSmokeTestResult['status']) {
  if (!status) return 'belum dijalankan';
  if (status === 'passed') return 'lulus';
  if (status === 'failed') return 'gagal';
  if (status === 'timeout') return 'timeout';
  if (status === 'error') return 'error';
  return 'dilewati';
}

/**
 * Format history date
 */
export function formatHistoryDate(value: string): string {
  const text = value.trim();
  if (!text) return '-';
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  return parsed.toLocaleString('id-ID', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Format history smoke label
 */
export function formatHistorySmokeLabel(
  status: CreateScenariosGenerationHistoryRecord['smokeTestStatus']
): string {
  if (status === 'not_requested') return 'belum diminta';
  return status;
}

/**
 * Format history snapshot info
 */
export function formatHistorySnapshotInfo(snapshotIds: string[]): string {
  if (snapshotIds.length === 0) return 'tidak ada';
  if (snapshotIds.length === 1) {
    const one = snapshotIds[0] || '';
    return one.length > 14 ? `${one.slice(0, 14)}...` : one;
  }
  return `${snapshotIds.length} cadangan`;
}

/**
 * Format history targets
 */
export function formatHistoryTargets(item: CreateScenariosGenerationHistoryRecord): string {
  const targets = [item.targetPagePath, item.targetTestPath]
    .map((value) => (value || '').trim())
    .filter(Boolean);
  return targets.length > 0 ? targets.join(' | ') : '-';
}

/**
 * Extract execution batch ID from history
 */
export function extractHistoryExecutionBatchId(item: CreateScenariosGenerationHistoryRecord): string {
  const summary = item.summary && typeof item.summary === 'object' ? item.summary : {};
  const batchId =
    asText((summary as Record<string, unknown>).batchId) ||
    asText((summary as Record<string, unknown>).queuedSmokeBatchId);
  return batchId;
}

/**
 * Extract execution detail URL from history
 */
export function extractHistoryExecutionDetailUrl(item: CreateScenariosGenerationHistoryRecord): string {
  const summary = item.summary && typeof item.summary === 'object' ? item.summary : {};
  return asText((summary as Record<string, unknown>).executionDetailUrl);
}

/**
 * Format queued smoke queue label
 */
export function formatQueuedSmokeQueueLabel(status?: string): string {
  const text = asText(status).toLowerCase();
  if (text === 'queued') return 'menunggu antrean';
  if (text === 'claimed') return 'diambil worker';
  if (text === 'running') return 'berjalan';
  if (text === 'retry') return 'coba ulang';
  if (text === 'completed') return 'lulus';
  if (text === 'failed') return 'gagal';
  return 'tidak diketahui';
}

/**
 * Convert text to validation copy
 */
export function toValidationCopy(text: string, context: CreateScenariosErrorContext = 'generic'): string {
  const normalized = text
    .replace(/queued smoke test/gi, 'validasi lewat antrean')
    .replace(/smoke test/gi, 'validasi');
  return formatCreateScenariosActionableError(normalized, context);
}

/**
 * Map queued smoke queue status to tone
 */
export function mapQueuedSmokeQueueTone(status?: string): 'done' | 'failed' | 'pending' | 'running' | 'skipped' {
  const text = asText(status).toLowerCase();
  if (text === 'completed') return 'done';
  if (text === 'failed') return 'failed';
  if (text === 'running' || text === 'claimed') return 'running';
  if (text === 'retry' || text === 'queued') return 'pending';
  return 'skipped';
}

/**
 * Derive scenario validation status
 */
export function deriveScenarioValidationStatus(input: {
  lastValidationResult?: ApplyWriteSmokeTestResult | null;
  queuedSmokeStatusResult?: { queueStatus?: string; batchStatus?: string } | null;
  lastValidationSource?: string | null;
}): string {
  const localStatus = asText(input.lastValidationResult?.status).toLowerCase();
  if (localStatus) return localStatus;

  const queuedStatus = asText(
    input.queuedSmokeStatusResult?.queueStatus || input.queuedSmokeStatusResult?.batchStatus
  ).toLowerCase();
  if (!queuedStatus) {
    return input.lastValidationSource === 'queued_validation_run' ? 'queued' : 'not_run';
  }

  if (queuedStatus === 'completed') return 'passed';
  if (queuedStatus === 'failed') return 'failed';
  if (queuedStatus === 'queued' || queuedStatus === 'retry') return 'queued';
  if (queuedStatus === 'claimed' || queuedStatus === 'running') return 'running';
  return queuedStatus;
}

/**
 * Map history write status to CSS class name
 */
export function mapHistoryWriteStatusToClassName(
  status: CreateScenariosGenerationHistoryRecord['pageWriteStatus']
): string {
  if (status === 'written') return 'done';
  if (status === 'failed') return 'failed';
  if (status === 'skipped') return 'skipped';
  return 'pending';
}

/**
 * Map history smoke status to CSS class name
 */
export function mapHistorySmokeStatusToClassName(
  status: CreateScenariosGenerationHistoryRecord['smokeTestStatus']
): string {
  if (status === 'passed') return 'done';
  if (status === 'failed' || status === 'error' || status === 'timeout') return 'failed';
  if (status === 'skipped') return 'skipped';
  return 'pending';
}

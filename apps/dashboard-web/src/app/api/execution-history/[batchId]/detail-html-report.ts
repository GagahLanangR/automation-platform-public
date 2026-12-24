import type { ExecutionDetailResponse } from '@/features/execution-history/detail-types';
import {
  HTML_REPORT_FALLBACK_METADATA,
  pickLatestAvailableHtmlReport,
} from '@/app/api/execution-history/[batchId]/html-report-selection';

type AnyRow = Record<string, unknown>;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function toNullableText(value: unknown): string | null {
  const text = toText(value).trim();
  return text ? text : null;
}

function firstDefined(row: AnyRow, keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

export function extractHtmlReport(
  batchItems: AnyRow[],
  scenarioLookup: Record<string, AnyRow> = {}
): ExecutionDetailResponse['htmlReport'] {
  const selected = pickLatestAvailableHtmlReport(batchItems);
  if (!selected.available) {
    return {
      ...HTML_REPORT_FALLBACK_METADATA,
      generatedAt: null,
      selectedFromBatchItemId: null,
      selectedScenarioName: null,
    };
  }

  const selectedScenario = selected.selectedScenarioId
    ? scenarioLookup[selected.selectedScenarioId] || {}
    : {};

  return {
    available: true,
    storageBackend: selected.storageBackend,
    cleanupSchedule: selected.cleanupSchedule,
    retentionDays: selected.retentionDays,
    generatedAt: selected.generatedAt,
    selectedFromBatchItemId: selected.selectedFromBatchItemId,
    selectedScenarioName:
      toNullableText(firstDefined(selectedScenario, ['scenario_name', 'name', 'scenario_code', 'code'])) ||
      null,
  };
}

type AnyRow = Record<string, unknown>;

export const HTML_REPORT_FALLBACK_METADATA = {
  available: false,
  storageBackend: 'local_disk',
  cleanupSchedule: 'weekly',
  retentionDays: 7,
} as const;

export type HtmlReportSelection = {
  available: boolean;
  path: string | null;
  storageBackend: string;
  cleanupSchedule: string;
  retentionDays: number;
  marker: number;
  generatedAt: string | null;
  selectedFromBatchItemId: string | null;
  selectedScenarioId: string | null;
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function toNullableText(value: unknown): string | null {
  const text = toText(value).trim();
  return text.length > 0 ? text : null;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toEpochMillis(value: unknown): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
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

function toObject(value: unknown): AnyRow {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as AnyRow;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as AnyRow;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function pickLatestAvailableHtmlReport(batchItems: AnyRow[]): HtmlReportSelection {
  let selected: HtmlReportSelection | null = null;

  for (const row of batchItems) {
    const artifacts = toObject(firstDefined(row, ['artifacts']));
    const path = toNullableText(
      firstDefined(artifacts, ['html_report_object_key', 'html_report'])
    );

    if (!path) {
      continue;
    }

    const marker =
      toEpochMillis(firstDefined(row, ['finished_at', 'updated_at', 'created_at'])) ||
      0;
    const generatedAt =
      toNullableText(firstDefined(artifacts, ['html_report_generated_at'])) ||
      toNullableText(firstDefined(row, ['finished_at', 'updated_at', 'created_at']));

    const candidate: HtmlReportSelection = {
      available: true,
      path,
      storageBackend:
        toNullableText(firstDefined(artifacts, ['html_report_storage_backend'])) ||
        HTML_REPORT_FALLBACK_METADATA.storageBackend,
      cleanupSchedule:
        toNullableText(firstDefined(artifacts, ['html_report_cleanup_schedule'])) ||
        HTML_REPORT_FALLBACK_METADATA.cleanupSchedule,
      retentionDays:
        toNullableNumber(firstDefined(artifacts, ['html_report_retention_days'])) ||
        HTML_REPORT_FALLBACK_METADATA.retentionDays,
      marker,
      generatedAt,
      selectedFromBatchItemId:
        toNullableText(firstDefined(row, ['id', 'batch_item_id'])) || null,
      selectedScenarioId:
        toNullableText(firstDefined(row, ['scenario_id', 'test_scenario_id'])) || null,
    };

    // Prefer the latest batch item that actually has an HTML report artifact.
    // Rows without report metadata must never displace an older available report.
    if (!selected || candidate.marker > selected.marker) {
      selected = candidate;
    }
  }

  if (selected) {
    return selected;
  }

  return {
    ...HTML_REPORT_FALLBACK_METADATA,
    path: null,
    marker: 0,
    generatedAt: null,
    selectedFromBatchItemId: null,
    selectedScenarioId: null,
  };
}

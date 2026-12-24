import { describe, expect, it } from 'vitest';

import { pickLatestAvailableHtmlReport } from '@/app/api/execution-history/[batchId]/html-report-selection';

describe('pickLatestAvailableHtmlReport', () => {
  it('ignores newer batch items without html report and keeps the latest available one', () => {
    const selection = pickLatestAvailableHtmlReport([
      {
        id: 'item-available',
        scenario_id: 'scenario-1',
        finished_at: '2026-04-19T10:00:00Z',
        artifacts: {
          html_report: 'reports/html/report_available.html',
        },
      },
      {
        id: 'item-missing',
        scenario_id: 'scenario-2',
        finished_at: '2026-04-19T10:10:00Z',
        artifacts: {},
      },
    ] as Array<Record<string, unknown>>);

    expect(selection).toMatchObject({
      available: true,
      path: 'reports/html/report_available.html',
      selectedFromBatchItemId: 'item-available',
      selectedScenarioId: 'scenario-1',
      generatedAt: '2026-04-19T10:00:00Z',
    });
  });

  it('chooses the newest available html report deterministically by marker', () => {
    const selection = pickLatestAvailableHtmlReport([
      {
        id: 'item-old',
        finished_at: '2026-04-19T10:00:00Z',
        artifacts: {
          html_report: 'reports/html/report_old.html',
        },
      },
      {
        id: 'item-new',
        finished_at: '2026-04-19T10:15:00Z',
        artifacts: {
          html_report: 'reports/html/report_new.html',
          html_report_generated_at: '2026-04-19T10:16:00Z',
        },
      },
    ] as Array<Record<string, unknown>>);

    expect(selection).toMatchObject({
      available: true,
      path: 'reports/html/report_new.html',
      selectedFromBatchItemId: 'item-new',
      generatedAt: '2026-04-19T10:16:00Z',
    });
  });

  it('returns unavailable fallback when no html report exists in the batch', () => {
    const selection = pickLatestAvailableHtmlReport([
      {
        id: 'item-1',
        finished_at: '2026-04-19T10:00:00Z',
        artifacts: {},
      },
    ] as Array<Record<string, unknown>>);

    expect(selection).toEqual({
      available: false,
      path: null,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      marker: 0,
      generatedAt: null,
      selectedFromBatchItemId: null,
      selectedScenarioId: null,
    });
  });
});

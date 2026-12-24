import { describe, expect, it } from 'vitest';

import { buildApplyRouteHistoryPayload } from '@/app/api/create-scenarios/ai/_generation-history';

describe('buildApplyRouteHistoryPayload', () => {
  it('builds success payload for manual apply page draft', () => {
    const payload = buildApplyRouteHistoryPayload({
      kind: 'page',
      body: {
        projectCode: 'CRM',
        workflowMode: 'manual_fast_path',
        applyMode: 'single_apply',
        applyVariant: 'apply_page_draft',
        targetFilePath: 'pages/login.py',
      },
      result: {
        projectCode: 'CRM',
        filePath: 'pages/login.py',
        writeStatus: 'written',
        status: 'approved',
        hasChanges: true,
        changedLinesCount: 12,
        bytesWritten: 456,
        warnings: ['manual apply'],
        snapshot: { snapshotId: 'snap-1' },
        smokeTest: { status: 'skipped' },
      },
      requestedBy: 'admin-ui',
      defaultActionVariant: 'apply_ai_reviewed_page',
    });

    expect(payload).toBeTruthy();
    expect(payload?.projectCode).toBe('CRM');
    expect(payload?.workflowMode).toBe('manual_fast_path');
    expect(payload?.pageWriteStatus).toBe('written');
    expect(payload?.smokeTestStatus).toBe('skipped');
    expect(payload?.snapshotIds).toEqual(['snap-1']);
    expect(payload?.summary.actionVariant).toBe('apply_page_draft');
  });

  it('builds failed payload for reviewed test apply error', () => {
    const payload = buildApplyRouteHistoryPayload({
      kind: 'test',
      body: {
        projectCode: 'CRM',
        workflowMode: 'ai_assist_path',
        applyMode: 'single_apply',
        applyVariant: 'apply_ai_reviewed_test',
        targetFilePath: 'tests/test_login.py',
      },
      requestedBy: 'admin-ui',
      defaultActionVariant: 'apply_ai_reviewed_test',
      error: 'Syntax invalid',
    });

    expect(payload).toBeTruthy();
    expect(payload?.testWriteStatus).toBe('failed');
    expect(payload?.smokeTestStatus).toBe('not_requested');
    expect(payload?.targetTestPath).toBe('tests/test_login.py');
    expect(payload?.summary.outcome).toBe('failed');
  });

  it('returns null when project code missing', () => {
    const payload = buildApplyRouteHistoryPayload({
      kind: 'config',
      body: { applyMode: 'single_apply' },
      defaultActionVariant: 'apply_project_conftest_patch',
    });
    expect(payload).toBeNull();
  });
});

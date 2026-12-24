import { describe, expect, it, vi } from 'vitest';

import {
  applyAutoScenarioTestDraftAction,
  CreateScenariosApplyAutoScenarioTestDraftInputError,
} from '@/lib/create-scenarios/ai/actions/apply-auto-scenario-test-draft-action';
import type { AutoScenarioGenerationJobPublicState } from '@/lib/create-scenarios/ai/auto-scenario-job';

function createCodeJob(overrides: Partial<AutoScenarioGenerationJobPublicState> = {}): AutoScenarioGenerationJobPublicState {
  return {
    jobId: 'code-job-1',
    jobType: 'code',
    status: 'succeeded',
    step: 'completed',
    progress: 100,
    attemptCount: 1,
    maxAttempts: 3,
    result: {
      task: 'auto_scenario_code',
      schemaVersion: '1.0',
      status: 'ready',
      projectCode: 'CMS',
      caseType: 'positive',
      summary: 'Generated reporter draft test.',
      targetTestFilePath: 'tests/test_positive_draft_reporter.py',
      generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
      warnings: [],
      blockingReasons: [],
      validation: {
        isApplyable: true,
        blockingReasons: [],
        warnings: [],
        usedPageObjectMethods: [],
      },
      planFingerprint: 'plan-fingerprint',
      approvedPlanJobId: 'plan-job-1',
    },
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('apply auto scenario test draft action', () => {
  it('writes exact generated content from a succeeded ready code job', async () => {
    const applyWrite = vi.fn(async ({ projectCode, targetFilePath, content }) => ({
      writeStatus: 'written' as const,
      projectCode,
      filePath: targetFilePath,
      bytesWritten: Buffer.byteLength(content, 'utf-8'),
      operationId: 'op-1',
      wroteAt: '2026-01-01T00:00:00.000Z',
    }));
    const job = createCodeJob();

    const result = await applyAutoScenarioTestDraftAction(
      {
        projectCode: 'CMS',
        codeJobId: job.jobId,
        targetFilePath: 'tests/test_positive_draft_reporter.py',
        generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
        createSnapshotBeforeOverwrite: true,
      },
      job,
      {
        applyWriteWithTrustLayerFn: applyWrite as any,
      }
    );

    expect(result.action).toBe('apply_auto_scenario_test_draft');
    expect(result.filePath).toBe('tests/test_positive_draft_reporter.py');
    expect(result.status).toBe('applied');
    expect(applyWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CMS',
        targetFilePath: 'tests/test_positive_draft_reporter.py',
        content: 'def test_positive_draft_reporter(page):\n    assert page\n',
      }),
      undefined
    );
  });

  it('rejects content that no longer matches the code job result', async () => {
    await expect(
      applyAutoScenarioTestDraftAction(
        {
          projectCode: 'CMS',
          codeJobId: 'code-job-1',
          targetFilePath: 'tests/test_positive_draft_reporter.py',
          generatedContent: 'def test_changed():\n    assert True\n',
        },
        createCodeJob(),
        {
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyAutoScenarioTestDraftInputError);
  });

  it('rejects code jobs that have not succeeded', async () => {
    await expect(
      applyAutoScenarioTestDraftAction(
        {
          projectCode: 'CMS',
          codeJobId: 'code-job-1',
          targetFilePath: 'tests/test_positive_draft_reporter.py',
          generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
        },
        createCodeJob({ status: 'running' }),
        {
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyAutoScenarioTestDraftInputError);
  });

  it('rejects when the supplied job does not match the requested codeJobId', async () => {
    await expect(
      applyAutoScenarioTestDraftAction(
        {
          projectCode: 'CMS',
          codeJobId: 'different-code-job',
          targetFilePath: 'tests/test_positive_draft_reporter.py',
          generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
        },
        createCodeJob(),
        {
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyAutoScenarioTestDraftInputError);
  });
});

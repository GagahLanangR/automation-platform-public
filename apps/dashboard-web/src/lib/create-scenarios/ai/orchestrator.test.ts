import { describe, expect, it, vi } from 'vitest';

import {
  normalizeCreateScenariosAiFinalizationRequest,
  runCreateScenariosAiFinalization,
} from '@/lib/create-scenarios/ai/orchestrator';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';

function createDraft() {
  return generatePageDraft(
    normalizePageDraftInputFromUiState({
      project: { code: 'CRM', name: 'CRM' },
      selectedPage: 'pages/login.py',
      targetUrl: 'https://example.test/login',
      elements: [],
      actions: {},
      values: {},
      options: {},
      selectors: {},
    })
  );
}

function createPageReviewResult() {
  return {
    reviewTask: 'review_page',
    projectCode: 'CRM',
    draft: {
      className: 'LoginPage',
      suggestedFileName: 'login.py',
      filePath: 'pages/login.py',
      content: 'class LoginPage:\n    pass\n',
      metadata: {
        summary: { targetUrl: 'https://example.test/login' },
        stepSummary: {},
        importsSummary: {},
        locatorMethods: [],
      },
    },
    reviewed: {
      status: 'approved',
      content: 'class LoginPage:\n    pass\n',
      rewrittenContent: undefined,
      suggestedRelatedFiles: ['pages/login.py'],
      configRecommendations: [],
    },
    summary: 'ok',
    warnings: [],
    diff: { hasChanges: false, changedLinesCount: 0, compactSummary: { addedLines: 0, removedLines: 0, changedBlocks: [] } },
    blockingStatus: { isBlocked: false },
    syntax: { isValid: true, errorMessage: null },
    providerMeta: { attempts: 1, durationMs: 100 },
  } as any;
}

function createTestReviewResult() {
  return {
    reviewTask: 'review_test',
    projectCode: 'CRM',
    draft: {
      filePath: 'tests/test_login.py',
      content: 'def test_login(page):\n    assert True\n',
      metadata: {
        suggestedTestFilePath: 'tests/test_login.py',
        suggestedTestFileName: 'test_login.py',
        targetUrl: 'https://example.test/login',
      },
      reviewedPageFilePath: 'pages/login.py',
      reviewedPageClassName: 'LoginPage',
    },
    reviewed: {
      status: 'approved',
      content: 'def test_login(page):\n    assert True\n',
      rewrittenContent: undefined,
      suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py'],
      configRecommendations: [],
    },
    summary: 'ok',
    warnings: [],
    diff: { hasChanges: false, changedLinesCount: 0, compactSummary: { addedLines: 0, removedLines: 0, changedBlocks: [] } },
    blockingStatus: { isBlocked: false },
    syntax: { isValid: true, errorMessage: null },
    providerMeta: { attempts: 1, durationMs: 120 },
  } as any;
}

function createConfigReviewResult() {
  return {
    reviewTask: 'review_config',
    projectCode: 'CRM',
    recommendationType: 'no_change',
    targetFiles: {
      patchTargetFilePath: undefined,
      suggestedRelatedFiles: ['conftest.py'],
      allowedProjectPatchTargets: ['conftest.py'],
    },
    suggestedPatchPreview: null,
    summary: 'No config changes needed',
    warnings: [],
    dbBackedScopeNotes: {
      source: 'db',
      availableScopes: ['global', 'module', 'project'],
      resolutionPriority: ['project', 'module', 'global'],
      writeMode: 'recommendation_only',
      constraints: [],
      recommendationOnly: true,
      recommendations: [],
      globalWarnings: [],
    },
    reviewed: {
      status: 'approved',
      decision: 'no_change',
      configRecommendations: [],
    },
    blockingStatus: { isBlocked: false },
    providerMeta: { attempts: 1, durationMs: 80 },
  } as any;
}

function createConfigReviewBlockedResult() {
  return {
    ...createConfigReviewResult(),
    reviewed: {
      status: 'blocked',
      decision: 'global_warning_only',
      configRecommendations: [],
    },
    blockingStatus: {
      isBlocked: true,
      blockedReason: 'Global runtime owner approval is required.',
    },
  } as any;
}

function createLegacyDraftResult() {
  const draft = createDraft() as any;
  return {
    ...draft,
    generatedContent: undefined,
    content: draft.generatedContent || draft.content,
  };
}

describe('create scenarios ai orchestrator', () => {
  it('runs full preview pipeline successfully', async () => {
    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: createDraft(),
        mode: 'preview_only',
      },
      {
        runAiReviewPageActionFn: vi.fn(async () => createPageReviewResult()) as any,
        runAiReviewTestActionFn: vi.fn(async () => createTestReviewResult()) as any,
        runAiReviewProjectConfigActionFn: vi.fn(async () => createConfigReviewResult()) as any,
      }
    );

    expect(result.summary.overallStatus).toBe('success');
    expect(result.pagePhase.draftStatus).toBe('success');
    expect(result.pagePhase.reviewStatus).toBe('success');
    expect(result.pagePhase.status).toBe('success');
    expect(result.testPhase.draftStatus).toBe('success');
    expect(result.testPhase.reviewStatus).toBe('success');
    expect(result.testPhase.status).toBe('success');
    expect(result.configPhase.status).toBe('success');
    expect(result.summary.appliedActions).toEqual([]);
  });

  it('fails gracefully when page phase fails and skips downstream phases', async () => {
    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: createDraft(),
      },
      {
        runAiReviewPageActionFn: vi.fn(async () => {
          throw new Error('AI page review timeout');
        }) as any,
      }
    );

    expect(result.pagePhase.status).toBe('failed');
    expect(result.pagePhase.draftStatus).toBe('success');
    expect(result.pagePhase.reviewStatus).toBe('failed');
    expect(result.testPhase.status).toBe('skipped');
    expect(result.testPhase.draftStatus).toBe('skipped');
    expect(result.testPhase.reviewStatus).toBe('skipped');
    expect(result.configPhase.status).toBe('skipped');
    expect(result.blockingErrors.some((item) => item.includes('page_phase_failed'))).toBe(true);
  });

  it('supports selective apply without breaking pipeline when apply fails', async () => {
    const applyPageMock = vi.fn(async () => ({
      action: 'apply_reviewed_page',
      projectCode: 'CRM',
      filePath: 'pages/login.py',
      status: 'approved',
      summary: 'ok',
      warnings: [],
      hasChanges: false,
      changedLinesCount: 0,
      bytesWritten: 10,
    }));
    const applyTestMock = vi.fn(async () => {
      throw new Error('filesystem permission denied');
    });

    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: createDraft(),
        mode: 'selective_apply',
        apply: {
          reviewedPage: true,
          reviewedTest: true,
          createSnapshotBeforeOverwrite: true,
          runSmokeTestAfterWrite: true,
        },
      },
      {
        runAiReviewPageActionFn: vi.fn(async () => createPageReviewResult()) as any,
        runAiReviewTestActionFn: vi.fn(async () => createTestReviewResult()) as any,
        runAiReviewProjectConfigActionFn: vi.fn(async () => createConfigReviewResult()) as any,
        applyReviewedPageActionFn: applyPageMock as any,
        applyReviewedTestActionFn: applyTestMock as any,
      }
    );

    expect(result.pagePhase.applyStatus).toBe('applied');
    expect(result.testPhase.applyStatus).toBe('failed');
    expect(result.summary.overallStatus).toBe('partial');
    expect(result.warnings.some((item) => item.includes('test_apply_failed'))).toBe(true);
    expect(applyPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        createSnapshotBeforeOverwrite: true,
        runSmokeTestAfterWrite: true,
      })
    );
    expect(applyTestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        createSnapshotBeforeOverwrite: true,
        runSmokeTestAfterWrite: true,
      })
    );
  });

  it('keeps page+test successful when config review is blocked and degrades overall to partial', async () => {
    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: createDraft(),
        mode: 'preview_only',
      },
      {
        runAiReviewPageActionFn: vi.fn(async () => createPageReviewResult()) as any,
        runAiReviewTestActionFn: vi.fn(async () => createTestReviewResult()) as any,
        runAiReviewProjectConfigActionFn: vi.fn(async () => createConfigReviewBlockedResult()) as any,
      }
    );

    expect(result.pagePhase.status).toBe('success');
    expect(result.testPhase.status).toBe('success');
    expect(result.configPhase.status).toBe('blocked');
    expect(result.summary.overallStatus).toBe('partial');
    expect(result.blockingErrors.some((item) => item.includes('config_phase_blocked'))).toBe(true);
  });

  it('fails test phase when generated test draft syntax is invalid and skips config phase', async () => {
    const runTestReview = vi.fn(async () => createTestReviewResult());
    const runConfigReview = vi.fn(async () => createConfigReviewResult());

    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: createDraft(),
        mode: 'preview_only',
      },
      {
        runAiReviewPageActionFn: vi.fn(async () => createPageReviewResult()) as any,
        buildTestDraftFromPageResultFn: vi.fn(() => ({
          suggestedTestFilePath: 'tests/test_login.py',
          testFunctionName: 'test_login',
          generatedContent: 'def test_login(',
          metadata: {
            schemaVersion: '1.0',
            reviewedPageFilePath: 'pages/login.py',
            reviewedPageClassName: 'LoginPage',
            pageImportPath: 'projects.CRM.pages.login',
            suggestedTestFileName: 'test_login.py',
            suggestedTestFilePath: 'tests/test_login.py',
            testFunctionName: 'test_login',
            assertionStrategy: 'basic',
            targetUrl: 'https://example.test/login',
          },
        })) as any,
        validateTestDraftSyntaxFn: vi.fn(() => ({
          isValid: false,
          errorMessage: 'SyntaxError: invalid syntax (line 1)',
          details: {
            artifactType: 'test_draft',
            filename: 'tests/test_generated.py',
            parser: 'python_ast',
          },
        })) as any,
        runAiReviewTestActionFn: runTestReview as any,
        runAiReviewProjectConfigActionFn: runConfigReview as any,
      }
    );

    expect(result.testPhase.status).toBe('failed');
    expect(result.testPhase.draftStatus).toBe('failed');
    expect(result.testPhase.reviewStatus).toBe('skipped');
    expect(result.configPhase.status).toBe('skipped');
    expect(result.blockingErrors.some((item) => item.includes('test_draft_validation_failed'))).toBe(
      true
    );
    expect(runTestReview).not.toHaveBeenCalled();
    expect(runConfigReview).not.toHaveBeenCalled();
  });

  it('keeps compatibility with MVP legacy pageDraftResult that uses content field', async () => {
    const legacyDraftResult = createLegacyDraftResult();

    const pageReviewSpy = vi.fn(async (payload: { pageDraftResult: any }) => {
      expect(payload.pageDraftResult.generatedContent).toBeUndefined();
      expect(typeof payload.pageDraftResult.content).toBe('string');
      return createPageReviewResult();
    });

    const result = await runCreateScenariosAiFinalization(
      {
        projectCode: 'CRM',
        pageDraftResult: legacyDraftResult,
        mode: 'preview_only',
      },
      {
        runAiReviewPageActionFn: pageReviewSpy as any,
        runAiReviewTestActionFn: vi.fn(async () => createTestReviewResult()) as any,
        runAiReviewProjectConfigActionFn: vi.fn(async () => createConfigReviewResult()) as any,
      }
    );

    expect(result.summary.overallStatus).toBe('success');
    expect(pageReviewSpy).toHaveBeenCalledTimes(1);
  });

  it('normalizes legacy request payload and preserves pageDraftResult compatibility', () => {
    const normalized = normalizeCreateScenariosAiFinalizationRequest({
      projectCode: 'CRM',
      pageDraftResult: createLegacyDraftResult(),
      mode: 'preview_only',
    });

    expect(normalized.projectCode).toBe('CRM');
    expect(normalized.mode).toBe('preview_only');
    expect(normalized.pageDraftResult).toBeDefined();
  });
});

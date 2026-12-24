import { describe, expect, it } from 'vitest';

import type {
  AiFinalizeScenarioActionResult,
  AiReviewTestActionResult,
  GeneratedTestDraftResult,
} from '@/features/create-scenarios/services/create-scenarios-service.types';
import type { CollectTestReviewContextResult } from '@/lib/create-scenarios/ai/test-review-context';
import {
  resolveSynchronizedTestTargetPath,
  synchronizeCollectedTestReviewContextPath,
  synchronizeFinalizeScenarioTestContext,
  synchronizeGeneratedTestDraftResultPath,
  synchronizeReviewedTestResultPath,
} from '@/lib/create-scenarios/test-file-context-sync';

function createDraftResult(): GeneratedTestDraftResult {
  return {
    suggestedTestFilePath: 'tests/test_login.py',
    testFunctionName: 'test_login',
    generatedContent: 'def test_login(page):\n    assert page is not None\n',
    metadata: {
      schemaVersion: '1.0',
      reviewedPageFilePath: 'pages/login.py',
      reviewedPageClassName: 'LoginPage',
      pageImportPath: 'projects.CRM.pages.login',
      suggestedTestFileName: 'test_login.py',
      suggestedTestFilePath: 'tests/test_login.py',
      pytestTarget: 'projects/CRM/tests/test_login.py',
      testFunctionName: 'test_login',
      assertionStrategy: 'minimal',
      targetUrl: 'https://example.test/login',
    },
  };
}

function createReviewResult(): AiReviewTestActionResult {
  return {
    success: true,
    projectCode: 'CRM',
    targetFilePath: 'tests/test_login.py',
    targetTestFilePath: 'tests/test_login.py',
    status: 'needs_changes',
    summary: 'Looks good with minor cleanup.',
    warnings: [],
    draftCode: 'def test_login(page):\n    assert page is not None\n',
    reviewedCode: 'def test_login(page):\n    assert page is not None\n',
    reviewedRewrittenContent: 'def test_login(page):\n    assert page is not None\n',
    suggestedRelatedFiles: ['tests/test_login.py'],
    configRecommendations: [],
    changedBlocks: [],
  };
}

function createReviewContext(): CollectTestReviewContextResult {
  return {
    reviewTask: 'review_test',
    projectCode: 'CRM',
    targetTestFilePath: 'tests/test_login.py',
    reviewedPage: {
      filePath: 'pages/login.py',
      className: 'LoginPage',
      content: 'class LoginPage:\n    pass\n',
      truncated: false,
    },
    testDraft: {
      content: 'def test_login(page):\n    assert page is not None\n',
      truncated: false,
      metadata: {
        filePath: 'tests/test_login.py',
        fileName: 'test_login.py',
        testModuleName: 'test_login',
        suggestedPrimaryTestName: 'test_login',
        targetUrl: 'https://example.test/login',
      },
    },
    supportFiles: [],
    relevantTestExamples: [],
    configFiles: [],
    sizeBudget: {
      maxTotalCharacters: 36000,
      usedCharacters: 100,
      remainingCharacters: 35900,
      reviewedPageCharacters: 20,
      testDraftCharacters: 20,
      supportCharacters: 0,
      truncated: false,
    },
  };
}

function createFinalizeResult(): AiFinalizeScenarioActionResult {
  return {
    success: true,
    warnings: [],
    blockingErrors: [],
    testPhase: {
      status: 'success',
      draftStatus: 'success',
      reviewStatus: 'success',
      testDraftResult: {
        suggestedTestFilePath: 'tests/test_login.py',
        targetFilePath: 'tests/test_login.py',
        metadata: {
          suggestedTestFileName: 'test_login.py',
          suggestedTestFilePath: 'tests/test_login.py',
          pytestTarget: 'projects/CRM/tests/test_login.py',
        },
      },
      reviewResult: {
        targetFilePath: 'tests/test_login.py',
        targetTestFilePath: 'tests/test_login.py',
        draft: {
          filePath: 'tests/test_login.py',
        },
      },
    },
  };
}

describe('test-file-context-sync', () => {
  it('synchronizes draft path, suggested file path, and pytest target after rename', () => {
    const result = synchronizeGeneratedTestDraftResultPath({
      projectCode: 'CRM',
      draftResult: createDraftResult(),
      desiredTestName: 'smoke auth flow',
    });

    expect(result.renamed).toBe(true);
    expect(result.previousTargetTestFilePath).toBe('tests/test_login.py');
    expect(result.targetTestFilePath).toBe('tests/test_smoke_auth_flow.py');
    expect(result.suggestedTestFileName).toBe('test_smoke_auth_flow.py');
    expect(result.pytestTarget).toBe('projects/CRM/tests/test_smoke_auth_flow.py');
    expect(result.draftResult.suggestedTestFilePath).toBe('tests/test_smoke_auth_flow.py');
    expect(result.draftResult.metadata.suggestedTestFilePath).toBe(
      'tests/test_smoke_auth_flow.py'
    );
    expect(result.draftResult.metadata.suggestedTestFileName).toBe(
      'test_smoke_auth_flow.py'
    );
    expect(result.draftResult.metadata.pytestTarget).toBe(
      'projects/CRM/tests/test_smoke_auth_flow.py'
    );
  });

  it('synchronizes review result, collected context, and finalization context to new test path', () => {
    const targetTestFilePath = 'tests/test_login_renamed.py';
    const reviewResult = synchronizeReviewedTestResultPath({
      reviewResult: createReviewResult(),
      targetTestFilePath,
    });
    const reviewContext = synchronizeCollectedTestReviewContextPath({
      context: createReviewContext(),
      targetTestFilePath,
    });
    const finalizeResult = synchronizeFinalizeScenarioTestContext({
      finalizeReviewResult: createFinalizeResult(),
      targetTestFilePath,
      suggestedTestFileName: 'test_login_renamed.py',
      pytestTarget: 'projects/CRM/tests/test_login_renamed.py',
    });

    expect(reviewResult?.targetFilePath).toBe(targetTestFilePath);
    expect(reviewResult?.targetTestFilePath).toBe(targetTestFilePath);

    expect(reviewContext?.targetTestFilePath).toBe(targetTestFilePath);
    expect(reviewContext?.testDraft.metadata.filePath).toBe(targetTestFilePath);
    expect(reviewContext?.testDraft.metadata.fileName).toBe('test_login_renamed.py');
    expect(reviewContext?.testDraft.metadata.testModuleName).toBe('test_login_renamed');
    expect(reviewContext?.testDraft.metadata.suggestedPrimaryTestName).toBe(
      'test_login_renamed'
    );

    const syncedDraft = finalizeResult?.testPhase?.testDraftResult as Record<string, unknown>;
    const syncedDraftMetadata = syncedDraft.metadata as Record<string, unknown>;
    const syncedReview = finalizeResult?.testPhase?.reviewResult as Record<string, unknown>;
    const syncedReviewDraft = syncedReview.draft as Record<string, unknown>;

    expect(syncedDraft.suggestedTestFilePath).toBe(targetTestFilePath);
    expect(syncedDraft.targetFilePath).toBe(targetTestFilePath);
    expect(syncedDraftMetadata.suggestedTestFileName).toBe('test_login_renamed.py');
    expect(syncedDraftMetadata.suggestedTestFilePath).toBe(targetTestFilePath);
    expect(syncedDraftMetadata.pytestTarget).toBe(
      'projects/CRM/tests/test_login_renamed.py'
    );
    expect(syncedReview.targetFilePath).toBe(targetTestFilePath);
    expect(syncedReview.targetTestFilePath).toBe(targetTestFilePath);
    expect(syncedReviewDraft.filePath).toBe(targetTestFilePath);
  });

  it('resolves apply-reviewed-test target path from synchronized review context before falling back to draft path', () => {
    const draftResult = synchronizeGeneratedTestDraftResultPath({
      projectCode: 'CRM',
      draftResult: createDraftResult(),
      desiredTestName: 'login final renamed',
    }).draftResult;
    const reviewResult = synchronizeReviewedTestResultPath({
      reviewResult: createReviewResult(),
      targetTestFilePath: draftResult.suggestedTestFilePath,
    });

    expect(
      resolveSynchronizedTestTargetPath({
        draftResult,
        reviewResult,
        hasAiReviewedTest: true,
      })
    ).toBe('tests/test_login_final_renamed.py');

    expect(
      resolveSynchronizedTestTargetPath({
        draftResult,
        reviewResult: null,
        hasAiReviewedTest: false,
      })
    ).toBe('tests/test_login_final_renamed.py');
  });
});

import type {
  AiFinalizeScenarioActionResult,
  AiReviewTestActionResult,
  GeneratedTestDraftResult,
} from '@/features/create-scenarios/services/create-scenarios-service.types';
import type { CollectTestReviewContextResult } from '@/lib/create-scenarios/ai/test-review-context';
import {
  buildPytestTargetFromTestFilePath,
  resolveDesiredTestFilePath,
} from '@/lib/create-scenarios/test-file-paths';

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

function normalizeTestFileName(value: string): string {
  return value.replace(/\\/g, '/').split('/').pop() || value;
}

function stripPyExtension(value: string): string {
  return value.replace(/\.py$/i, '');
}

function buildSuggestedPrimaryTestName(fileName: string): string {
  const moduleName = stripPyExtension(fileName).replace(/[^a-zA-Z0-9_]+/g, '_');
  return moduleName.startsWith('test_') ? moduleName : `test_${moduleName}`;
}

export type SynchronizedTestDraftContext = {
  targetTestFilePath: string;
  suggestedTestFileName: string;
  pytestTarget: string;
  renamed: boolean;
  previousTargetTestFilePath: string;
  draftResult: GeneratedTestDraftResult;
};

export function synchronizeGeneratedTestDraftResultPath(input: {
  projectCode: string;
  draftResult: GeneratedTestDraftResult;
  desiredTestName?: string;
}): SynchronizedTestDraftContext {
  const previousTargetTestFilePath = normalizePath(
    input.draftResult.suggestedTestFilePath ||
      input.draftResult.metadata?.suggestedTestFilePath ||
      ''
  );
  const desiredName = (input.desiredTestName || '').trim();
  const resolved = desiredName
    ? resolveDesiredTestFilePath(desiredName)
    : {
        suggestedTestFilePath:
          previousTargetTestFilePath ||
          normalizePath(input.draftResult.metadata?.suggestedTestFilePath || ''),
        suggestedTestFileName:
          normalizeTestFileName(
            input.draftResult.metadata?.suggestedTestFileName ||
              previousTargetTestFilePath
          ) || 'test_generated.py',
      };

  const targetTestFilePath = normalizePath(
    resolved.suggestedTestFilePath || previousTargetTestFilePath
  );
  const suggestedTestFileName =
    normalizeTestFileName(resolved.suggestedTestFileName) || 'test_generated.py';
  const pytestTarget =
    buildPytestTargetFromTestFilePath(input.projectCode, targetTestFilePath) ||
    input.draftResult.metadata?.pytestTarget ||
    '';

  return {
    targetTestFilePath,
    suggestedTestFileName,
    pytestTarget,
    renamed:
      Boolean(previousTargetTestFilePath) &&
      previousTargetTestFilePath.toLowerCase() !== targetTestFilePath.toLowerCase(),
    previousTargetTestFilePath,
    draftResult: {
      ...input.draftResult,
      suggestedTestFilePath: targetTestFilePath,
      metadata: {
        ...input.draftResult.metadata,
        suggestedTestFileName,
        suggestedTestFilePath: targetTestFilePath,
        pytestTarget,
      },
    },
  };
}

export function synchronizeReviewedTestResultPath(input: {
  reviewResult: AiReviewTestActionResult | null;
  targetTestFilePath: string;
}): AiReviewTestActionResult | null {
  if (!input.reviewResult) return null;
  const targetTestFilePath = normalizePath(input.targetTestFilePath);
  if (!targetTestFilePath) return input.reviewResult;

  return {
    ...input.reviewResult,
    targetFilePath: targetTestFilePath,
    targetTestFilePath,
  };
}

export function resolveSynchronizedTestTargetPath(input: {
  draftResult: GeneratedTestDraftResult | null;
  reviewResult: AiReviewTestActionResult | null;
  hasAiReviewedTest: boolean;
}): string {
  const reviewedTarget = input.hasAiReviewedTest
    ? normalizePath(
        input.reviewResult?.targetTestFilePath || input.reviewResult?.targetFilePath || ''
      )
    : '';
  const draftTarget = normalizePath(input.draftResult?.suggestedTestFilePath || '');
  return reviewedTarget || draftTarget;
}

export function synchronizeCollectedTestReviewContextPath(input: {
  context: CollectTestReviewContextResult | null;
  targetTestFilePath: string;
}): CollectTestReviewContextResult | null {
  if (!input.context) return null;
  const targetTestFilePath = normalizePath(input.targetTestFilePath);
  if (!targetTestFilePath) return input.context;

  const fileName = normalizeTestFileName(targetTestFilePath);
  const testModuleName = stripPyExtension(fileName);

  return {
    ...input.context,
    targetTestFilePath,
    testDraft: {
      ...input.context.testDraft,
      metadata: {
        ...input.context.testDraft.metadata,
        filePath: targetTestFilePath,
        fileName,
        testModuleName,
        suggestedPrimaryTestName: buildSuggestedPrimaryTestName(fileName),
      },
    },
  };
}

export function synchronizeFinalizeScenarioTestContext(input: {
  finalizeReviewResult: AiFinalizeScenarioActionResult | null;
  targetTestFilePath: string;
  suggestedTestFileName: string;
  pytestTarget: string;
}): AiFinalizeScenarioActionResult | null {
  if (!input.finalizeReviewResult?.testPhase) return input.finalizeReviewResult;
  const targetTestFilePath = normalizePath(input.targetTestFilePath);
  if (!targetTestFilePath) return input.finalizeReviewResult;

  const testPhase = input.finalizeReviewResult.testPhase;
  const draftResult =
    testPhase.testDraftResult &&
    typeof testPhase.testDraftResult === 'object' &&
    !Array.isArray(testPhase.testDraftResult)
      ? { ...(testPhase.testDraftResult as Record<string, unknown>) }
      : null;
  const reviewResult =
    testPhase.reviewResult &&
    typeof testPhase.reviewResult === 'object' &&
    !Array.isArray(testPhase.reviewResult)
      ? { ...(testPhase.reviewResult as Record<string, unknown>) }
      : null;

  if (draftResult) {
    draftResult.suggestedTestFilePath = targetTestFilePath;
    if (typeof draftResult.filePath === 'string') draftResult.filePath = targetTestFilePath;
    if (typeof draftResult.targetFilePath === 'string') {
      draftResult.targetFilePath = targetTestFilePath;
    }
    const metadata =
      draftResult.metadata &&
      typeof draftResult.metadata === 'object' &&
      !Array.isArray(draftResult.metadata)
        ? { ...(draftResult.metadata as Record<string, unknown>) }
        : {};
    metadata.suggestedTestFileName = input.suggestedTestFileName;
    metadata.suggestedTestFilePath = targetTestFilePath;
    metadata.pytestTarget = input.pytestTarget;
    draftResult.metadata = metadata;
  }

  if (reviewResult) {
    if (typeof reviewResult.targetFilePath === 'string') {
      reviewResult.targetFilePath = targetTestFilePath;
    }
    if (typeof reviewResult.targetTestFilePath === 'string') {
      reviewResult.targetTestFilePath = targetTestFilePath;
    }
    const draft =
      reviewResult.draft &&
      typeof reviewResult.draft === 'object' &&
      !Array.isArray(reviewResult.draft)
        ? { ...(reviewResult.draft as Record<string, unknown>) }
        : null;
    if (draft) {
      draft.filePath = targetTestFilePath;
      reviewResult.draft = draft;
    }
  }

  return {
    ...input.finalizeReviewResult,
    testPhase: {
      ...testPhase,
      testDraftResult: draftResult ?? testPhase.testDraftResult,
      reviewResult: reviewResult ?? testPhase.reviewResult,
    },
  };
}

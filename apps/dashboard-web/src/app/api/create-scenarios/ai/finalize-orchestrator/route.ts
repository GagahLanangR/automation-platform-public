import { NextResponse } from 'next/server';

import {
  executeCreateScenariosAiFinalizationFromRequest,
  toCreateScenariosAiFinalizationHttpStatus,
  CreateScenariosAiFinalizationInputError,
} from '@/lib/create-scenarios/ai/orchestrator';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import {
  extractHistorySmokeStatusFromFinalizeResult,
  extractHistorySnapshotIdsFromFinalizeResult,
  recordGenerationHistorySafe,
  resolveGenerationHistoryApplyMode,
  resolveGenerationHistoryWorkflowMode,
  toWriteStatusFromApplyState,
} from '@/app/api/create-scenarios/ai/_generation-history';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (error instanceof CreateScenariosAiFinalizationInputError) {
    return error.message;
  }
  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('ai_finalization_orchestrator');
  }

  try {
    const body = await req.json();
    const result = await executeCreateScenariosAiFinalizationFromRequest(body);
    const bodyRow = body as Record<string, unknown>;
    const pageResult = result.pagePhase?.applyResult as Record<string, unknown> | undefined;
    const testResult = result.testPhase?.applyResult as Record<string, unknown> | undefined;
    await recordGenerationHistorySafe({
      projectCode: result.projectCode,
      targetPagePath:
        (typeof pageResult?.filePath === 'string' && pageResult.filePath.trim()) ||
        (typeof result.pagePhase?.pageDraftResult?.summary?.targetPagePath === 'string'
          ? result.pagePhase.pageDraftResult.summary.targetPagePath
          : '') ||
        (typeof bodyRow.pageIdentity === 'string' ? bodyRow.pageIdentity.trim() : '') ||
        (typeof bodyRow.targetPagePath === 'string' ? bodyRow.targetPagePath.trim() : '') ||
        null,
      targetTestPath:
        (typeof testResult?.filePath === 'string' && testResult.filePath.trim()) ||
        (typeof result.testPhase?.testDraftResult?.suggestedTestFilePath === 'string'
          ? result.testPhase.testDraftResult.suggestedTestFilePath
          : '') ||
        null,
      workflowMode: resolveGenerationHistoryWorkflowMode(bodyRow.workflowMode, 'ai_assist_path'),
      applyMode: resolveGenerationHistoryApplyMode(
        bodyRow.applyMode,
        result.mode === 'preview_only' ? 'preview_only' : 'orchestrator_selective_apply'
      ),
      pageWriteStatus: toWriteStatusFromApplyState(result.pagePhase?.applyStatus),
      testWriteStatus: toWriteStatusFromApplyState(result.testPhase?.applyStatus),
      configWriteStatus: toWriteStatusFromApplyState(result.configPhase?.applyStatus),
      smokeTestStatus: extractHistorySmokeStatusFromFinalizeResult(result),
      snapshotIds: extractHistorySnapshotIdsFromFinalizeResult(result),
      summary: {
        action: 'ai_finalization_orchestrator',
        orchestratorVersion: result.orchestratorVersion,
        overallStatus: result.summary.overallStatus,
        message: result.summary.message,
        appliedActions: result.summary.appliedActions,
        warningsCount: result.warnings.length,
        blockingErrorsCount: result.blockingErrors.length,
      },
      requestedBy: admin.authId || null,
      createdAt: result.finishedAt,
    });
    return NextResponse.json({
      success: true,
      action: 'ai_finalization_orchestrator',
      ...result,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/finalize-orchestrator failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'ai_finalization_orchestrator',
        error: toClientErrorMessage(error),
      },
      { status: toCreateScenariosAiFinalizationHttpStatus(error) }
    );
  }
}

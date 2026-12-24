import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  executeCreateScenariosAiFinalizationFromRequest,
  toCreateScenariosAiFinalizationHttpStatus,
  CreateScenariosAiFinalizationInputError,
} from '@/lib/create-scenarios/ai/orchestrator';
import { normalizeCreateScenariosAiFinalizationRequestBody } from '@/lib/create-scenarios/ai/finalization-request';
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

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  workflowMode?: unknown;
  applyMode?: unknown;
  pageIdentity?: unknown;
  targetPagePath?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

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
    return createCreateScenariosAiForbiddenResponse('ai_finalize_scenario');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const normalized = normalizeCreateScenariosAiFinalizationRequestBody(body);
    const result = await executeCreateScenariosAiFinalizationFromRequest(
      normalized.orchestratorInput
    );
    const pageResult = result.pagePhase?.applyResult as Record<string, unknown> | undefined;
    const testResult = result.testPhase?.applyResult as Record<string, unknown> | undefined;
    await recordGenerationHistorySafe({
      projectCode: result.projectCode,
      targetPagePath:
        asText(pageResult?.filePath) ||
        asText(result.pagePhase?.pageDraftResult?.summary?.targetPagePath) ||
        normalized.meta.pageIdentity ||
        null,
      targetTestPath:
        asText(testResult?.filePath) ||
        asText(result.testPhase?.testDraftResult?.suggestedTestFilePath) ||
        null,
      workflowMode: resolveGenerationHistoryWorkflowMode(body.workflowMode, 'ai_assist_path'),
      applyMode: resolveGenerationHistoryApplyMode(
        body.applyMode,
        result.mode === 'preview_only' ? 'preview_only' : 'orchestrator_selective_apply'
      ),
      pageWriteStatus: toWriteStatusFromApplyState(result.pagePhase?.applyStatus),
      testWriteStatus: toWriteStatusFromApplyState(result.testPhase?.applyStatus),
      configWriteStatus: toWriteStatusFromApplyState(result.configPhase?.applyStatus),
      smokeTestStatus: extractHistorySmokeStatusFromFinalizeResult(result),
      snapshotIds: extractHistorySnapshotIdsFromFinalizeResult(result),
      summary: {
        action: 'ai_finalize_scenario',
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
      action: 'ai_finalize_scenario',
      ...result,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'ai_finalize_scenario',
        error: toClientErrorMessage(error),
      },
      { status: toCreateScenariosAiFinalizationHttpStatus(error) }
    );
  }
}

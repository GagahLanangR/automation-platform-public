import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  saveScenarioToDatabase,
  type SaveScenarioToDbInput,
} from '@/lib/create-scenarios/scenario-save';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  scenarioName?: unknown;
  scenarioCode?: unknown;
  description?: unknown;
  workflowMode?: unknown;
  normalizedDraftInput?: unknown;
  pageDraftPayload?: unknown;
  pageDraftResult?: unknown;
  reviewedPageResult?: unknown;
  testDraftResult?: unknown;
  reviewedTestResult?: unknown;
  authoringContext?: unknown;
};

type RequestValidationResult =
  | { ok: true }
  | { ok: false; status: number; errorCode: string; error: string };

function toPublicErrorCode(detailCode: string): string {
  const normalized = detailCode.trim().toUpperCase();
  if (!normalized) return 'CS_SAVE_FAILED';

  if (normalized.includes('PROJECT_WORKSPACE_FORBIDDEN')) {
    return 'CS_PROJECT_WORKSPACE_FORBIDDEN';
  }
  if (normalized.includes('PROJECT_NOT_FOUND')) {
    return 'CS_PROJECT_NOT_FOUND';
  }
  if (normalized.includes('WORKSPACE_CONTEXT_REQUIRED')) {
    return 'CS_WORKSPACE_CONTEXT_REQUIRED';
  }

  if (normalized.includes('PAYLOAD') && normalized.includes('MISSING')) {
    return 'CS_PAYLOAD_MISSING';
  }
  if (
    normalized.includes('PAYLOAD') ||
    normalized.includes('DATA_ROWS') ||
    normalized.includes('SECTION_MISMATCH') ||
    normalized.includes('PLACEHOLDER')
  ) {
    return 'CS_PAYLOAD_INVALID';
  }
  if (normalized.includes('SCENARIO_NOT_READY') || normalized.includes('SCENARIO_DEFINITION')) {
    return 'CS_SCENARIO_NOT_READY';
  }
  if (normalized.includes('PYTEST_TARGET')) {
    return 'CS_PYTEST_TARGET_MISSING';
  }
  if (
    normalized.includes('PROJECT_CODE_REQUIRED') ||
    normalized.includes('SCENARIO_NAME_REQUIRED') ||
    normalized.includes('REQ_PARSE')
  ) {
    return normalized;
  }

  return 'CS_SAVE_FAILED';
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function isBlankLike(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

function hasNonEmptyRow(rows: unknown[]): boolean {
  const normalizedRows = rows.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null && !Array.isArray(row)
  );
  if (normalizedRows.length === 0) return false;
  return normalizedRows.some((row) =>
    Object.values(row).some((value) => !isBlankLike(value))
  );
}

function readValidationCount(summary: Record<string, unknown> | undefined, key: string): number | null {
  const direct = asNumber(summary?.[key]);
  if (direct !== null) return direct;
  const stepSummary = asObject(summary?.stepSummary);
  return asNumber(stepSummary?.[key]);
}

function validateAutoScenarioSaveGate(
  authoringContext: Record<string, unknown> | undefined
): RequestValidationResult {
  const source = asText(authoringContext?.source);
  if (source !== 'auto_scenario_generator') return { ok: true };

  const validationSummary = asObject(authoringContext?.validationSummary);
  if (!validationSummary) {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_MISSING',
      error:
        'Auto Scenario belum bisa disimpan: jalankan validasi test draft sampai berhasil terlebih dahulu.',
    };
  }

  const status = asText(validationSummary.status).toLowerCase();
  const validationSource = asText(validationSummary.source);
  const queueStatus = asText(validationSummary.queueStatus).toLowerCase();
  const passed = readValidationCount(validationSummary, 'passed');
  const failed = readValidationCount(validationSummary, 'failed');
  const errorCount = readValidationCount(validationSummary, 'error');
  const skipped = readValidationCount(validationSummary, 'skipped');
  const pending = readValidationCount(validationSummary, 'pending');
  const running = readValidationCount(validationSummary, 'running');

  if (validationSource === 'queued_validation_run' && queueStatus && queueStatus !== 'completed') {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_INCOMPLETE',
      error:
        'Auto Scenario belum bisa disimpan: validasi lewat queue belum selesai.',
    };
  }

  if (status !== 'passed') {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_NOT_PASSED',
      error:
        'Auto Scenario belum bisa disimpan: hasil validasi belum berhasil.',
    };
  }

  if ((skipped ?? 0) > 0) {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_SKIPPED',
      error:
        'Auto Scenario belum bisa disimpan: test masih dilewati/skipped. Periksa URL project atau data test lalu jalankan validasi ulang.',
    };
  }

  if ((failed ?? 0) > 0 || (errorCount ?? 0) > 0 || (pending ?? 0) > 0 || (running ?? 0) > 0) {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_HAS_ISSUES',
      error:
        'Auto Scenario belum bisa disimpan: validasi masih memiliki gagal, error, menunggu, atau running.',
    };
  }

  if (passed !== null && passed <= 0) {
    return {
      ok: false,
      status: 422,
      errorCode: 'CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_NO_PASS',
      error:
        'Auto Scenario belum bisa disimpan: belum ada langkah test yang benar-benar berhasil.',
    };
  }

  return { ok: true };
}

function normalizeBody(
  raw: unknown,
  actor: string,
  workspaceCode: string
): SaveScenarioToDbInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Request body harus object.');
  }
  const body = raw as RequestBody;
  return {
    projectCode: asText(body.projectCode),
    scenarioName: asText(body.scenarioName),
    scenarioCode: asText(body.scenarioCode) || undefined,
    description: asText(body.description) || undefined,
    workflowMode: asText(body.workflowMode) || undefined,
    normalizedDraftInput: body.normalizedDraftInput,
    pageDraftPayload: body.pageDraftPayload,
    pageDraftResult: body.pageDraftResult,
    reviewedPageResult: body.reviewedPageResult,
    testDraftResult: body.testDraftResult,
    reviewedTestResult: body.reviewedTestResult,
    authoringContext: asObject(body.authoringContext),
    requestedBy: actor || 'admin-ui',
    workspaceCode,
  };
}

function validateSaveRequest(input: SaveScenarioToDbInput): RequestValidationResult {
  if (!asText(input.projectCode)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'CS_REQ_PROJECT_CODE_REQUIRED',
      error: 'projectCode wajib diisi.',
    };
  }

  if (!asText(input.scenarioName)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'CS_REQ_SCENARIO_NAME_REQUIRED',
      error: 'scenarioName wajib diisi.',
    };
  }

  const autoScenarioGate = validateAutoScenarioSaveGate(input.authoringContext);
  if (!autoScenarioGate.ok) return autoScenarioGate;

  const inputMode = resolveInputMode(asText(input.projectCode));
  if (inputMode === 'payload_native') {
    const context = asObject(input.authoringContext);
    const payloadSource = asText(context?.payloadSource).toLowerCase();
    const builtPayload = asObject(context?.builtPayload);
    if (!builtPayload) {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_BUILDPAYLOAD_MISSING',
        error: 'Request save payload_native belum siap: builtPayload wajib tersedia.',
      };
    }

    const builtInputMode = asText(builtPayload.input_mode).toLowerCase();
    if (builtInputMode !== 'payload_native') {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_INPUT_MODE_INVALID',
        error: "Request save payload_native tidak valid: builtPayload.input_mode harus 'payload_native'.",
      };
    }

    if (payloadSource === 'placeholder' || builtPayload.__payload_native_placeholder === true) {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_PLACEHOLDER_FORBIDDEN',
        error: 'Request save payload_native ditolak: payload masih placeholder.',
      };
    }

    const dataRows = builtPayload.data_rows;
    if (!Array.isArray(dataRows) || dataRows.length === 0) {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_DATA_ROWS_EMPTY',
        error:
          'Request save payload_native belum siap: builtPayload.data_rows harus berisi minimal 1 row.',
      };
    }

    const hasInvalidRowType = dataRows.some(
      (row) => typeof row !== 'object' || row === null || Array.isArray(row)
    );
    if (hasInvalidRowType) {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_DATA_ROWS_TYPE_INVALID',
        error: 'Request save payload_native tidak valid: setiap item data_rows harus object.',
      };
    }

    if (!hasNonEmptyRow(dataRows)) {
      return {
        ok: false,
        status: 422,
        errorCode: 'CS_REQ_PAYLOAD_NATIVE_DATA_ROWS_EFFECTIVELY_EMPTY',
        error: 'Request save payload_native belum siap: data_rows ada tetapi semua field kosong.',
      };
    }
  }

  return { ok: true };
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('save_test_scenario');
  }

  try {
    const body = await req.json();
    const normalizedInput = normalizeBody(body, admin.authId, admin.workspaceCode);
    const validation = validateSaveRequest(normalizedInput);
    if (!validation.ok) {
      const publicErrorCode = toPublicErrorCode(validation.errorCode);
      console.warn('save_test_scenario.request_invalid', {
        errorCode: validation.errorCode,
        publicErrorCode,
        projectCode: normalizedInput.projectCode,
        requestedBy: normalizedInput.requestedBy,
      });
      return NextResponse.json(
        {
          success: false,
          action: 'save_test_scenario',
          errorCode: publicErrorCode,
          detailCode: validation.errorCode,
          error: validation.error,
        },
        { status: validation.status }
      );
    }

    const result = await saveScenarioToDatabase(normalizedInput);

    if (!result.success) {
      const detailCode = result.errorCode || 'CS_SAVE_FAILED';
      const publicErrorCode = toPublicErrorCode(detailCode);
      console.warn('save_test_scenario.persist_failed', {
        errorCode: detailCode,
        publicErrorCode,
        projectCode: normalizedInput.projectCode,
        requestedBy: normalizedInput.requestedBy,
        saveReady: result.saveReady,
        blockingReasons: result.blockingReasons,
      });
      return NextResponse.json({
        success: false,
        action: 'save_test_scenario',
        errorCode: publicErrorCode,
        detailCode,
        error: result.error || 'Save scenario gagal.',
        saveReady: result.saveReady,
        blockingReasons: result.blockingReasons,
        warnings: result.warnings,
        foundation: result.foundation,
      });
    }

    return NextResponse.json({
      action: 'save_test_scenario',
      ...result,
    });
  } catch (error) {
    const detailCode = 'CS_REQ_PARSE_FAILED';
    const publicErrorCode = toPublicErrorCode(detailCode);
    console.error('save_test_scenario.unhandled_error', {
      errorCode: detailCode,
      publicErrorCode,
      message: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      {
        success: false,
        action: 'save_test_scenario',
        errorCode: publicErrorCode,
        detailCode,
        error: error instanceof Error ? error.message : 'Save scenario gagal.',
      },
      { status: 400 }
    );
  }
}

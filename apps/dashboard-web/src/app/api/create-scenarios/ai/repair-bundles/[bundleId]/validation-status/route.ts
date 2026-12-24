import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { POST as readQueuedSmokeStatus } from '@/app/api/create-scenarios/ai/queued-smoke-status/route';
import { RepairBundleOperationError } from '@/lib/create-scenarios/ai/validation-repair-bundle-operations';
import { syncAiFixRepairBundleValidationStatus } from '@/lib/create-scenarios/ai/validation-repair-bundle-validation';
import { getAiFixRepairBundleDurable } from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { maskSecretsDeep } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    bundleId?: string;
  }>;
};

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

async function readBundleQueuedStatus(req: Request, batchId: string): Promise<{
  response: Response;
  payload: Record<string, unknown>;
}> {
  const headers = new Headers(req.headers);
  headers.set('content-type', 'application/json');
  const response = await readQueuedSmokeStatus(
    new Request(req.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ batchId }),
    })
  );
  const payload = (await response.json()) as Record<string, unknown>;
  return { response, payload };
}

export async function GET(req: Request, context: RouteContext) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundle_validation_status');
  }

  try {
    const params = await context.params;
    const bundleId = asText(params.bundleId, 120);
    if (!bundleId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_validation_status',
          error: 'bundleId wajib diisi.',
          code: 'AI_FIX_REPAIR_BUNDLE_ID_REQUIRED',
        },
        { status: 400 }
      );
    }

    const bundle = await getAiFixRepairBundleDurable(bundleId, {
      workspaceCode: admin.workspaceCode,
    });
    if (!bundle || bundle.workspaceCode !== admin.workspaceCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_validation_status',
          error: 'Repair bundle tidak ditemukan.',
          code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    const batchId = asText(bundle.validationBatchId, 120);
    if (!batchId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_validation_status',
          error: 'Repair bundle belum punya validation batch. Jalankan rerun validation dulu.',
          code: 'AI_FIX_REPAIR_VALIDATION_BATCH_MISSING',
          bundle,
        },
        { status: 409 }
      );
    }

    const queuedStatus = await readBundleQueuedStatus(req, batchId);
    if (!queuedStatus.response.ok || queuedStatus.payload.success === false) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_validation_status',
          error:
            asText(queuedStatus.payload.error) ||
            'Status queued validation repair bundle belum bisa dimuat.',
          bundle,
        },
        { status: queuedStatus.response.status || 500 }
      );
    }

    const synced = await syncAiFixRepairBundleValidationStatus({
      bundleId: bundle.id,
      workspaceCode: admin.workspaceCode,
      actor: admin.authId || 'admin-ui',
      queuedStatusPayload: queuedStatus.payload,
    });

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_validation_status',
      ...synced.result,
      bundle: synced.bundle,
      queuedSmokeStatus: synced.queuedSmokeStatus,
      warnings: queuedStatus.payload.warnings || [],
    });
  } catch (error) {
    if (error instanceof RepairBundleOperationError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_validation_status',
          error: error.message,
          code: error.code,
          ...error.payload,
        },
        { status: error.status }
      );
    }

    console.error(
      'GET /api/create-scenarios/ai/repair-bundles/[bundleId]/validation-status failed',
      maskSecretsDeep(error)
    );
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_validation_status',
        error: error instanceof Error ? error.message : 'Failed to load repair bundle validation status.',
        code: 'AI_FIX_REPAIR_VALIDATION_STATUS_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}

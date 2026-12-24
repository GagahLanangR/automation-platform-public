import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import {
  getLatestAiFixRepairBundle,
  RepairBundleOperationError,
  rollbackAiFixRepairBundleSnapshots,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-operations';
import { getAiFixRepairBundleDurable } from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { enforceBrowserMutationProtection, maskSecretsDeep } from '@/lib/security/mutation-guards';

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

function isRollbackEnabled(): boolean {
  return asText(process.env.AI_FIX_MULTI_FILE_APPLY, 20).toLowerCase() !== 'false';
}

export async function POST(req: Request, context: RouteContext) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundle_rollback');
  }

  try {
    if (!isRollbackEnabled()) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rollback',
          error: 'AI Fix multi-file rollback sedang dinonaktifkan.',
          code: 'AI_FIX_REPAIR_ROLLBACK_DISABLED',
        },
        { status: 423 }
      );
    }

    const params = await context.params;
    const bundleId = asText(params.bundleId, 120);
    if (!bundleId) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rollback',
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
          action: 'repair_bundle_rollback',
          error: 'Repair bundle tidak ditemukan.',
          code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    const result = await rollbackAiFixRepairBundleSnapshots({
      bundle,
      actor: admin.authId || 'admin-ui',
    });

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_rollback',
      ...result,
      bundle: await getLatestAiFixRepairBundle(bundle.id),
      warnings: [],
    });
  } catch (error) {
    if (error instanceof RepairBundleOperationError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_rollback',
          error: error.message,
          code: error.code,
          ...error.payload,
        },
        { status: error.status }
      );
    }

    console.error('POST /api/create-scenarios/ai/repair-bundles/[bundleId]/rollback failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_rollback',
        error: error instanceof Error ? error.message : 'Failed to rollback repair bundle.',
        code: 'AI_FIX_REPAIR_ROLLBACK_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}

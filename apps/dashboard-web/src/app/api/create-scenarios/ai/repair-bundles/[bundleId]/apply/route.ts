import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { recordCreateScenariosApplyActionAudit } from '@/lib/create-scenarios/ai/apply-action-audit';
import type { AiFixRepairBundle } from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  applyAiFixRepairBundlePatches,
  RepairBundleOperationError,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-operations';
import { getAiFixRepairBundleDurable } from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { CreateScenariosProjectWorkspaceError } from '@/lib/create-scenarios/project-workspace';
import { enforceBrowserMutationProtection, maskSecretsDeep } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    bundleId?: string;
  }>;
};

type RequestBody = {
  selectedFilePaths?: unknown;
};

type ApplyFailurePayload = {
  success: false;
  action: 'repair_bundle_apply';
  error: string;
  code?: string;
  bundleStatus?: AiFixRepairBundle['status'];
  appliedFiles?: string[];
  snapshotIds?: string[];
  rollbackGuidance?: unknown[];
  rolledBackFiles?: string[];
  rollbackErrors?: string[];
};

function asText(value: unknown, limit = 2_000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function isApplyEnabled(): boolean {
  return asText(process.env.AI_FIX_MULTI_FILE_APPLY, 20).toLowerCase() !== 'false';
}

function safeNormalizePath(value: unknown): string {
  const text = asText(value, 260);
  if (!text) return '';
  try {
    return normalizeProjectRelativePath(text);
  } catch {
    return '';
  }
}

function parseSelectedFilePaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const selected: string[] = [];
  for (const item of value) {
    const normalized = safeNormalizePath(item);
    const key = normalized.toLowerCase();
    if (!normalized || seen.has(key)) continue;
    seen.add(key);
    selected.push(normalized);
  }
  return selected.slice(0, 8);
}

export async function POST(req: Request, context: RouteContext) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundle_apply');
  }

  try {
    if (!isApplyEnabled()) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_apply',
          error: 'AI Fix multi-file apply sedang dinonaktifkan.',
          code: 'AI_FIX_REPAIR_APPLY_DISABLED',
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
          action: 'repair_bundle_apply',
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
          action: 'repair_bundle_apply',
          error: 'Repair bundle tidak ditemukan.',
          code: 'AI_FIX_REPAIR_BUNDLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    const body = (await req.json()) as RequestBody;
    const result = await applyAiFixRepairBundlePatches({
      bundle,
      selectedFilePaths: parseSelectedFilePaths(body.selectedFilePaths),
      actor: admin.authId || 'admin-ui',
    });

    for (const filePath of result.appliedFiles) {
      await recordCreateScenariosApplyActionAudit({
        actor: admin.authId || 'admin-ui',
        projectCode: result.projectCode,
        action: 'apply_ai_fix_repair_bundle',
        filePath,
        timestamp: new Date().toISOString(),
        summary: `AI Fix repair bundle applied: ${bundleId}`,
      });
    }

    return NextResponse.json({
      success: true,
      action: 'repair_bundle_apply',
      ...result,
      bundle: await getAiFixRepairBundleDurable(bundleId, {
        workspaceCode: admin.workspaceCode,
      }),
    });
  } catch (error) {
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_apply',
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    if (error instanceof RepairBundleOperationError) {
      return NextResponse.json(
        {
          success: false,
          action: 'repair_bundle_apply',
          error: error.message,
          code: error.code,
          ...error.payload,
        } satisfies ApplyFailurePayload,
        { status: error.status }
      );
    }

    console.error('POST /api/create-scenarios/ai/repair-bundles/[bundleId]/apply failed', maskSecretsDeep(error));

    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_apply',
        error: error instanceof Error ? error.message : 'Failed to apply repair bundle.',
        code: 'AI_FIX_REPAIR_APPLY_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { getAiFixRepairBundleDurable } from '@/lib/create-scenarios/ai/validation-repair-bundle-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    bundleId?: string;
  }>;
};

export async function GET(req: Request, context: RouteContext) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('repair_bundle_get');
  }

  const params = await context.params;
  const bundleId = typeof params.bundleId === 'string' ? params.bundleId.trim() : '';
  if (!bundleId) {
    return NextResponse.json(
      {
        success: false,
        action: 'repair_bundle_get',
        error: 'bundleId wajib diisi.',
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
        action: 'repair_bundle_get',
        error: 'Repair bundle tidak ditemukan.',
      },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    action: 'repair_bundle_get',
    bundle,
    warnings: [],
  });
}

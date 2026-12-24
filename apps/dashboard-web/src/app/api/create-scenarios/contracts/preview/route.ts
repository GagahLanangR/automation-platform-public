import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { resolveActiveContract } from '@/lib/create-scenarios/data-contract/contract-resolver';
import { buildPayloadFromContract } from '@/lib/create-scenarios/data-contract/payload-builder';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

export async function GET(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('preview_contract');
  }

  try {
    const url = new URL(req.url);
    const projectCode = asText(url.searchParams.get('projectCode'));
    if (!projectCode) {
      return NextResponse.json(
        {
          found: false,
          reason: 'projectCode is required',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const result = await resolveActiveContract(projectCode, supabaseServer);
    if (!result.found || !result.contract) {
      return NextResponse.json(
        {
          found: false,
          reason: result.reason,
        },
        { status: 404 }
      );
    }

    const builtPayload = buildPayloadFromContract(result.contract);
    return NextResponse.json({
      found: true,
      projectCode,
      contractVersionId: result.contract.version_id,
      contractVersionNo: result.contract.version_no,
      builtPayload,
      schema: result.contract.schema,
    });
  } catch (error) {
    return NextResponse.json(
      {
        found: false,
        reason: error instanceof Error ? error.message : 'Failed to preview contract.',
      },
      { status: 400 }
    );
  }
}

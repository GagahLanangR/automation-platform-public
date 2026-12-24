import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { listRecentGenerationHistory } from '@/lib/create-scenarios/generation-history';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  limit?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 12;
  const n = Math.trunc(value);
  if (n < 1) return 1;
  if (n > 20) return 20;
  return n;
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('list_generation_history');
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode));
    const limit = normalizeLimit(body.limit);

    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'list_generation_history',
          error:
            'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.',
        },
        { status: 400 }
      );
    }

    const items = await listRecentGenerationHistory(
      {
        projectCode,
        limit,
      },
      {
        supabaseServer: getSupabaseServer() as any,
      }
    );

    return NextResponse.json({
      success: true,
      action: 'list_generation_history',
      projectCode,
      items,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/list-generation-history failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'list_generation_history',
        error:
          error instanceof Error
            ? error.message
            : 'Failed to list generation history.',
      },
      { status: 500 }
    );
  }
}

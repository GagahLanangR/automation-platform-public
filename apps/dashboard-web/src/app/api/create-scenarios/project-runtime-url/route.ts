import { NextResponse } from 'next/server';

import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';
import {
  PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
  normalizeRuntimeUrlParameterKey,
  readWorkspaceProjectRuntimeUrl,
  setWorkspaceProjectRuntimeUrlStatus,
  upsertWorkspaceProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url-store';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  baseUrl?: unknown;
  status?: unknown;
  version?: unknown;
  expectedVersion?: unknown;
  workspaceCode?: unknown;
  parameterKey?: unknown;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function serializeStoreFailure(result: {
  reasonCode: string;
  message: string;
  status: number;
}) {
  return NextResponse.json(
    {
      success: false,
      reasonCode: result.reasonCode,
      error: result.message,
    },
    { status: result.status }
  );
}

async function getVerifiedAdmin(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return null;
  }
  return verified;
}

export async function GET(req: Request) {
  const verified = await getVerifiedAdmin(req);
  if (!verified) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }

  try {
    const url = new URL(req.url);
    const projectCode = asText(url.searchParams.get('projectCode'));
    const requestedWorkspaceCode = asText(url.searchParams.get('workspaceCode'));
    const parameterKey = normalizeRuntimeUrlParameterKey(url.searchParams.get('parameterKey'));
    const actor = {
      authId: verified.authId,
      role: verified.role,
      workspaceCode: verified.workspaceCode,
    };
    const environment = process.env.NODE_ENV === 'production' ? 'production' : 'development';

    // Production (and any non-default key) is read directly with NO fallback to
    // staging / system parameters — an unset Production URL must read as empty so
    // the run can be blocked instead of silently targeting Staging.
    if (parameterKey !== PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY) {
      const readResult = await readWorkspaceProjectRuntimeUrl({
        supabaseServer: getSupabaseServer() as any,
        actor,
        projectCode,
        requestedWorkspaceCode,
        environment,
        parameterKey,
      });
      if (!readResult.success) {
        return serializeStoreFailure(readResult);
      }
      const data = readResult.data;
      return NextResponse.json({
        success: true,
        ...data,
        found: 'found' in data ? data.found : Boolean(data.baseUrl),
        canEdit: true,
      });
    }

    const result = await resolveWorkspaceProjectRuntimeUrl({
      supabaseServer: getSupabaseServer() as any,
      actor,
      projectCode,
      requestedWorkspaceCode,
      environment,
    });

    if (!result.success) {
      return serializeStoreFailure(result);
    }

    return NextResponse.json({
      success: true,
      ...result.data,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal membaca URL project.',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  const verified = await getVerifiedAdmin(req);
  if (!verified) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const result = await upsertWorkspaceProjectRuntimeUrl({
      supabaseServer: getSupabaseServer() as any,
      actor: {
        authId: verified.authId,
        role: verified.role,
        workspaceCode: verified.workspaceCode,
      },
      projectCode: asText(body.projectCode),
      baseUrl: asText(body.baseUrl),
      expectedVersion: asOptionalNumber(body.expectedVersion ?? body.version),
      requestedWorkspaceCode: asText(body.workspaceCode),
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      parameterKey: normalizeRuntimeUrlParameterKey(body.parameterKey),
    });

    if (!result.success) {
      return serializeStoreFailure(result);
    }

    return NextResponse.json({
      success: true,
      ...result.data,
      found: true,
      canEdit: true,
      warning: '',
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal menyimpan URL project.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const verified = await getVerifiedAdmin(req);
  if (!verified) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as RequestBody;
    const status = asText(body.status);
    if (status !== 'active' && status !== 'inactive') {
      return NextResponse.json(
        {
          success: false,
          reasonCode: 'invalid_status',
          error: 'Status URL project tidak valid.',
        },
        { status: 400 }
      );
    }

    const result = await setWorkspaceProjectRuntimeUrlStatus({
      supabaseServer: getSupabaseServer() as any,
      actor: {
        authId: verified.authId,
        role: verified.role,
        workspaceCode: verified.workspaceCode,
      },
      projectCode: asText(body.projectCode),
      status,
      expectedVersion: asOptionalNumber(body.expectedVersion ?? body.version),
      requestedWorkspaceCode: asText(body.workspaceCode),
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    });

    if (!result.success) {
      return serializeStoreFailure(result);
    }

    return NextResponse.json({
      success: true,
      ...result.data,
      found: true,
      canEdit: true,
      warning: '',
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal mengubah status URL project.',
      },
      { status: 500 }
    );
  }
}

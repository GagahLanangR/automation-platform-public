import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  recordWorkspaceProjectRuntimeUrlTemporaryOverride,
} from '@/lib/create-scenarios/project-runtime-url-store';
import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';
import { resolveLocalValidationAvailability } from '@/lib/create-scenarios/project-workspace';
import type { QueuedSmokeTestRuntimeUrlContext } from '@/lib/create-scenarios/queued-smoke-test';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { runSmokeTestForTarget } from '@/lib/create-scenarios/write-safety/smoke-test';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  projectCode?: unknown;
  targetTestFilePath?: unknown;
  pytestTarget?: unknown;
  mode?: unknown;
  timeoutMs?: unknown;
  requestedBy?: unknown;
  environmentCode?: unknown;
  runtimeUrlOverride?: unknown;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

function normalizeMode(value: unknown): 'local_validation_run' | 'queued_validation_run' {
  const mode = asText(value).toLowerCase();
  return mode === 'queued_validation_run' ? 'queued_validation_run' : 'local_validation_run';
}

function resolveTargetTestFilePath(projectCode: string, directPath: unknown, pytestTarget: unknown): string {
  const explicitPath = asText(directPath);
  if (explicitPath) return explicitPath;

  const normalizedPytestTarget = asText(pytestTarget).replace(/\\/g, '/');
  if (!normalizedPytestTarget) return '';

  const withoutNodeSelector = normalizedPytestTarget.split('::')[0]?.trim() || '';
  if (!withoutNodeSelector) return '';

  if (withoutNodeSelector.toLowerCase().startsWith('tests/')) {
    return withoutNodeSelector;
  }

  const normalizedProjectCode = projectCode.trim().toLowerCase();
  const projectPrefix = `projects/${normalizedProjectCode}/`;
  if (withoutNodeSelector.toLowerCase().startsWith(projectPrefix)) {
    return withoutNodeSelector.slice(projectPrefix.length);
  }

  const testsSegmentIndex = withoutNodeSelector.toLowerCase().indexOf('/tests/');
  if (testsSegmentIndex >= 0) {
    return withoutNodeSelector.slice(testsSegmentIndex + 1);
  }

  return '';
}

function readRuntimeUrlOverrideBaseUrl(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return asText((value as Record<string, unknown>).baseUrl);
}

function getRuntimeUrlEnvironment(): 'production' | 'development' {
  return process.env.NODE_ENV === 'production' ? 'production' : 'development';
}

function buildRuntimeUrlActor(admin: Awaited<ReturnType<typeof getCreateScenariosAiAdminContext>>) {
  return {
    authId: admin.authId,
    role: admin.role,
    workspaceCode: admin.workspaceCode,
  };
}

async function resolveRuntimeUrlOverrideContext(input: {
  projectCode: string;
  runtimeUrlOverride: unknown;
  mode: 'local_validation_run' | 'queued_validation_run';
  admin: Awaited<ReturnType<typeof getCreateScenariosAiAdminContext>>;
}): Promise<
  | { ok: true; runtimeUrlContext?: QueuedSmokeTestRuntimeUrlContext }
  | { ok: false; response: NextResponse }
> {
  const overrideBaseUrl = readRuntimeUrlOverrideBaseUrl(input.runtimeUrlOverride);
  const supabaseServer = getSupabaseServer();
  const actor = buildRuntimeUrlActor(input.admin);

  if (!overrideBaseUrl) {
    const resolved = await resolveWorkspaceProjectRuntimeUrl({
      supabaseServer,
      actor,
      projectCode: input.projectCode,
      requestedWorkspaceCode: input.admin.workspaceCode,
      environment: getRuntimeUrlEnvironment(),
    });

    if (
      resolved.success &&
      resolved.data.baseUrl &&
      resolved.data.source !== 'empty'
    ) {
      return {
        ok: true,
        runtimeUrlContext: {
          projectBaseUrl: resolved.data.baseUrl,
          baseUrlSource: resolved.data.source,
          valueHash: resolved.data.valueHash,
          safePreview: resolved.data.safePreview,
          usingTemporaryOverride: false,
        },
      };
    }

    return { ok: true };
  }

  const validation = await recordWorkspaceProjectRuntimeUrlTemporaryOverride({
    supabaseServer,
    actor,
    projectCode: input.projectCode,
    baseUrl: overrideBaseUrl,
    environment: getRuntimeUrlEnvironment(),
  });

  if (!validation.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          action: 'validate_scenario',
          mode: input.mode,
          error: validation.message,
          reasonCode: validation.reasonCode,
        },
        { status: validation.status }
      ),
    };
  }

  return {
    ok: true,
    runtimeUrlContext: {
      projectBaseUrl: validation.data.baseUrl,
      baseUrlSource: 'temporary_override',
      valueHash: validation.data.valueHash,
      safePreview: validation.data.safePreview,
      usingTemporaryOverride: true,
    },
  };
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('validate_scenario');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = asText(body.projectCode);
    const targetTestFilePath = resolveTargetTestFilePath(
      projectCode,
      body.targetTestFilePath,
      body.pytestTarget
    );
    const mode = normalizeMode(body.mode);

    if (!projectCode || !targetTestFilePath) {
      return NextResponse.json(
        {
          success: false,
          action: 'validate_scenario',
          mode,
          error: 'projectCode dan targetTestFilePath wajib diisi.',
        },
        { status: 400 }
      );
    }

    const runtimeOverride = await resolveRuntimeUrlOverrideContext({
      projectCode,
      runtimeUrlOverride: body.runtimeUrlOverride,
      mode,
      admin,
    });
    if (!runtimeOverride.ok) {
      return runtimeOverride.response;
    }
    const runtimeUrlContext = runtimeOverride.runtimeUrlContext;

    if (mode === 'queued_validation_run') {
      const queued = await enqueueQueuedSmokeTest(
        {
          projectCode,
          targetTestFilePath,
          requestedBy: admin.authId || asText(body.requestedBy) || 'create_scenarios_validate',
          environmentCode: asText(body.environmentCode),
          // Production DBs that have not adopted the new smoke_test run type can still
          // validate generated files through selected runs plus metadata tagging.
          preferredRunType: 'selected',
          workspaceCode: admin.workspaceCode,
          sourceAction: 'validate_this_scenario',
          runtimeUrlContext,
        },
        {
          supabaseServer: getSupabaseServer() as any,
        }
      );

      return NextResponse.json({
        ...queued,
        action: 'validate_scenario',
        mode,
        validationStatus: queued.success ? 'queued' : 'failed',
      });
    }

    const localValidation = await resolveLocalValidationAvailability({
      workspaceCode: admin.workspaceCode,
    });
    if (!localValidation.available) {
      return NextResponse.json(
        {
          success: false,
          action: 'validate_scenario',
          mode,
          error:
            localValidation.detail ||
            'Validasi lokal tidak tersedia di runtime dashboard ini. Gunakan validasi lewat queue melalui worker pipeline.',
        },
        { status: 409 }
      );
    }

    const localResult = await runSmokeTestForTarget({
      projectCode,
      targetTestFilePath,
      workspaceCode: admin.workspaceCode,
      timeoutMs: asNumber(body.timeoutMs),
      sourceAction: 'validate_this_scenario',
      runtimeUrlContext,
    });

    return NextResponse.json({
      success: true,
      action: 'validate_scenario',
      mode,
      validationStatus: localResult.status,
      targetTestFilePath: localResult.targetTestFilePath,
      smokeTest: localResult,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/validate-scenario failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'validate_scenario',
        mode: 'local_validation_run',
        error: error instanceof Error ? error.message : 'Failed to run scenario validation.',
      },
      { status: 500 }
    );
  }
}

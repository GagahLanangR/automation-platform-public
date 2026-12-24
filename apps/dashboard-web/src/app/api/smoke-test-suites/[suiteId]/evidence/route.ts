import { NextResponse } from 'next/server';

import {
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getSuiteIdFromParams,
  recordSmokeTestSuiteReliabilityEvidence,
  requireMutationIdempotencyKey,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
} from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function forbidden() {
  return NextResponse.json(
    {
      success: false,
      enabled: false,
      errorCode: 'STS_EVIDENCE_FORBIDDEN',
      error: 'Forbidden',
    },
    { status: 403 }
  );
}

function reliabilityDisabledByEnv(): boolean {
  return ['0', 'false', 'no', 'off'].includes(
    String(process.env.RELIABILITY_DASHBOARD_ENABLED || '').trim().toLowerCase()
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ suiteId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });
    if (!verified?.isAdmin) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    if (reliabilityDisabledByEnv()) {
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_RELIABILITY_DISABLED',
          error: 'RELIABILITY_DASHBOARD_ENABLED=false',
        },
        { status: 403 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const reliabilityFlag = await evaluateFeatureFlag('reliability_dashboard_enabled', {
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      actorKey: verified.authId,
    });
    if (!reliabilityFlag.enabled) {
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_RELIABILITY_FLAG_DISABLED',
          error: reliabilityFlag.reason || 'reliability_dashboard_disabled',
        },
        { status: 403 }
      );
    }

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `smoke-test-suites-evidence:${verified.workspaceCode}:${verified.authId}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const suiteId = getSuiteIdFromParams(await context.params);
    const evidence = await recordSmokeTestSuiteReliabilityEvidence({
      suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
      evidenceBaseUrl: new URL(req.url).origin,
    });

    return NextResponse.json({
      success: true,
      enabled: true,
      idempotencyKey,
      evidence,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

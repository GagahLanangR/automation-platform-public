import { NextResponse } from 'next/server';

import {
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getSuiteIdFromParams,
  requireMutationIdempotencyKey,
  restoreSmokeTestSuite,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
} from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function forbidden() {
  return NextResponse.json(
    {
      success: false,
      enabled: false,
      errorCode: 'STS_FORBIDDEN',
      error: 'Forbidden',
    },
    { status: 403 }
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
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `smoke-test-suites-restore:${verified.workspaceCode}:${verified.authId}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const suiteId = getSuiteIdFromParams(await context.params);
    const suite = await restoreSmokeTestSuite({
      suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
    });

    return NextResponse.json({
      success: true,
      enabled: true,
      suiteId,
      restored: true,
      suite,
      idempotencyKey,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

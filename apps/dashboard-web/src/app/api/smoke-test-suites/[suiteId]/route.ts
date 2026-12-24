import { NextResponse } from 'next/server';

import {
  deactivateSmokeTestSuite,
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getSmokeTestSuiteDetail,
  getSuiteIdFromParams,
  parseUpdateSuiteBody,
  requireMutationIdempotencyKey,
  smokeTestSuiteErrorResponse,
  updateSmokeTestSuite,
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

async function parseJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    return body as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function GET(
  req: Request,
  context: { params: Promise<{ suiteId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const suiteId = getSuiteIdFromParams(await context.params);
    const suite = await getSmokeTestSuiteDetail({
      suiteId,
      workspaceCode: verified.workspaceCode,
      includeInactive: true,
    });
    if (!suite) {
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_SUITE_NOT_FOUND',
          error: 'Suite not found.',
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      enabled: true,
      suite,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

export async function PATCH(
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
      bucket: `smoke-test-suites-update:${verified.workspaceCode}:${verified.authId}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const suiteId = getSuiteIdFromParams(await context.params);
    const input = parseUpdateSuiteBody(await parseJson(req));
    const suite = await updateSmokeTestSuite({
      suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
      suiteName: input.suiteName,
      description: input.description,
      defaultEnvironmentCode: input.defaultEnvironmentCode,
      scenarioIds: input.scenarioIds,
    });

    return NextResponse.json({
      success: true,
      enabled: true,
      suite,
      idempotencyKey,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

export async function DELETE(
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
      bucket: `smoke-test-suites-delete:${verified.workspaceCode}:${verified.authId}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const suiteId = getSuiteIdFromParams(await context.params);
    const suite = await deactivateSmokeTestSuite({
      suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
    });

    return NextResponse.json({
      success: true,
      enabled: true,
      suiteId,
      deactivated: true,
      suite,
      idempotencyKey,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

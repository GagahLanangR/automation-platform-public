import { NextResponse } from 'next/server';

import {
  completeSmokeSuiteIdempotency,
  createSmokeTestSuite,
  disabledTestSuitesList,
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  hashSmokeSuiteIdempotencyPayload,
  listSmokeTestSuites,
  parseCreateSuiteBody,
  parseSuitePagination,
  readSmokeSuiteIdempotencyReplay,
  requireMutationIdempotencyKey,
  reserveSmokeSuiteIdempotency,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
} from '@/lib/security/mutation-guards';
import { getDatabaseSql } from '@/lib/supabase/server';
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

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesList(gate);

    const url = new URL(req.url);
    const pagination = parseSuitePagination(url);
    const result = await listSmokeTestSuites({
      workspaceCode: verified.workspaceCode,
      ...pagination,
    });

    return NextResponse.json({
      success: true,
      enabled: true,
      suites: result.suites,
      pagination: result.pagination,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

export async function POST(req: Request) {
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
      bucket: `smoke-test-suites-create:${verified.workspaceCode}:${verified.authId}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const body = await parseJson(req);
    const input = parseCreateSuiteBody(body);
    const sql = getDatabaseSql();
    const requestHash = hashSmokeSuiteIdempotencyPayload({
      suiteName: input.suiteName,
      description: input.description,
      defaultEnvironmentCode: input.defaultEnvironmentCode,
      scenarioIds: input.scenarioIds,
    });
    const idempotencyTargetId = `${verified.workspaceCode}:create`;
    const replay = await readSmokeSuiteIdempotencyReplay({
      sql,
      idempotencyKey,
      action: 'smoke_test_suite_create',
      targetId: idempotencyTargetId,
      requestHash,
    });
    if (replay) return replay.response;

    const reserved = await reserveSmokeSuiteIdempotency({
      sql,
      idempotencyKey,
      action: 'smoke_test_suite_create',
      targetId: idempotencyTargetId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      requestHash,
    });
    if (!reserved) {
      const lateReplay = await readSmokeSuiteIdempotencyReplay({
        sql,
        idempotencyKey,
        action: 'smoke_test_suite_create',
        targetId: idempotencyTargetId,
        requestHash,
      });
      return lateReplay?.response || NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_IDEMPOTENCY_RESERVE_FAILED',
          error: 'Unable to reserve idempotency key for test suite create.',
        },
        { status: 409 }
      );
    }

    const suite = await createSmokeTestSuite({
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      suiteName: input.suiteName,
      description: input.description,
      defaultEnvironmentCode: input.defaultEnvironmentCode,
      scenarioIds: input.scenarioIds,
    });

    console.info('smoke_test_suites.created', {
      suiteId: suite.id,
      workspaceCode: verified.workspaceCode,
      scenarioCount: suite.activeItemCount,
      idempotencyKey,
    });

    const responsePayload = {
      success: true,
      enabled: true,
      suite,
      idempotencyKey,
    };
    await completeSmokeSuiteIdempotency({
      sql,
      idempotencyKey,
      response: responsePayload,
    });

    return NextResponse.json(responsePayload, { status: 201 });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

import { NextResponse } from 'next/server';

import { POST as createTestRun } from '@/app/api/test-runs/route';
import {
  completeSmokeSuiteIdempotency,
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getRunnableSmokeTestSuite,
  getSuiteIdFromParams,
  hashSmokeSuiteIdempotencyPayload,
  markSmokeTestSuiteRun,
  parseRunSuiteBody,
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

async function createSelectedRunThroughExistingApi(input: {
  req: Request;
  environmentCode: string;
  scenarioIds: string[];
  runName: string;
}) {
  const headers = new Headers(input.req.headers);
  headers.set('content-type', 'application/json');
  headers.delete('content-length');

  return createTestRun(
    new Request(new URL('/api/test-runs', input.req.url), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        environmentCode: input.environmentCode,
        runType: 'selected',
        scenarioIds: input.scenarioIds,
        runName: input.runName || undefined,
      }),
    })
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
      bucket: `smoke-test-suites-run:${verified.workspaceCode}:${verified.authId}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const idempotencyKey = requireMutationIdempotencyKey(req);
    const suiteId = getSuiteIdFromParams(await context.params);
    const body = await parseJson(req);
    const runInput = parseRunSuiteBody(body);
    const sql = getDatabaseSql();
    const requestHash = hashSmokeSuiteIdempotencyPayload({
      suiteId,
      environmentCode: runInput.environmentCode,
      runName: runInput.runName,
    });
    const replay = await readSmokeSuiteIdempotencyReplay({
      sql,
      idempotencyKey,
      action: 'smoke_test_suite_run',
      targetId: suiteId,
      requestHash,
    });
    if (replay) return replay.response;

    const runnable = await getRunnableSmokeTestSuite({
      suiteId,
      workspaceCode: verified.workspaceCode,
      environmentCode: runInput.environmentCode,
    });
    const reserved = await reserveSmokeSuiteIdempotency({
      sql,
      idempotencyKey,
      action: 'smoke_test_suite_run',
      targetId: suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      requestHash,
    });
    if (!reserved) {
      const lateReplay = await readSmokeSuiteIdempotencyReplay({
        sql,
        idempotencyKey,
        action: 'smoke_test_suite_run',
        targetId: suiteId,
        requestHash,
      });
      return lateReplay?.response || NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_IDEMPOTENCY_RESERVE_FAILED',
          error: 'Unable to reserve idempotency key for test suite run.',
          suiteId,
        },
        { status: 409 }
      );
    }

    const runResponse = await createSelectedRunThroughExistingApi({
      req,
      environmentCode: runnable.environmentCode,
      scenarioIds: runnable.scenarioIds,
      runName: runInput.runName,
    });
    const runPayload = await runResponse.json().catch(() => ({}));

    if (!runResponse.ok || runPayload?.success !== true) {
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: runPayload?.errorCode || 'STS_RUN_CREATE_FAILED',
          error:
            typeof runPayload?.error === 'string' && runPayload.error.trim()
              ? runPayload.error
              : 'Failed to run suite.',
          suiteId,
        },
        { status: runResponse.status || 500 }
      );
    }

    const batchId = String(runPayload?.batchId || '').trim();
    if (!batchId) {
      return NextResponse.json(
        {
          success: false,
          enabled: true,
          errorCode: 'STS_RUN_BATCH_ID_EMPTY',
          error: 'Batch ID kosong dari execution batch.',
          suiteId,
        },
        { status: 502 }
      );
    }

    const queuedCount = Number(runPayload?.queuedCount || runnable.scenarioIds.length);
    await markSmokeTestSuiteRun({
      suiteId,
      workspaceCode: verified.workspaceCode,
      actorId: verified.authId,
      actorRole: verified.role,
      batchId,
      environmentCode: runnable.environmentCode,
      runName: runInput.runName,
      scenarioCount: runnable.scenarioIds.length,
      queuedCount,
    });

    console.info('smoke_test_suites.run_created', {
      suiteId,
      workspaceCode: verified.workspaceCode,
      scenarioCount: runnable.scenarioIds.length,
      batchId,
      idempotencyKey,
    });

    const responsePayload = {
      success: true,
      enabled: true,
      suiteId,
      batchId,
      queuedCount,
      status: String(runPayload?.status || 'queued'),
      detailUrl: `/execution-history/${batchId}`,
      idempotencyKey,
      queueInsights: runPayload?.queueInsights,
      warnings: Array.isArray(runPayload?.warnings) ? runPayload.warnings : [],
    };
    await completeSmokeSuiteIdempotency({
      sql,
      idempotencyKey,
      response: responsePayload,
    });

    return NextResponse.json(responsePayload);
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

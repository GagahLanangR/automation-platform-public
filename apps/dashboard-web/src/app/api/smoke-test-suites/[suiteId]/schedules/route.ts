import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import {
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getSuiteIdFromParams,
  getSmokeTestSuiteDetail,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import {
  createSuiteSchedule,
  listSuiteSchedules,
  parseSuiteScheduleBody,
} from '@/lib/test-suites/suite-schedules';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function forbidden() {
  return NextResponse.json(
    { success: false, enabled: false, errorCode: 'STS_FORBIDDEN', error: 'Forbidden' },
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

export async function GET(req: Request, context: { params: Promise<{ suiteId: string }> }) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const suiteId = getSuiteIdFromParams(await context.params);
    const schedules = await listSuiteSchedules({
      workspaceCode: verified.workspaceCode,
      suiteId,
    });

    return NextResponse.json({ success: true, enabled: true, suiteId, schedules });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

export async function POST(req: Request, context: { params: Promise<{ suiteId: string }> }) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `smoke-test-suite-schedules:${verified.workspaceCode}:${verified.authId}`,
      limit: 20,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const suiteId = getSuiteIdFromParams(await context.params);

    // Ensure suite exists in this workspace before attaching a schedule.
    const suite = await getSmokeTestSuiteDetail({ suiteId, workspaceCode: verified.workspaceCode });
    if (!suite) {
      return NextResponse.json(
        { success: false, enabled: true, errorCode: 'STS_SUITE_NOT_FOUND', error: 'Suite not found.', suiteId },
        { status: 404 }
      );
    }

    const body = await parseJson(req);
    const { value, error } = parseSuiteScheduleBody(body);
    if (!value) {
      return NextResponse.json(
        { success: false, enabled: true, errorCode: 'STS_SCHEDULE_INVALID', error: error || 'Invalid schedule.' },
        { status: 400 }
      );
    }

    const schedule = await createSuiteSchedule({
      suiteId,
      workspaceCode: verified.workspaceCode,
      createdBy: verified.authId,
      schedule: value,
    });

    return NextResponse.json({ success: true, enabled: true, suiteId, schedule });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import {
  disabledTestSuitesResponse,
  evaluateTestSuitesGate,
  getSuiteIdFromParams,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import {
  deleteSuiteSchedule,
  parseSuiteScheduleBody,
  updateSuiteSchedule,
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

function getScheduleId(params: { scheduleId?: string }): string {
  return typeof params.scheduleId === 'string' ? params.scheduleId.trim() : '';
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

export async function PATCH(
  req: Request,
  context: { params: Promise<{ suiteId: string; scheduleId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `smoke-test-suite-schedules:${verified.workspaceCode}:${verified.authId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const params = await context.params;
    const suiteId = getSuiteIdFromParams(params);
    const scheduleId = getScheduleId(params);

    const body = await parseJson(req);
    const { value, error } = parseSuiteScheduleBody(body);
    if (!value) {
      return NextResponse.json(
        { success: false, enabled: true, errorCode: 'STS_SCHEDULE_INVALID', error: error || 'Invalid schedule.' },
        { status: 400 }
      );
    }

    const schedule = await updateSuiteSchedule({
      scheduleId,
      suiteId,
      workspaceCode: verified.workspaceCode,
      updatedBy: verified.authId,
      schedule: value,
    });

    if (!schedule) {
      return NextResponse.json(
        { success: false, enabled: true, errorCode: 'STS_SCHEDULE_NOT_FOUND', error: 'Jadwal tidak ditemukan.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, enabled: true, suiteId, schedule });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ suiteId: string; scheduleId: string }> }
) {
  try {
    const verified = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
    if (!verified) return forbidden();

    const gate = await evaluateTestSuitesGate(verified);
    if (!gate.enabled) return disabledTestSuitesResponse(gate);

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const params = await context.params;
    const suiteId = getSuiteIdFromParams(params);
    const scheduleId = getScheduleId(params);

    const deleted = await deleteSuiteSchedule({
      scheduleId,
      suiteId,
      workspaceCode: verified.workspaceCode,
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, enabled: true, errorCode: 'STS_SCHEDULE_NOT_FOUND', error: 'Jadwal tidak ditemukan.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, enabled: true, suiteId, scheduleId });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

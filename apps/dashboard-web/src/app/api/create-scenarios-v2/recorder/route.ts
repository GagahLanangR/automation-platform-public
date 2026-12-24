import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import {
  CreateScenariosRecorderError,
  recorderStart,
  recorderFrame,
  recorderHitTest,
  recorderAct,
  recorderStop,
  type RecorderAction,
} from '@/lib/create-scenarios/v2-recorder';
import {
  CreateScenariosAuthProfileError,
  resolveAuthProfileForScan,
} from '@/lib/create-scenarios/v2-auth-profiles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RECORDER_ACTIONS: RecorderAction[] = [
  'click',
  'dblclick',
  'hover',
  'right_click',
  'fill',
  'clear',
  'select_option',
  'check',
  'uncheck',
  'press_key',
  'scroll',
  'navigate_to',
];

function mapError(error: unknown): NextResponse {
  if (
    error instanceof CreateScenariosRecorderError ||
    error instanceof CreateScenariosAuthProfileError ||
    error instanceof CreateScenariosProjectWorkspaceError
  ) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.status }
    );
  }
  console.error('[Create Scenarios v2 Recorder]', error);
  return NextResponse.json({ success: false, error: 'Recorder gagal diproses.' }, { status: 500 });
}

export async function POST(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const context = await verifyWorkspaceContext(request, { requireUserWorkspaceMatch: true });
  if (!context) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }
  if (!context.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required.' },
      { status: 403 }
    );
  }

  // Sesi recorder = Chromium hidup di worker → jaga ketat lajunya.
  const rateLimit = await consumeRateLimit(request, {
    bucket: `v2-recorder:${context.workspaceCode}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (rateLimit) return rateLimit;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const op = String(body.op || '').trim();

    if (op === 'start') {
      const projectCode = normalizeProjectCode(String(body.projectCode || ''));
      if (!projectCode) {
        return NextResponse.json({ success: false, error: 'projectCode is invalid.' }, { status: 400 });
      }
      await assertProjectBelongsToWorkspace(projectCode, context.workspaceCode);
      const targetUrl = String(body.targetUrl || '').trim();
      if (!targetUrl) {
        return NextResponse.json({ success: false, error: 'targetUrl is required.' }, { status: 400 });
      }

      let storageState: Record<string, unknown> | undefined;
      const authProfileId = String(body.authProfileId || '').trim();
      if (authProfileId) {
        const resolved = await resolveAuthProfileForScan({
          id: authProfileId,
          workspaceCode: context.workspaceCode,
          projectCode,
        });
        storageState = resolved.storageState;
      }

      const result = await recorderStart({ targetUrl, storageState });
      return NextResponse.json({ success: true, ...result });
    }

    const sessionId = String(body.sessionId || '').trim();
    if (!sessionId) {
      return NextResponse.json({ success: false, error: 'sessionId is required.' }, { status: 400 });
    }

    if (op === 'frame') {
      const frame = await recorderFrame(sessionId);
      return NextResponse.json({ success: true, frame });
    }
    if (op === 'hit_test') {
      const element = await recorderHitTest({
        sessionId,
        x: Number(body.x) || 0,
        y: Number(body.y) || 0,
      });
      return NextResponse.json({ success: true, element });
    }
    if (op === 'act') {
      const action = String(body.action || '') as RecorderAction;
      if (!RECORDER_ACTIONS.includes(action)) {
        return NextResponse.json({ success: false, error: 'Aksi recorder tidak valid.' }, { status: 400 });
      }
      const frame = await recorderAct({
        sessionId,
        action,
        selector: typeof body.selector === 'string' ? body.selector : '',
        value: typeof body.value === 'string' ? body.value : '',
      });
      return NextResponse.json({ success: true, frame });
    }
    if (op === 'stop') {
      await recorderStop(sessionId);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Operasi recorder tidak dikenal.' }, { status: 400 });
  } catch (error) {
    return mapError(error);
  }
}

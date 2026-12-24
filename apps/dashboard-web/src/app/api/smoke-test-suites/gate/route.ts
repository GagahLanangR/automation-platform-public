import { NextResponse } from 'next/server';

import {
  evaluateTestSuitesGate,
  smokeTestSuiteErrorResponse,
} from '@/lib/test-suites/smoke-test-suites';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified) {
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

    const gate = await evaluateTestSuitesGate(verified);
    return NextResponse.json({
      success: true,
      enabled: gate.enabled,
      reason: gate.reason,
    });
  } catch (error) {
    return smokeTestSuiteErrorResponse(error);
  }
}

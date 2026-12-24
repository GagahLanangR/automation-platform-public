import { NextResponse } from 'next/server';

import { getHealthSecret } from '@/lib/env';
import { getSupabaseClient } from '@/lib/supabase';
import {
  getWorkspaceRecordByCode,
  WorkspaceLookupError,
} from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';

type HealthResponse = {
  success: boolean;
  time: string;
  info: string;
};

function buildResponse(success: boolean, info: string): HealthResponse {
  return {
    success,
    time: new Date().toISOString(),
    info,
  };
}

export async function GET(req: Request) {
  let healthSecret: string;

  try {
    healthSecret = getHealthSecret();
  } catch (error) {
    console.error('GET /api/health env validation failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(buildResponse(false, 'Database health check failed'), { status: 500 });
  }

  const headerSecret = req.headers.get('x-health-secret');

  if (!headerSecret || headerSecret !== healthSecret) {
    return NextResponse.json(buildResponse(false, 'Unauthorized'), { status: 401 });
  }

  try {
    const db = getSupabaseClient();

    // Replace `health_check_source` with a small table that already exists in your Neon database.
    const { error } = await db.from('health_check_source').select('id').limit(1);

    if (error) {
      console.error('GET /api/health database query failed', {
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(buildResponse(false, 'Database health check failed'), { status: 500 });
    }

    const url = new URL(req.url);
    const workspaceCode = (url.searchParams.get('workspaceCode') || '').trim();
    if (workspaceCode) {
      const workspace = await getWorkspaceRecordByCode(workspaceCode, {
        allowInactive: true,
        supabaseServer: db,
        throwOnError: true,
      });

      if (!workspace) {
        return NextResponse.json(
          buildResponse(false, `Workspace ${workspaceCode} not found`),
          { status: 404 }
        );
      }

      return NextResponse.json(
        buildResponse(
          true,
          `Database health check OK; workspace ${workspace.workspaceCode} found; active=${workspace.isActive}`
        ),
        { status: 200 }
      );
    }

    return NextResponse.json(buildResponse(true, 'Database health check OK'), { status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceLookupError) {
      console.error('GET /api/health workspace lookup failed', {
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(buildResponse(false, 'Workspace health check failed'), { status: 500 });
    }

    console.error('GET /api/health unexpected error', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(buildResponse(false, 'Database health check failed'), { status: 500 });
  }
}

import { NextResponse } from 'next/server';

import { listAppSessions } from '@/lib/session/app-session-admin';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parsePositiveInt(value: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

function normalizeSearch(value: string | null): string {
  return toText(value)
    .replace(/[%_]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const requestedScope = toText(url.searchParams.get('scope')).toLowerCase();
    const scope = verified.isSuperAdmin && requestedScope === 'global' ? 'global' : 'workspace';
    const requestedWorkspaceCode = normalizeWorkspaceCode(url.searchParams.get('workspaceCode'));
    const workspaceCode =
      verified.isSuperAdmin && requestedWorkspaceCode
        ? requestedWorkspaceCode
        : verified.workspaceCode;
    const status = toText(url.searchParams.get('status')).toLowerCase() || 'active';
    const page = parsePositiveInt(url.searchParams.get('page'), 1, 10_000);
    const pageSize = parsePositiveInt(url.searchParams.get('pageSize'), 20, 100);
    const query = normalizeSearch(url.searchParams.get('q'));

    const data = await listAppSessions({
      scope,
      workspaceCode,
      status,
      page,
      pageSize,
      query,
      excludeSuperAdmin: !verified.isSuperAdmin,
    });

    return NextResponse.json({
      success: true,
      ...data,
      scope: {
        mode: scope,
        workspaceCode: scope === 'global' ? null : workspaceCode,
      },
    });
  } catch (error) {
    console.error('GET /api/admin/sessions failed', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load app sessions' },
      { status: 500 }
    );
  }
}

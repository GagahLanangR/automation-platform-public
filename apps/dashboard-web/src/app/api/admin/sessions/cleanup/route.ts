import { NextResponse } from 'next/server';

import { getHealthSecret } from '@/lib/env';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { cleanupAppSessions } from '@/lib/session/app-session-admin';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toPositiveInt(value: unknown): number | undefined {
  const parsed = Number.parseInt(toText(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.floor(parsed);
}

function isHealthSecretAuthorized(req: Request): boolean {
  const headerSecret = req.headers.get('x-health-secret') || '';
  if (!headerSecret) return false;
  try {
    return headerSecret === getHealthSecret();
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const authorizedByHealthSecret = isHealthSecretAuthorized(req);
  let actorId = 'system';

  if (!authorizedByHealthSecret) {
    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }
    actorId = verified.authId;
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await cleanupAppSessions({
      expiredBeforeDays: toPositiveInt(body.expiredBeforeDays ?? body.expired_before_days),
      sessionRetentionDays: toPositiveInt(body.sessionRetentionDays ?? body.session_retention_days),
      auditRetentionDays: toPositiveInt(body.auditRetentionDays ?? body.audit_retention_days),
      limit: toPositiveInt(body.limit),
      dryRun: body.dryRun === true || body.mode === 'dry_run',
      reason: toText(body.reason) || 'admin_session_cleanup',
      actorId,
    });

    if (!result.success) {
      return NextResponse.json(result, { status: 503 });
    }

    return NextResponse.json({
      action: 'app_session_cleanup',
      ...result,
    });
  } catch (error) {
    console.error('POST /api/admin/sessions/cleanup failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'app_session_cleanup',
        error: 'Session cleanup gagal dijalankan.',
      },
      { status: 500 }
    );
  }
}

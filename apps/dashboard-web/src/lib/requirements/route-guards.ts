/**
 * Guard bersama endpoint /api/requirements/* — CSRF + auth + admin + scope project.
 * Pola identik dengan endpoint create-scenarios-v2 (scan-url / test-assets).
 */

import { NextResponse } from 'next/server';
import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
} from '@/lib/create-scenarios/project-workspace';

export type RequirementsContext = {
  workspaceCode: string;
  authId: string;
  role: string;
  isAdmin: boolean;
};

export function sanitizeProjectCode(input: string): string {
  const value = String(input || '').trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(value) ? value : '';
}

/** Auth + (opsional) admin + (opsional) CSRF + (opsional) rate limit. */
export async function guardRequirementsRequest(req: Request, options: {
  mutation?: boolean;
  admin?: boolean;
  rateBucket?: string;
  rateLimit?: number;
}): Promise<{ ctx: RequirementsContext } | { error: NextResponse }> {
  if (options.mutation) {
    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return { error: csrfFailure };
  }
  const ctx = await verifyWorkspaceContext(req, { requireUserWorkspaceMatch: true });
  if (!ctx) {
    return { error: NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 }) };
  }
  if (options.admin && !ctx.isAdmin) {
    return { error: NextResponse.json({ success: false, error: 'Forbidden: admin access required.' }, { status: 403 }) };
  }
  if (options.rateBucket) {
    const rateLimit = await consumeRateLimit(req, {
      bucket: `${options.rateBucket}:${ctx.workspaceCode}`,
      limit: options.rateLimit ?? 20,
      windowMs: 60_000,
    });
    if (rateLimit) return { error: rateLimit };
  }
  return {
    ctx: {
      workspaceCode: ctx.workspaceCode,
      authId: ctx.authId || '',
      role: ctx.role || '',
      isAdmin: Boolean(ctx.isAdmin),
    },
  };
}

/** Validasi projectId + kepemilikan workspace. */
export async function resolveScopedProject(
  workspaceCode: string,
  projectId: string
): Promise<{ projectCode: string } | { error: NextResponse }> {
  const projectCode = sanitizeProjectCode(projectId);
  if (!projectCode) {
    return { error: NextResponse.json({ success: false, error: 'projectId invalid.' }, { status: 400 }) };
  }
  await assertProjectBelongsToWorkspace(projectCode, workspaceCode);
  return { projectCode };
}

export function requirementsErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof CreateScenariosProjectWorkspaceError) {
    return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
  }
  console.error('[requirements]', fallback, error);
  return NextResponse.json({ success: false, error: fallback }, { status: 500 });
}

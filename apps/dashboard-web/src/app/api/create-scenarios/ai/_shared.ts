import { NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export type CreateScenariosAiAdminContext = {
  isAdmin: boolean;
  authId: string;
  role: string;
  workspaceCode: string;
};

function requiresMutationBaseline(req: Request): boolean {
  const method = req.method.trim().toUpperCase();
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

export async function getCreateScenariosAiAdminContext(
  req: Request
): Promise<CreateScenariosAiAdminContext> {
  if (requiresMutationBaseline(req)) {
    const mutationFailure = enforceMutationProtection(req, {
      requireIdempotency: true,
      idempotencyHeaderRequiredMessage:
        'Idempotency-Key header is required for Create Scenarios AI mutation.',
    });
    if (mutationFailure) {
      return {
        isAdmin: false,
        authId: '',
        role: 'mutation_guard_failed',
        workspaceCode: '',
      };
    }
  }

  const verified = await verifyWorkspaceContext(req, {
    requireUserWorkspaceMatch: true,
  });
  if (!verified) {
    return {
      isAdmin: false,
      authId: '',
      role: '',
      workspaceCode: '',
    };
  }

  return verified;
}

export function createCreateScenariosAiForbiddenResponse(action: string) {
  return NextResponse.json(
    {
      success: false,
      action,
      error: 'Forbidden: admin access required',
    },
    { status: 403 }
  );
}

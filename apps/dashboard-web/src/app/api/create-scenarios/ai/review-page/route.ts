import { NextResponse } from 'next/server';

import {
  executeAiReviewPageFromRequest,
  toAiReviewPageHttpStatus,
  CreateScenariosAiReviewPageConfigError,
  CreateScenariosAiReviewPageInputError,
} from '@/lib/create-scenarios/ai/actions/review-page-action';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (
    error instanceof CreateScenariosAiReviewPageInputError ||
    error instanceof CreateScenariosAiReviewPageConfigError
  ) {
    return error.message;
  }

  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('ai_review_page');
  }

  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  try {
    const body = await req.json();
    const result = await executeAiReviewPageFromRequest({
      ...(body && typeof body === 'object' ? body : {}),
      workspaceCode: admin.workspaceCode,
    });

    return NextResponse.json({
      success: true,
      action: 'ai_review_page',
      ...result,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/review-page failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'ai_review_page',
        error: toClientErrorMessage(error),
      },
      { status: toAiReviewPageHttpStatus(error) }
    );
  }
}


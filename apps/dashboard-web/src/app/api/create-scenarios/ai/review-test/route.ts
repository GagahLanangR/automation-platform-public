import { NextResponse } from 'next/server';

import {
  executeAiReviewTestFromRequest,
  toAiReviewTestHttpStatus,
  CreateScenariosAiReviewTestConfigError,
  CreateScenariosAiReviewTestInputError,
} from '@/lib/create-scenarios/ai/actions/review-test-action';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toClientErrorMessage(error: unknown): string {
  if (
    error instanceof CreateScenariosAiReviewTestInputError ||
    error instanceof CreateScenariosAiReviewTestConfigError
  ) {
    return error.message;
  }

  return toUserFriendlyAiError(error);
}

export async function POST(req: Request) {
  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('ai_review_test');
  }

  try {
    const body = await req.json();
    const result = await executeAiReviewTestFromRequest({
      ...(body && typeof body === 'object' ? body : {}),
      workspaceCode: admin.workspaceCode,
    });

    return NextResponse.json({
      success: true,
      action: 'ai_review_test',
      ...result,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/review-test failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'ai_review_test',
        error: toClientErrorMessage(error),
      },
      { status: toAiReviewTestHttpStatus(error) }
    );
  }
}

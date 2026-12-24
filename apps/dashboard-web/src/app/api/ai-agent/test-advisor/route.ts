import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  buildTestAdvisorResult,
  type SanitizedInteractiveElementDescriptor,
  type TestAdvisorPreparedRequest,
} from '@/lib/ai-agent/services/test-advisor-service';

export async function POST(req: Request) {
  const mutationGuard = enforceBrowserMutationProtection(req);
  if (mutationGuard) {
    return mutationGuard;
  }

  const ctx = await getCreateScenariosAiAdminContext(req);
  if (!ctx.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('test-advisor');
  }

  try {
    const body = await req.json();
    const elements = Array.isArray(body?.elements)
      ? body.elements.filter(isSanitizedElement).slice(0, 40)
      : [];

    if (elements.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Sanitized InteractiveElementDescriptor array is required.',
        },
        { status: 400 }
      );
    }

    const request: TestAdvisorPreparedRequest = {
      projectCode: typeof body.projectCode === 'string' ? body.projectCode : '',
      pageName: typeof body.pageName === 'string' ? body.pageName : '',
      pageUrl: typeof body.pageUrl === 'string' ? body.pageUrl : '',
      userTier: body.userTier === 'power_user' || body.userTier === 'returning' ? body.userTier : 'first_time',
      elements,
      datasetSuggestions: Array.isArray(body.datasetSuggestions) ? body.datasetSuggestions.slice(0, 3) : [],
    };

    const result = buildTestAdvisorResult(request);

    return NextResponse.json({
      success: true,
      data: {
        projectCode: request.projectCode,
        pageName: request.pageName,
        elementCount: request.elements.length,
        recommendations: result.recommendations,
        warnings: result.warnings,
        detectedPatterns: result.detectedPatterns,
      },
    });
  } catch (error) {
    console.error('Test advisor error:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

function isSanitizedElement(value: unknown): value is SanitizedInteractiveElementDescriptor {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    typeof row.tag === 'string' &&
    typeof row.role === 'string' &&
    typeof row.accessibleName === 'string' &&
    typeof row.inputType === 'string' &&
    typeof row.safeSelector === 'string' &&
    typeof row.textHint === 'string' &&
    typeof row.required === 'boolean' &&
    typeof row.disabled === 'boolean' &&
    typeof row.readonly === 'boolean' &&
    typeof row.visible === 'boolean'
  );
}
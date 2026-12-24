import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { buildTestDraftFromPageResult } from '@/lib/create-scenarios/codegen/test-draft-from-page-result';
import { normalizeProjectCode } from '@/lib/create-scenarios/project-workspace';
import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

class CreateScenariosGenerateTestDraftInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosGenerateTestDraftInputError';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeRequestBody(raw: unknown): {
  projectCode: string;
  desiredTestName: string;
  targetUrl?: string;
  reviewedPageResult: Record<string, unknown>;
} {
  if (!isObject(raw)) {
    throw new CreateScenariosGenerateTestDraftInputError('Request body must be an object');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosGenerateTestDraftInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const desiredTestName = asText(raw.desiredTestName);
  if (!desiredTestName) {
    throw new CreateScenariosGenerateTestDraftInputError('desiredTestName wajib diisi.');
  }

  if (!isObject(raw.reviewedPageResult)) {
    throw new CreateScenariosGenerateTestDraftInputError('reviewedPageResult wajib object.');
  }

  return {
    projectCode,
    desiredTestName,
    targetUrl: asText(raw.targetUrl) || undefined,
    reviewedPageResult: raw.reviewedPageResult,
  };
}

function toHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosGenerateTestDraftInputError) return 400;
  return 500;
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('generate_test_draft');
  }

  try {
    const body = await req.json();
    const normalized = normalizeRequestBody(body);
    const draftResult = buildTestDraftFromPageResult({
      projectCode: normalized.projectCode,
      reviewedPageResult: normalized.reviewedPageResult,
      desiredTestName: normalized.desiredTestName,
      targetUrl: normalized.targetUrl,
    });

    return NextResponse.json({
      success: true,
      action: 'generate_test_draft',
      projectCode: normalized.projectCode,
      draftResult,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/generate-test-draft failed', error);
    return NextResponse.json(
      {
        success: false,
        action: 'generate_test_draft',
        error:
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : 'Failed to generate test draft',
      },
      { status: toHttpStatus(error) }
    );
  }
}

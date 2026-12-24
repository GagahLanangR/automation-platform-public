import { describe, expect, it, vi } from 'vitest';

import {
  applyProjectConftestPatchAction,
  CreateScenariosApplyProjectConftestPatchInputError,
  executeApplyProjectConftestPatchFromRequest,
} from '@/lib/create-scenarios/ai/actions/apply-project-conftest-patch-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';

function createReviewedConfigResult() {
  return {
    recommendationType: 'project_patch_suggested',
    status: 'needs_changes',
    summary: 'Sesuaikan fixture base_url di conftest.',
    warnings: ['Gunakan fixture existing agar konsisten.'],
    patchTargetFilePath: 'conftest.py',
    suggestedPatchPreview: {
      filePath: 'conftest.py',
      content: [
        'import pytest',
        '',
        "@pytest.fixture(scope='session')",
        'def base_url():',
        "    return 'https://example.test'",
        '',
      ].join('\n'),
    },
    dbScopeRecommendations: [],
    globalWarnings: [],
  };
}

describe('apply project conftest patch action', () => {
  it('applies conftest patch when payload is valid', async () => {
    const reviewedConfigResult = createReviewedConfigResult();
    const applyWriteMock = vi.fn(async ({ targetFilePath, content }: { targetFilePath: string; content: string }) => ({
      writeStatus: 'written' as const,
      projectCode: 'CRM',
      filePath: targetFilePath,
      bytesWritten: Buffer.byteLength(content, 'utf-8'),
      operationId: 'op-1',
      wroteAt: '2026-01-01T00:00:00.000Z',
    }));

    const result = await applyProjectConftestPatchAction(
      {
        projectCode: 'CRM',
        reviewedConfigResult,
      },
      {
        validateConftestPatchSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'conftest_patch',
            filename: 'conftest.py',
            parser: 'python_ast',
          },
        }),
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CRM',
          filePath: 'conftest.py',
          content: 'import pytest\n',
        })) as any,
        applyWriteWithTrustLayerFn: applyWriteMock as any,
      }
    );

    expect(result.filePath).toBe('conftest.py');
    expect(result.writeStatus).toBe('written');
    expect(result.recommendationType).toBe('project_patch_suggested');
    expect(result.changedLinesCount).toBeGreaterThanOrEqual(0);
    expect(applyWriteMock).toHaveBeenCalledTimes(1);
  });

  it('rejects non-conftest target path', async () => {
    const reviewedConfigResult = {
      ...createReviewedConfigResult(),
      patchTargetFilePath: 'tests/test_login.py',
      suggestedPatchPreview: {
        filePath: 'tests/test_login.py',
        content: 'import pytest\n',
      },
    };

    await expect(
      applyProjectConftestPatchAction(
        {
          projectCode: 'CRM',
          reviewedConfigResult,
        },
        {
          validateConftestPatchSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'conftest_patch',
              filename: 'conftest.py',
              parser: 'python_ast',
            },
          }),
          readWorkerProjectFileFn: vi.fn() as any,
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('fails when conftest syntax is invalid', async () => {
    await expect(
      applyProjectConftestPatchAction(
        {
          projectCode: 'CRM',
          reviewedConfigResult: createReviewedConfigResult(),
        },
        {
          validateConftestPatchSyntaxFn: () => ({
            isValid: false,
            errorMessage: 'SyntaxError: invalid syntax (line 2)',
            details: {
              artifactType: 'conftest_patch',
              filename: 'conftest.py',
              parser: 'python_ast',
            },
          }),
          readWorkerProjectFileFn: vi.fn(async () => ({
            projectCode: 'CRM',
            filePath: 'conftest.py',
            content: 'import pytest\n',
          })) as any,
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('fails when reviewed config status is blocked', async () => {
    await expect(
      executeApplyProjectConftestPatchFromRequest(
        {
          projectCode: 'CRM',
          reviewedConfigResult: {
            ...createReviewedConfigResult(),
            status: 'blocked',
            blockedReason: 'Global runtime constraint.',
          },
        },
        {
          validateConftestPatchSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'conftest_patch',
              filename: 'conftest.py',
              parser: 'python_ast',
            },
          }),
          readWorkerProjectFileFn: vi.fn() as any,
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyProjectConftestPatchInputError);
  });
});

import { describe, expect, it, vi } from 'vitest';

import {
  applyReviewedTestAction,
  CreateScenariosApplyReviewedTestInputError,
  executeApplyReviewedTestFromRequest,
} from '@/lib/create-scenarios/ai/actions/apply-reviewed-test-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';

function createTestDraftResult() {
  return {
    filePath: 'tests/test_login.py',
    targetUrl: 'https://example.test/login',
    generatedContent: [
      'from projects.CRM.pages.login import LoginPage',
      '',
      '',
      'def test_login(page):',
      '    page_object = LoginPage(page)',
      '    page_object.run_generated_steps()',
      '    assert page_object is not None',
      '',
    ].join('\n'),
  };
}

describe('apply reviewed test action', () => {
  it('auto-scaffolds missing tests file before writing reviewed content', async () => {
    const draft = createTestDraftResult();
    const rewritten = [
      'from projects.CRM.pages.login import LoginPage',
      '',
      '',
      'def test_login_success(page, request):',
      '    page_object = LoginPage(page, request)',
      '    page_object.run_generated_steps()',
      '    assert page_object is not None',
      '',
    ].join('\n');

    const applyWriteMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('File tests/test_login.py tidak ditemukan.'))
      .mockResolvedValueOnce({
        writeStatus: 'written' as const,
        projectCode: 'CRM',
        filePath: 'tests/test_login.py',
        bytesWritten: Buffer.byteLength(rewritten, 'utf-8'),
        operationId: 'op-1',
        wroteAt: '2026-01-01T00:00:00.000Z',
      });
    const scaffoldMock = vi.fn(async () => ({
      projectCode: 'CRM',
      pageName: 'test_login',
      targetFolder: 'tests',
      filePath: 'tests/test_login.py',
      createdFile: 'projects/CRM/tests/test_login.py',
      created: true,
    }));

    const result = await applyReviewedTestAction(
      {
        projectCode: 'CRM',
        targetFilePath: 'tests/test_login.py',
        testDraftResult: draft,
        reviewed: {
          status: 'needs_changes',
          summary: 'Buat file test baru lalu apply review.',
          warnings: [],
          rewrittenContent: rewritten,
          content: rewritten,
          suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py'],
          configRecommendations: [],
        },
      },
      {
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
          },
        }),
        applyWriteWithTrustLayerFn: applyWriteMock as any,
        scaffoldWorkerProjectPageFn: scaffoldMock as any,
      }
    );

    expect(result.filePath).toBe('tests/test_login.py');
    expect(result.status).toBe('needs_changes');
    expect(scaffoldMock).toHaveBeenCalledWith({
      projectCode: 'CRM',
      targetFolder: 'tests',
      pageName: 'test_login',
    });
    expect(applyWriteMock).toHaveBeenCalledTimes(2);
    expect(applyWriteMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ createSnapshotBeforeOverwrite: false }),
      }),
      undefined
    );
  });

  it('applies reviewed test content when payload is valid', async () => {
    const draft = createTestDraftResult();
    const rewritten = [
      'from projects.CRM.pages.login import LoginPage',
      '',
      '',
      'def test_login_success(page):',
      '    page_object = LoginPage(page)',
      '    page_object.run_generated_steps()',
      '    assert page_object is not None',
      '',
    ].join('\n');

    const applyWriteMock = vi.fn(async ({ targetFilePath, content }: { targetFilePath: string; content: string }) => ({
      writeStatus: 'written' as const,
      projectCode: 'CRM',
      filePath: targetFilePath,
      bytesWritten: Buffer.byteLength(content, 'utf-8'),
      operationId: 'op-2',
      wroteAt: '2026-01-01T00:00:00.000Z',
    }));

    const result = await applyReviewedTestAction(
      {
        projectCode: 'CRM',
        targetFilePath: 'tests/test_login.py',
        testDraftResult: draft,
        reviewed: {
          status: 'needs_changes',
          summary: 'Perbaiki naming test.',
          warnings: ['Nama test terlalu generik.'],
          rewrittenContent: rewritten,
          content: rewritten,
          suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py'],
          configRecommendations: [],
        },
      },
      {
        validateReviewedTestSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_test',
            filename: 'tests/test_reviewed.py',
            parser: 'python_ast',
          },
        }),
        applyWriteWithTrustLayerFn: applyWriteMock as any,
      }
    );

    expect(result.filePath).toBe('tests/test_login.py');
    expect(result.writeStatus).toBe('written');
    expect(result.status).toBe('needs_changes');
    expect(result.bytesWritten).toBeGreaterThan(0);
    expect(applyWriteMock).toHaveBeenCalledTimes(1);
  });

  it('fails when target path is not tests/*.py', async () => {
    await expect(
      applyReviewedTestAction(
        {
          projectCode: 'CRM',
          targetFilePath: 'pages/login.py',
          testDraftResult: createTestDraftResult(),
          reviewed: {
            status: 'approved',
            summary: 'ok',
            warnings: [],
            content: createTestDraftResult().generatedContent,
            suggestedRelatedFiles: ['tests/test_login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedTestSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_test',
              filename: 'tests/test_reviewed.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyReviewedTestInputError);
  });

  it('fails when syntax validator reports invalid reviewed content', async () => {
    const draft = createTestDraftResult();
    const rewritten = `${draft.generatedContent}\n# invalid`;

    await expect(
      applyReviewedTestAction(
        {
          projectCode: 'CRM',
          targetFilePath: 'tests/test_login.py',
          testDraftResult: draft,
          reviewed: {
            status: 'needs_changes',
            summary: 'Perbaiki syntax',
            warnings: [],
            rewrittenContent: rewritten,
            content: rewritten,
            suggestedRelatedFiles: ['tests/test_login.py', 'pages/login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedTestSyntaxFn: () => ({
            isValid: false,
            errorMessage: 'SyntaxError: invalid syntax (line 3)',
            details: {
              artifactType: 'reviewed_test',
              filename: 'tests/test_reviewed.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('fails closed when reviewed schema is invalid', async () => {
    await expect(
      executeApplyReviewedTestFromRequest(
        {
          projectCode: 'CRM',
          targetFilePath: 'tests/test_login.py',
          testDraftResult: createTestDraftResult(),
          reviewed: {
            status: 'approved',
            warnings: [],
            content: createTestDraftResult().generatedContent,
            suggestedRelatedFiles: ['tests/test_login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedTestSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_test',
              filename: 'tests/test_reviewed.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });
});

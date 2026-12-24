import { describe, expect, it, vi } from 'vitest';

import {
  applyReviewedPageAction,
  executeApplyReviewedPageFromRequest,
  CreateScenariosApplyReviewedPageInputError,
} from '@/lib/create-scenarios/ai/actions/apply-reviewed-page-action';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

function createElement(
  id: string,
  overrides: Partial<InteractiveElementDescriptor> = {}
): InteractiveElementDescriptor {
  return {
    id,
    category: 'Input / Text',
    componentType: 'input-text',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'input',
    type: 'text',
    role: 'textbox',
    name: 'username',
    elementId: '',
    className: '',
    placeholder: 'Username',
    value: '',
    textContent: '',
    ariaLabel: '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: '',
    dataTest: '',
    dataCy: '',
    href: '',
    htmlFor: '',
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: '',
    visible: true,
    nearestContainer: 'document',
    notes: [],
    selectorSuggestions: [],
    bestSelector: "page.locator('input[name=\"username\"]')",
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

function createDraftResult() {
  const draftInput = normalizePageDraftInputFromUiState({
    project: { code: 'CRM', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [createElement('el-1')],
    actions: { 'el-1': 'fill' },
    values: { 'el-1': 'automation_user' },
    options: { 'el-1': [] },
    selectors: { 'el-1': "page.locator('input[name=\"username\"]')" },
  });

  return generatePageDraft(draftInput);
}

describe('apply reviewed page action', () => {
  it('applies reviewed content when payload is valid', async () => {
    const draft = createDraftResult();
    const rewritten = `${draft.generatedContent}\n# reviewed\n`;
    const applyWriteMock = vi.fn(async ({ targetFilePath, content }: { targetFilePath: string; content: string }) => ({
      writeStatus: 'written' as const,
      projectCode: 'CRM',
      filePath: targetFilePath,
      bytesWritten: Buffer.byteLength(content, 'utf-8'),
      operationId: 'op-1',
      wroteAt: '2026-01-01T00:00:00.000Z',
    }));

    const result = await applyReviewedPageAction(
      {
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        pageDraftResult: draft,
        reviewed: {
          status: 'needs_changes',
          summary: 'Perbaiki naming locator.',
          warnings: ['Locator terlalu generik'],
          rewrittenContent: rewritten,
          content: rewritten,
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        },
      },
      {
        validateReviewedPageSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_page',
            filename: 'pages/reviewed_page.py',
            parser: 'python_ast',
          },
        }),
        applyWriteWithTrustLayerFn: applyWriteMock as any,
      }
    );

    expect(result.filePath).toBe('pages/login.py');
    expect(result.writeStatus).toBe('written');
    expect(result.status).toBe('needs_changes');
    expect(result.bytesWritten).toBeGreaterThan(0);
    expect(applyWriteMock).toHaveBeenCalledTimes(1);
  });

  it('preserves raw rewrittenContent from request payload (no trim mismatch)', async () => {
    const draft = createDraftResult();
    const rewrittenWithTrailingNewline = `${draft.generatedContent}\n`;
    const applyWriteMock = vi.fn(async ({ targetFilePath, content }: { targetFilePath: string; content: string }) => ({
      writeStatus: 'written' as const,
      projectCode: 'CRM',
      filePath: targetFilePath,
      bytesWritten: Buffer.byteLength(content, 'utf-8'),
      operationId: 'op-2',
      wroteAt: '2026-01-01T00:00:00.000Z',
    }));

    const result = await executeApplyReviewedPageFromRequest(
      {
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        pageDraftResult: draft,
        reviewed: {
          status: 'needs_changes',
          summary: 'Tambah newline akhir file.',
          warnings: [],
          rewrittenContent: rewrittenWithTrailingNewline,
          content: rewrittenWithTrailingNewline,
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        },
      },
      {
        validateReviewedPageSyntaxFn: () => ({
          isValid: true,
          errorMessage: null,
          details: {
            artifactType: 'reviewed_page',
            filename: 'pages/reviewed_page.py',
            parser: 'python_ast',
          },
        }),
        applyWriteWithTrustLayerFn: applyWriteMock as any,
      }
    );

    expect(result.filePath).toBe('pages/login.py');
    expect(result.status).toBe('needs_changes');
    expect(applyWriteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        content: rewrittenWithTrailingNewline,
      }),
      undefined
    );
  });

  it('fails when target path is not pages/*.py', async () => {
    const draft = createDraftResult();

    await expect(
      applyReviewedPageAction(
        {
          projectCode: 'CRM',
          targetFilePath: 'tests/test_login.py',
          pageDraftResult: draft,
          reviewed: {
            status: 'approved',
            summary: 'ok',
            warnings: [],
            content: draft.generatedContent,
            suggestedRelatedFiles: ['pages/login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedPageSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_page',
              filename: 'pages/reviewed_page.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosApplyReviewedPageInputError);
  });

  it('fails when syntax validator reports invalid reviewed content', async () => {
    const draft = createDraftResult();
    const rewritten = `${draft.generatedContent}\n# reviewed\n`;

    await expect(
      applyReviewedPageAction(
        {
          projectCode: 'CRM',
          targetFilePath: 'pages/login.py',
          pageDraftResult: draft,
          reviewed: {
            status: 'needs_changes',
            summary: 'Perbaiki syntax',
            warnings: [],
            rewrittenContent: rewritten,
            content: rewritten,
            suggestedRelatedFiles: ['pages/login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedPageSyntaxFn: () => ({
            isValid: false,
            errorMessage: 'SyntaxError: invalid syntax (line 3)',
            details: {
              artifactType: 'reviewed_page',
              filename: 'pages/reviewed_page.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });

  it('fails closed when reviewed schema is invalid', async () => {
    const draft = createDraftResult();

    await expect(
      executeApplyReviewedPageFromRequest(
        {
          projectCode: 'CRM',
          targetFilePath: 'pages/login.py',
          pageDraftResult: draft,
          reviewed: {
            status: 'approved',
            warnings: [],
            content: draft.generatedContent,
            suggestedRelatedFiles: ['pages/login.py'],
            configRecommendations: [],
          },
        },
        {
          validateReviewedPageSyntaxFn: () => ({
            isValid: true,
            errorMessage: null,
            details: {
              artifactType: 'reviewed_page',
              filename: 'pages/reviewed_page.py',
              parser: 'python_ast',
            },
          }),
          applyWriteWithTrustLayerFn: vi.fn() as any,
        }
      )
    ).rejects.toBeInstanceOf(CreateScenariosAIResponseValidationError);
  });
});

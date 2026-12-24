import { describe, expect, it } from 'vitest';

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import {
  assertSafeAiReviewResult,
  parseAiReviewResponse,
  toUserFriendlyAiError,
} from '@/lib/create-scenarios/ai/review-result';
import { CreateScenariosAIResponseValidationError } from '@/lib/create-scenarios/ai/errors';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';

function createElement(
  id: string,
  overrides: Partial<InteractiveElementDescriptor> = {}
): InteractiveElementDescriptor {
  return {
    id,
    category: 'Clickable / Action',
    componentType: 'clickable-action',
    isNativeElement: true,
    isCustomComponent: false,
    tag: 'button',
    type: '',
    role: 'button',
    name: '',
    elementId: '',
    className: '',
    placeholder: '',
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
    bestSelector: "page.locator('button')",
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

function createReviewContext() {
  const draftInput = normalizePageDraftInputFromUiState({
    project: { id: '1', code: 'crm', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [createElement('el-1', { name: 'Login Button' })],
    actions: { 'el-1': 'click' },
    values: { 'el-1': '' },
    options: { 'el-1': [] },
    selectors: { 'el-1': "page.locator('#login')" },
  });
  const draftResult = generatePageDraft(draftInput);

  return {
    task: 'review_page' as const,
    draft: {
      draftInput,
      draftResult,
    },
  };
}

describe('create-scenarios AI review result validator', () => {
  it('accepts valid response payload', () => {
    const parsed = parseAiReviewResponse(
      {
        status: 'needs_changes',
        summary: 'Selector perlu distabilkan.',
        warnings: ['Selector dinamis pada tombol login.'],
        rewrittenContent: 'class LoginPage:\n    pass\n',
        suggestedRelatedFiles: ['pages\\login.py', 'tests/test_login.py', 'conftest.py'],
        configRecommendations: ['Gunakan fixture login reusable.'],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.status).toBe('needs_changes');
    expect(parsed.data.suggestedRelatedFiles).toEqual([
      'pages/login.py',
      'tests/test_login.py',
      'conftest.py',
    ]);
  });

  it('accepts provider-style review output aliases without relaxing file path safety', () => {
    const parsed = parseAiReviewResponse(
      {
        task: 'review_test',
        overallStatus: 'needs_changes',
        summary: 'Import path perlu diperbaiki.',
        findings: [
          {
            title: 'Import kurang lengkap',
            message: 'Test memakai import pendek.',
            references: [{ filePath: 'tests/test_login.py' }],
          },
        ],
        recommendations: ['Gunakan full project import path.'],
        content: 'from projects.CRM.pages.login import LoginPage\n\n\ndef test_login(page):\n    assert True\n',
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.status).toBe('needs_changes');
    expect(parsed.data.warnings).toEqual([
      'Import kurang lengkap: Test memakai import pendek.',
    ]);
    expect(parsed.data.suggestedRelatedFiles).toEqual(['tests/test_login.py']);
    expect(parsed.data.configRecommendations).toEqual(['Gunakan full project import path.']);
    expect(parsed.data.rewrittenContent).toContain('from projects.CRM.pages.login import LoginPage');
  });

  it('accepts nested review payloads and common status/content aliases', () => {
    const parsed = parseAiReviewResponse(
      {
        result: {
          overallStatus: 'changes_required',
          summary: 'Test import perlu diselaraskan.',
          warnings: [{ title: 'Import', message: 'Gunakan path project penuh.' }],
          related_files: ['tests/test_login.py'],
          recommendations: [{ title: 'Fixture', recommendation: 'Pertahankan fixture page.' }],
          reviewed: {
            content:
              'from projects.CRM.pages.login import LoginPage\n\n\ndef test_login(page):\n    LoginPage(page)\n',
          },
        },
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.status).toBe('needs_changes');
    expect(parsed.data.warnings).toEqual(['Import: Gunakan path project penuh.']);
    expect(parsed.data.suggestedRelatedFiles).toEqual(['tests/test_login.py']);
    expect(parsed.data.configRecommendations).toEqual(['Fixture: Pertahankan fixture page.']);
    expect(parsed.data.rewrittenContent).toContain('LoginPage(page)');
  });

  it('turns advice-only needs_changes output into a blocked review instead of invalid output', () => {
    const parsed = parseAiReviewResponse(
      {
        task: 'review_test',
        overallStatus: 'needs_changes',
        findings: [
          {
            title: 'Assertion kurang kuat',
            message: 'Tambahkan assertion setelah submit.',
            suggestion: 'Validasi URL dashboard.',
            references: [{ filePath: 'tests/test_login.py' }],
          },
        ],
        recommendations: ['Tambahkan assertion eksplisit.'],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.status).toBe('blocked');
    expect(parsed.data.blockedReason).toContain('rewrittenContent');
    expect(parsed.data.rewrittenContent).toBeUndefined();
    expect(parsed.data.warnings).toEqual([
      'Assertion kurang kuat: Tambahkan assertion setelah submit.: Validasi URL dashboard.',
    ]);
  });

  it('fails when required field is missing', () => {
    const parsed = parseAiReviewResponse(
      {
        status: 'approved',
        warnings: [],
        suggestedRelatedFiles: [],
        configRecommendations: [],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error).toContain('summary');
  });

  it('fails on invalid status', () => {
    const parsed = parseAiReviewResponse(
      {
        status: 'done',
        summary: 'ok',
        warnings: [],
        suggestedRelatedFiles: [],
        configRecommendations: [],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error).toContain('status');
  });

  it('fails on unsafe suggested file path', () => {
    const parsed = parseAiReviewResponse(
      {
        status: 'approved',
        summary: 'ok',
        warnings: [],
        suggestedRelatedFiles: ['../secret.py'],
        configRecommendations: [],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error).toContain('Unsafe suggested related file path');
  });

  it('fails when rewrittenContent is empty for required status', () => {
    const parsed = parseAiReviewResponse(
      {
        status: 'needs_changes',
        summary: 'Perlu perubahan konten.',
        warnings: [],
        rewrittenContent: '   ',
        suggestedRelatedFiles: ['pages/login.py'],
        configRecommendations: [],
      },
      createReviewContext()
    );

    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error).toContain('rewrittenContent');
  });

  it('assert helper throws validation error and maps to user-friendly error', () => {
    const context = createReviewContext();
    expect(() =>
      assertSafeAiReviewResult(
        {
          status: 'needs_changes',
          summary: 'Perlu rewrite.',
          warnings: [],
          rewrittenContent: '',
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        },
        context
      )
    ).toThrow(CreateScenariosAIResponseValidationError);

    try {
      assertSafeAiReviewResult(
        {
          status: 'needs_changes',
          summary: 'Perlu rewrite.',
          warnings: [],
          rewrittenContent: '',
          suggestedRelatedFiles: ['pages/login.py'],
          configRecommendations: [],
        },
        context
      );
    } catch (error) {
      const friendly = toUserFriendlyAiError(error);
      expect(friendly).toContain('AI review output tidak valid');
    }
  });
});

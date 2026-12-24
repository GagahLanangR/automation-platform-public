import { describe, expect, it } from 'vitest';

import { assertSafeAiReviewConfigResult } from '@/lib/create-scenarios/ai/review-config-result';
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
    bestSelector: "page.getByRole('textbox', { name: 'Username' })",
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
    ...overrides,
  };
}

function createContext(allowedPatchTargetFilePaths: readonly string[] = ['conftest.py']) {
  const draftInput = normalizePageDraftInputFromUiState({
    project: { id: '1', code: 'CRM', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [createElement('el-1')],
    actions: { 'el-1': 'fill' },
    values: { 'el-1': 'automation_user' },
    options: { 'el-1': [] },
    selectors: { 'el-1': "page.locator('input[name=\"username\"]')" },
  });
  const draftResult = generatePageDraft(draftInput);

  return {
    task: 'review_config' as const,
    draft: {
      draftInput,
      draftResult,
    },
    allowedSupportFilePaths: ['config/runtime.py'],
    allowedPatchTargetFilePaths,
  };
}

describe('create-scenarios AI review_config result validator', () => {
  it('accepts project patch suggestion with whitelisted target and auto-apply policy', () => {
    const result = assertSafeAiReviewConfigResult(
      {
        status: 'needs_changes',
        decision: 'project_patch_suggested',
        summary: 'Perlu patch conftest agar fixture base_url konsisten.',
        warnings: [],
        rewrittenContent: 'import pytest\n',
        patchTargetFilePath: 'conftest.py',
        suggestedRelatedFiles: ['conftest.py', 'config/runtime.py'],
        configRecommendations: ['Tetap recommendation-first untuk DB scope.'],
        dbScopeRecommendations: [],
        globalWarnings: [],
        autoApplyPolicy: {
          allowAutoApply: false,
          allowedTargets: ['conftest.py'],
          reason: 'Manual apply untuk MVP.',
        },
      },
      createContext(['conftest.py', 'config/runtime.py'])
    );

    expect(result.decision).toBe('project_patch_suggested');
    expect(result.patchTargetFilePath).toBe('conftest.py');
    expect(result.autoApplyPolicy?.allowedTargets).toEqual(['conftest.py']);
  });

  it('accepts nested config review aliases without relaxing patch target safety', () => {
    const result = assertSafeAiReviewConfigResult(
      {
        result: {
          overallStatus: 'changes_required',
          recommendationType: 'project_patch',
          summary: 'Fixture base_url perlu distabilkan.',
          warnings: [{ title: 'Fixture', message: 'Gunakan satu sumber base_url.' }],
          reviewedContent: 'import pytest\n\n@pytest.fixture\ndef base_url():\n    return "https://example.test"\n',
          targetFilePath: 'conftest.py',
          related_files: ['conftest.py'],
          recommendations: [{ title: 'Runtime', recommendation: 'Jangan ubah global config otomatis.' }],
          autoApply: {
            autoApply: false,
            targets: ['conftest.py'],
            reason: 'Tetap manual apply untuk MVP.',
          },
        },
      },
      createContext(['conftest.py'])
    );

    expect(result.status).toBe('needs_changes');
    expect(result.decision).toBe('project_patch_suggested');
    expect(result.patchTargetFilePath).toBe('conftest.py');
    expect(result.warnings).toEqual(['Fixture: Gunakan satu sumber base_url.']);
    expect(result.configRecommendations).toEqual(['Runtime: Jangan ubah global config otomatis.']);
    expect(result.autoApplyPolicy?.allowedTargets).toEqual(['conftest.py']);
  });

  it('turns advice-only config output into a safe global warning when no decision is provided', () => {
    const result = assertSafeAiReviewConfigResult(
      {
        overallStatus: 'blocked',
        summary: 'Butuh review owner runtime.',
        warnings: ['Perubahan global tidak boleh auto-apply.'],
        recommendations: ['Review manual setting shared runtime.'],
      },
      createContext(['conftest.py'])
    );

    expect(result.status).toBe('blocked');
    expect(result.decision).toBe('global_warning_only');
    expect(result.globalWarnings).toEqual(['Perubahan global tidak boleh auto-apply.']);
    expect(result.rewrittenContent).toBeUndefined();
  });

  it('rejects non-whitelisted patch target', () => {
    expect(() =>
      assertSafeAiReviewConfigResult(
        {
          status: 'needs_changes',
          decision: 'project_patch_suggested',
          summary: 'Patch dibutuhkan',
          warnings: [],
          rewrittenContent: 'import pytest\n',
          patchTargetFilePath: 'config/runtime.py',
          suggestedRelatedFiles: ['conftest.py'],
          configRecommendations: [],
          dbScopeRecommendations: [],
          globalWarnings: [],
        },
        createContext(['conftest.py'])
      )
    ).toThrow(CreateScenariosAIResponseValidationError);
  });

  it('rejects no_change decision when rewrittenContent is provided', () => {
    expect(() =>
      assertSafeAiReviewConfigResult(
        {
          status: 'approved',
          decision: 'no_change',
          summary: 'Tidak ada perubahan yang dibutuhkan.',
          warnings: [],
          rewrittenContent: 'import pytest\n',
          suggestedRelatedFiles: ['conftest.py'],
          configRecommendations: [],
          dbScopeRecommendations: [],
          globalWarnings: [],
        },
        createContext()
      )
    ).toThrow(CreateScenariosAIResponseValidationError);
  });

  it('requires non-empty db recommendations for db_scope_recommendation_only', () => {
    expect(() =>
      assertSafeAiReviewConfigResult(
        {
          status: 'approved',
          decision: 'db_scope_recommendation_only',
          summary: 'Perubahan cukup sebagai rekomendasi DB scope.',
          warnings: ['Tidak perlu patch file project.'],
          suggestedRelatedFiles: ['conftest.py'],
          configRecommendations: [],
          dbScopeRecommendations: [],
          globalWarnings: [],
        },
        createContext()
      )
    ).toThrow(CreateScenariosAIResponseValidationError);
  });

  it('accepts global_warning_only with blocked status and warnings', () => {
    const result = assertSafeAiReviewConfigResult(
      {
        status: 'blocked',
        blockedReason: 'Membutuhkan persetujuan shared runtime owner.',
        decision: 'global_warning_only',
        summary: 'Perubahan global terdeteksi dan tidak boleh auto-apply.',
        warnings: ['Konfigurasi global bersifat sensitif.'],
        suggestedRelatedFiles: ['conftest.py'],
        configRecommendations: ['Lakukan review manual oleh owner global runtime.'],
        dbScopeRecommendations: [],
        globalWarnings: ['Jangan melakukan write ke global/shared config dari flow ini.'],
      },
      createContext()
    );

    expect(result.status).toBe('blocked');
    expect(result.decision).toBe('global_warning_only');
    expect(result.globalWarnings).toHaveLength(1);
  });
});

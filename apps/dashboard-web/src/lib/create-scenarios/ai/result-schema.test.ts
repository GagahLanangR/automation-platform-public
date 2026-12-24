import { describe, expect, it } from 'vitest';

import {
  safeParseCreateScenariosAIResponse,
  safeParseCreateScenariosAIResponseAuto,
} from '@/lib/create-scenarios/ai/result-schema';

describe('create-scenarios AI result schema', () => {
  it('parses review_page response', () => {
    const parsed = safeParseCreateScenariosAIResponse('review_page', {
      task: 'review_page',
      overallStatus: 'needs_changes',
      summary: 'Review complete',
      findings: [
        {
          severity: 'high',
          title: 'Selector unstable',
          message: 'Use data-testid selector',
        },
      ],
      selectorAdjustments: [
        {
          elementId: 'el-1',
          suggestedSelector: "page.getByTestId('submit-btn')",
          reason: 'Stable selector',
        },
      ],
      actionAdjustments: [
        {
          elementId: 'el-1',
          suggestedAction: 'click',
          reason: 'Action already valid',
        },
      ],
      riskFlags: ['dynamic-dom'],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.task).toBe('review_page');
    expect(parsed.data.findings.length).toBe(1);
    expect(parsed.data.selectorAdjustments.length).toBe(1);
    expect(parsed.data.actionAdjustments.length).toBe(1);
    expect(parsed.data.riskFlags).toEqual(['dynamic-dom']);
  });

  it('parses review_test response', () => {
    const parsed = safeParseCreateScenariosAIResponse('review_test', {
      task: 'review_test',
      summary: 'Review test done',
      findings: [],
      assertionSuggestions: [
        {
          title: 'URL assertion',
          assertion: "expect(page).to_have_url(/dashboard/)",
          reason: 'Ensure navigation success',
        },
      ],
      fixtureSuggestions: ['use login fixture'],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.task).toBe('review_test');
    expect(parsed.data.assertionSuggestions.length).toBe(1);
  });

  it('parses review_config response', () => {
    const parsed = safeParseCreateScenariosAIResponse('review_config', {
      task: 'review_config',
      summary: 'Config review',
      findings: [],
      configChecks: [
        {
          key: 'conftest_exists',
          status: 'pass',
          message: 'Conftest found',
        },
      ],
      configPatchHints: ['No patch required'],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.task).toBe('review_config');
    expect(parsed.data.configChecks[0]?.status).toBe('pass');
  });

  it('parses edit_mini_assist response', () => {
    const parsed = safeParseCreateScenariosAIResponse('edit_mini_assist', {
      task: 'edit_mini_assist',
      summary: 'Buat method POM',
      findings: [],
      recommendations: ['Review selector sebelum apply'],
      warnings: ['Pastikan locator unik'],
      explanation: 'Saran dibuat untuk file aktif saja.',
      suggestedCode: 'def klik_login(self):\n    self.page.get_by_role("button", name="Login").click()',
      suggestedSelectors: ['self.page.get_by_role("button", name="Login")'],
      possibleActions: ['replace_file', 'insert_at_cursor', 'copy_only'],
      runtimeValueHints: ['Login button harus visible'],
      recommendedApplyMode: 'replace_file',
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.task).toBe('edit_mini_assist');
    expect(parsed.data.suggestedCode).toContain('klik_login');
    expect(parsed.data.possibleActions).toEqual(['replace_file', 'insert_at_cursor', 'copy_only']);
    expect(parsed.data.recommendedApplyMode).toBe('replace_file');
  });

  it('fails when task mismatch', () => {
    const parsed = safeParseCreateScenariosAIResponse('review_page', {
      task: 'review_test',
      summary: 'Mismatch',
      findings: [],
    });

    expect(parsed.success).toBe(false);
  });

  it('auto parse resolves task from payload', () => {
    const parsed = safeParseCreateScenariosAIResponseAuto({
      task: 'review_test',
      summary: 'ok',
      findings: [],
      assertionSuggestions: [],
      fixtureSuggestions: [],
    });

    expect(parsed.success).toBe(true);
  });
});

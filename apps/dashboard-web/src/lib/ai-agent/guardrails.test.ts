import { describe, expect, it } from 'vitest';

import {
  buildSafeFailureExplainerResult,
  isFailureExplainerActionAllowed,
  sanitizeAgentText,
} from './guardrails';
import type { AiFixMultiFileDiagnosis } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

function buildDiagnosis(overrides: Partial<AiFixMultiFileDiagnosis> = {}): AiFixMultiFileDiagnosis {
  return {
    summary: 'Selector button submit tidak ditemukan',
    failureType: 'selector_timeout',
    primaryFilePath: 'tests/login.py',
    candidates: [
      {
        filePath: 'tests/login.py',
        role: 'test',
        reason: 'Locator tombol submit berubah',
        evidence: ['locator timeout'],
        confidence: 'high',
        risk: 'low',
        patchAllowed: true,
        recommendedAction: 'Buka repair flow untuk update selector',
      },
    ],
    recommendedActions: ['Review selector dan generate repair bundle'],
    nonCodeActions: [],
    warnings: [],
    ...overrides,
  };
}

describe('AI agent guardrails', () => {
  it('redacts secrets, raw HTML, absolute paths, long tokens, and stack traces', () => {
    const input = [
      '<input type="password" value="super-secret">',
      'password=super-secret',
      'token: abcdefghijklmnopqrstuvwxyz123456',
      'C:/Users/someone/project/tests/login.py',
      '/home/runner/workspace/tests/login.py',
      'Traceback (most recent call last):',
      'File "C:/Users/someone/project/tests/login.py", line 10, in test_login',
    ].join('\n');

    const output = sanitizeAgentText(input);

    expect(output).toContain('[redacted-html]');
    expect(output).toContain('password: [redacted-secret]');
    expect(output).toContain('token: [redacted-secret]');
    expect(output).toContain('[redacted-path]');
    expect(output).toContain('[redacted-stack-trace]');
    expect(output).not.toContain('super-secret');
    expect(output).not.toContain('C:/Users/someone');
    expect(output).not.toContain('/home/runner/workspace');
    expect(output).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
  });

  it('builds a safe Failure Explainer result with only allowed actions', () => {
    const result = buildSafeFailureExplainerResult(
      buildDiagnosis({
        summary: 'Gagal di C:/Users/someone/project/tests/login.py token=abcdefghijklmnopqrstuvwxyz123456',
        recommendedActions: ['Buka repair flow, jangan auto apply'],
      }),
      { canRerunValidation: true }
    );

    expect(result.narrativeExplanation).toContain('[redacted-path]');
    expect(result.narrativeExplanation).toContain('token: [redacted-secret]');
    expect(result.suggestedActions.map((action) => action.id)).toEqual([
      'START_EXISTING_REPAIR_FLOW',
      'RERUN_VALIDATION',
    ]);
    expect(result.suggestedActions.every((action) => isFailureExplainerActionAllowed(action.id))).toBe(true);
  });

  it('rejects unknown action ids', () => {
    expect(isFailureExplainerActionAllowed('AUTO_APPLY_PATCH')).toBe(false);
    expect(isFailureExplainerActionAllowed('START_EXISTING_REPAIR_FLOW')).toBe(true);
  });
});
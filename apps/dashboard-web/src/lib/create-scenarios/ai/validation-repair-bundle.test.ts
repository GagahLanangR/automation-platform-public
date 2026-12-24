import { describe, expect, it, vi } from 'vitest';

import {
  buildAiFixRepairBundle,
  validateAiFixRepairBundle,
  type BuildAiFixRepairBundleDependencies,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import type { AiFixMultiFileDiagnosis } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

const pageContent = [
  'class MenuPage:',
  '    def run_generated_steps(self):',
  '        self.page.get_by_test_id("menu-product").click()',
].join('\n');

const conftestContent = [
  'import pytest',
  '',
  '@pytest.fixture',
  'def config():',
  '    return {}',
].join('\n');

function buildDiagnosis(): AiFixMultiFileDiagnosis {
  return {
    summary: 'Navigation failure after menu click',
    failureType: 'navigation_wait',
    primaryFilePath: 'pages/menu.py',
    candidates: [
      {
        filePath: 'pages/menu.py',
        role: 'page',
        reason: 'Page click needs safe navigation handling.',
        evidence: ['TimeoutError in pages/menu.py'],
        confidence: 'high',
        risk: 'low',
        patchAllowed: true,
        recommendedAction: 'Add safe wait after click.',
      },
      {
        filePath: 'conftest.py',
        role: 'conftest',
        reason: 'Base URL fixture can influence navigation readiness.',
        evidence: ['config fixture is empty'],
        confidence: 'medium',
        risk: 'medium',
        patchAllowed: true,
        recommendedAction: 'Add guarded base_url config.',
      },
    ],
    recommendedActions: ['Patch page first, then review conftest if navigation remains flaky.'],
    nonCodeActions: [],
    warnings: [],
  };
}

describe('buildAiFixRepairBundle', () => {
  it('builds a read-only bundle with page and conftest patch metadata', async () => {
    const runPatchAction: BuildAiFixRepairBundleDependencies['runPatchAction'] = vi.fn(
      async (input) => ({
        success: true,
        action: 'fix_validation_failure',
        projectCode: input.projectCode,
        filePath: input.filePath,
        summary: 'patched',
        warnings: [],
        sourceContext: {
          usedSelectedCode: false,
          usedFileContent: true,
          usedDomHtml: false,
        },
        suggestion: {
          summary: 'safe patch',
          warnings: [],
          explanation: `Patch proposal for ${input.filePath}`,
          suggestedCode:
            input.filePath === 'conftest.py'
              ? `${conftestContent}\n\nBASE_URL_FALLBACK = "https://example.test"\n`
              : `${pageContent}\n        self.page.wait_for_load_state("domcontentloaded")\n`,
          suggestedSelectors: [],
          possibleActions: ['replace_file'],
          runtimeValueHints: [],
          recommendedApplyMode: 'replace_file',
        },
        providerMeta: { mode: 'llm', attempts: 1, durationMs: 10 },
      })
    );

    const bundle = await buildAiFixRepairBundle(
      {
        workspaceCode: 'democorp',
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_menu.py',
        diagnosis: buildDiagnosis(),
        relatedFiles: [
          { filePath: 'pages/menu.py', content: pageContent, role: 'page' },
          { filePath: 'conftest.py', content: conftestContent, role: 'conftest' },
        ],
      },
      { runPatchAction }
    );

    expect(bundle.task).toBe('ai_fix_multi_file_repair');
    expect(bundle.status).toBe('draft');
    expect(bundle.patches).toHaveLength(2);
    expect(bundle.patches.map((patch) => patch.filePath)).toEqual(['pages/menu.py', 'conftest.py']);
    expect(bundle.patches[0]).toMatchObject({
      filePath: 'pages/menu.py',
      risk: 'low',
      blastRadius: 'minimal',
      changeType: 'fix_navigation',
    });
    expect(bundle.patches[1]).toMatchObject({
      filePath: 'conftest.py',
      risk: 'medium',
      blastRadius: 'moderate',
    });
    expect(bundle.patches[0].originalHash).toMatch(/^[a-f0-9]{64}$/);
    expect(bundle.patches[0].diffPreview).toContain('+');
    expect(validateAiFixRepairBundle(bundle)).toEqual([]);
    expect(runPatchAction).toHaveBeenCalledTimes(2);
  });

  it('does not create code patches for blocked paths', async () => {
    const runPatchAction = vi.fn();
    const diagnosis: AiFixMultiFileDiagnosis = {
      summary: 'Helper failure',
      failureType: 'base_page_helper',
      primaryFilePath: 'helpers/private_secret.py',
      candidates: [
        {
          filePath: 'helpers/private_secret.py',
          role: 'helper',
          reason: 'Helper is outside Phase 2 patch allowlist.',
          evidence: ['traceback points to helper'],
          confidence: 'high',
          risk: 'high',
          patchAllowed: true,
          recommendedAction: 'Manual review only.',
        },
      ],
      recommendedActions: ['Manual review only.'],
      nonCodeActions: [],
      warnings: [],
    };

    const bundle = await buildAiFixRepairBundle(
      {
        workspaceCode: 'democorp',
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_menu.py',
        diagnosis,
        relatedFiles: [
          {
            filePath: 'helpers/private_secret.py',
            content: 'TOKEN = "secret"\n',
            role: 'helper',
          },
        ],
      },
      { runPatchAction }
    );

    expect(bundle.patches).toEqual([]);
    expect(bundle.nonCodeActions[0]).toMatchObject({
      type: 'manual_review',
      priority: 'medium',
    });
    expect(runPatchAction).not.toHaveBeenCalled();
  });
});

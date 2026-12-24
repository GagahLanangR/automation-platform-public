import { describe, expect, it } from 'vitest';

import {
  extractValidationFailurePathCandidates,
  normalizeValidationFailurePathCandidate,
  prioritizeValidationAiFixTargets,
} from '@/components/create-scenarios/validation-ai-fix-target';

describe('validation-ai-fix-target', () => {
  it('normalizes worker traceback paths to project-relative files', () => {
    expect(
      normalizeValidationFailurePathCandidate(
        '/opt/automation-platform/workspaces/democorp/projects/SHOP/pages/landing_page.py:42',
        'SHOP'
      )
    ).toBe('pages/landing_page.py');

    expect(
      normalizeValidationFailurePathCandidate(
        'C:\\runner\\projects\\SHOP\\tests\\test_landing_page.py:11:3',
        'SHOP'
      )
    ).toBe('tests/test_landing_page.py');
  });

  it('extracts path candidates from traceback and dotted imports', () => {
    const text = [
      'File "/opt/workspaces/democorp/projects/SHOP/tests/test_landing_page.py", line 8',
      'File "/opt/workspaces/democorp/projects/SHOP/pages/landing_page.py", line 16',
      'from projects.SHOP.pages.landing_page import LandingPagePage',
    ].join('\n');

    expect(extractValidationFailurePathCandidates(text, 'SHOP')).toEqual([
      'tests/test_landing_page.py',
      'pages/landing_page.py',
    ]);
  });

  it('prioritizes the deepest traceback file before fallback test target', () => {
    const text = [
      'File "/opt/projects/SHOP/tests/test_landing_page.py", line 8',
      'File "/opt/projects/SHOP/pages/landing_page.py", line 16',
    ].join('\n');

    expect(
      prioritizeValidationAiFixTargets({
        fallbackTargetPath: 'tests/test_landing_page.py',
        failureText: text,
        projectCode: 'SHOP',
        relatedPaths: ['pages/landing_page.py'],
      })
    ).toEqual(['pages/landing_page.py', 'tests/test_landing_page.py']);
  });
});

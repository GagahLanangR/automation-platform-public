import { describe, expect, it } from 'vitest';

import {
  buildStepOneUrlCandidates,
  shouldBlockStepOneWithoutTargetUrl,
} from './step1-url-selection';

describe('step1-url-selection', () => {
  it('deduplicates URL candidates while preserving source priority', () => {
    const candidates = buildStepOneUrlCandidates({
      projectRuntimeUrl: 'https://example.test/app/',
      editorDetectedTargetUrl: 'https://example.test/app',
      manualTargetUrl: 'https://manual.example.test',
    });

    expect(candidates).toEqual([
      expect.objectContaining({
        id: 'project_runtime',
        label: 'URL Project',
        value: 'https://example.test/app/',
      }),
      expect.objectContaining({
        id: 'manual_override',
        label: 'Override manual',
        value: 'https://manual.example.test',
      }),
    ]);
  });

  it('blocks create flows when the selected project has no active target URL', () => {
    expect(
      shouldBlockStepOneWithoutTargetUrl({
        flowMode: 'create_scenario',
        selectedProjectId: 'module-shop',
        activeTargetUrl: '',
        isStarterSeedProjectActive: false,
      })
    ).toBe(true);

    expect(
      shouldBlockStepOneWithoutTargetUrl({
        flowMode: 'generate_test_from_existing_page',
        selectedProjectId: 'module-shop',
        activeTargetUrl: '',
        isStarterSeedProjectActive: false,
      })
    ).toBe(true);
  });

  it('does not block edit-only flow or flows with a resolved target URL', () => {
    expect(
      shouldBlockStepOneWithoutTargetUrl({
        flowMode: 'edit_existing_file',
        selectedProjectId: 'module-shop',
        activeTargetUrl: '',
        isStarterSeedProjectActive: false,
      })
    ).toBe(false);

    expect(
      shouldBlockStepOneWithoutTargetUrl({
        flowMode: 'create_scenario',
        selectedProjectId: 'module-shop',
        activeTargetUrl: 'https://example.test',
        isStarterSeedProjectActive: false,
      })
    ).toBe(false);
  });
});

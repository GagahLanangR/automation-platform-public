import { describe, expect, it, vi } from 'vitest';

import {
  isAutoScenarioAutoFixLoopEnabled,
  resolveAutoScenarioAutoFixMaxAttempts,
  resolveMaxFixAttempts,
  runAutoScenarioValidationFixLoop,
  type AutoScenarioFixLoopDeps,
  type AutoScenarioLoopAutoFixResult,
  type AutoScenarioLoopSmokeResult,
} from '@/lib/create-scenarios/ai/auto-scenario-validation-fix-loop';

function smoke(
  status: AutoScenarioLoopSmokeResult['status'],
  exitCode: number | null = status === 'passed' ? 0 : 1
): AutoScenarioLoopSmokeResult {
  return { status, exitCode, stdout: `stdout:${status}`, stderr: '' };
}

function buildDeps(config: {
  smokeResults: AutoScenarioLoopSmokeResult[];
  autoFixResults?: Array<AutoScenarioLoopAutoFixResult | null>;
}) {
  let smokeIndex = 0;
  let fixIndex = 0;
  const written: Array<{ filePath: string; content: string }> = [];

  const deps: AutoScenarioFixLoopDeps = {
    createTempTestFile: vi.fn(async () => 'tests/test_autofix_tmp.py'),
    writeTempTestFile: vi.fn(async (filePath: string, content: string) => {
      written.push({ filePath, content });
    }),
    deleteTempTestFile: vi.fn(async () => {}),
    runSmokeTest: vi.fn(async () => {
      const result = config.smokeResults[smokeIndex] ?? smoke('failed');
      smokeIndex += 1;
      return result;
    }),
    autoFix: vi.fn(async () => {
      const result = config.autoFixResults?.[fixIndex] ?? null;
      fixIndex += 1;
      return result;
    }),
  };

  return { deps, written };
}

describe('runAutoScenarioValidationFixLoop', () => {
  it('passes on first run without calling auto-fix', async () => {
    const { deps } = buildDeps({ smokeResults: [smoke('passed')] });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'def test_x():\n    pass\n', maxFixAttempts: 2 },
      deps
    );

    expect(result.ran).toBe(true);
    expect(result.finalStatus).toBe('passed');
    expect(result.contentChanged).toBe(false);
    expect(result.fixAttemptsUsed).toBe(0);
    expect(result.attempts).toHaveLength(1);
    expect(deps.autoFix).not.toHaveBeenCalled();
    expect(deps.deleteTempTestFile).toHaveBeenCalledTimes(1);
  });

  it('auto-fixes a failing test and passes on the second run', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('passed')],
      autoFixResults: [{ fixedTest: 'FIXED', changedFiles: ['test_file'], explanation: 'patched selector' }],
    });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'ORIGINAL', maxFixAttempts: 2 },
      deps
    );

    expect(result.finalStatus).toBe('passed');
    expect(result.finalContent).toBe('FIXED');
    expect(result.contentChanged).toBe(true);
    expect(result.fixAttemptsUsed).toBe(1);
    expect(result.attempts).toHaveLength(2);
    expect(deps.autoFix).toHaveBeenCalledTimes(1);
  });

  it('stops after the max fix budget when still failing', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('failed'), smoke('failed')],
      autoFixResults: [
        { fixedTest: 'v2', changedFiles: ['test_file'] },
        { fixedTest: 'v3', changedFiles: ['test_file'] },
        { fixedTest: 'v4', changedFiles: ['test_file'] },
      ],
    });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'v1', maxFixAttempts: 2 },
      deps
    );

    expect(result.finalStatus).toBe('failed');
    expect(result.fixAttemptsUsed).toBe(2);
    // 3 validation runs (initial + after each of the 2 fixes)
    expect(result.attempts).toHaveLength(3);
    expect(deps.runSmokeTest).toHaveBeenCalledTimes(3);
    expect(deps.autoFix).toHaveBeenCalledTimes(2);
    expect(result.finalContent).toBe('v3');
  });

  it('discards a proposed page-object change (test-only) but keeps the test fix', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('passed')],
      autoFixResults: [{ fixedTest: 'FIXED', changedFiles: ['test_file', 'page_object'] }],
    });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'ORIGINAL', maxFixAttempts: 2 },
      deps
    );

    expect(result.finalStatus).toBe('passed');
    expect(result.finalContent).toBe('FIXED');
    expect(result.attempts[0]?.discardedPageChange).toBe(true);
    expect(result.warnings.some((w) => w.includes('page object'))).toBe(true);
  });

  it('stops when auto-fix returns null or unchanged content', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('failed')],
      autoFixResults: [null],
    });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'ORIGINAL', maxFixAttempts: 2 },
      deps
    );

    expect(result.finalStatus).toBe('failed');
    expect(result.fixAttemptsUsed).toBe(0);
    expect(result.attempts).toHaveLength(1);
    // auto-fix returned null → we must not run the test again
    expect(deps.runSmokeTest).toHaveBeenCalledTimes(1);
    expect(result.contentChanged).toBe(false);
  });

  it('skips entirely on empty content', async () => {
    const { deps } = buildDeps({ smokeResults: [] });

    const result = await runAutoScenarioValidationFixLoop({ testContent: '   ' }, deps);

    expect(result.ran).toBe(false);
    expect(result.finalStatus).toBe('skipped');
    expect(deps.createTempTestFile).not.toHaveBeenCalled();
    expect(deps.runSmokeTest).not.toHaveBeenCalled();
  });

  it('validates once with no fixes when maxFixAttempts is 0', async () => {
    const { deps } = buildDeps({ smokeResults: [smoke('failed')] });

    const result = await runAutoScenarioValidationFixLoop(
      { testContent: 'ORIGINAL', maxFixAttempts: 0 },
      deps
    );

    expect(result.finalStatus).toBe('failed');
    expect(result.fixAttemptsUsed).toBe(0);
    expect(deps.autoFix).not.toHaveBeenCalled();
    expect(deps.runSmokeTest).toHaveBeenCalledTimes(1);
  });

  it('always cleans up the temp file even when the smoke runner throws', async () => {
    const { deps } = buildDeps({ smokeResults: [] });
    (deps.runSmokeTest as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('pytest boom'));

    const result = await runAutoScenarioValidationFixLoop({ testContent: 'ORIGINAL' }, deps);

    expect(result.finalStatus).toBe('error');
    expect(deps.deleteTempTestFile).toHaveBeenCalledTimes(1);
    expect(result.warnings.some((w) => w.includes('pytest boom'))).toBe(true);
  });
});

describe('resolveMaxFixAttempts', () => {
  it('defaults to 2 and clamps to [0, 3]', () => {
    expect(resolveMaxFixAttempts(undefined)).toBe(2);
    expect(resolveMaxFixAttempts(Number.NaN)).toBe(2);
    expect(resolveMaxFixAttempts(-5)).toBe(0);
    expect(resolveMaxFixAttempts(10)).toBe(3);
    expect(resolveMaxFixAttempts(1)).toBe(1);
  });
});

describe('auto-fix loop env config', () => {
  it('is disabled by default and enabled by common truthy values', () => {
    expect(isAutoScenarioAutoFixLoopEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isAutoScenarioAutoFixLoopEnabled({ AUTO_SCENARIO_AUTOFIX_ENABLED: 'false' } as NodeJS.ProcessEnv)).toBe(false);
    for (const value of ['1', 'true', 'YES', 'on']) {
      expect(
        isAutoScenarioAutoFixLoopEnabled({ AUTO_SCENARIO_AUTOFIX_ENABLED: value } as NodeJS.ProcessEnv)
      ).toBe(true);
    }
  });

  it('resolves max attempts from env with default 2', () => {
    expect(resolveAutoScenarioAutoFixMaxAttempts({} as NodeJS.ProcessEnv)).toBe(2);
    expect(
      resolveAutoScenarioAutoFixMaxAttempts({ AUTO_SCENARIO_AUTOFIX_MAX_ATTEMPTS: '3' } as NodeJS.ProcessEnv)
    ).toBe(3);
    expect(
      resolveAutoScenarioAutoFixMaxAttempts({ AUTO_SCENARIO_AUTOFIX_MAX_ATTEMPTS: '99' } as NodeJS.ProcessEnv)
    ).toBe(3);
    expect(
      resolveAutoScenarioAutoFixMaxAttempts({ AUTO_SCENARIO_AUTOFIX_MAX_ATTEMPTS: 'abc' } as NodeJS.ProcessEnv)
    ).toBe(2);
  });
});

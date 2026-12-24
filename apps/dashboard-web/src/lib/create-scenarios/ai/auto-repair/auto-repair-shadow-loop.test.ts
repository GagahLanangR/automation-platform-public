import { describe, expect, it, vi } from 'vitest';

import {
  isAutoRepairShadowEnabled,
  resolveAutoRepairDailyQuota,
  resolveAutoRepairMaxAttempts,
  resolveAutoRepairRequiredConsecutivePasses,
} from '@/lib/create-scenarios/ai/auto-repair/auto-repair-config';
import {
  resolveMaxFixAttempts,
  resolveRequiredConsecutivePasses,
  runAutoRepairShadowLoop,
  type AutoRepairAutoFixResult,
  type AutoRepairShadowDeps,
  type AutoRepairSmokeResult,
} from '@/lib/create-scenarios/ai/auto-repair/auto-repair-shadow-loop';

function smoke(
  status: AutoRepairSmokeResult['status'],
  exitCode: number | null = status === 'passed' ? 0 : 1
): AutoRepairSmokeResult {
  return { status, exitCode, stdout: `stdout:${status}`, stderr: '' };
}

function buildDeps(config: {
  smokeResults: AutoRepairSmokeResult[];
  autoFixResults?: Array<AutoRepairAutoFixResult | null>;
}) {
  let smokeIndex = 0;
  let fixIndex = 0;
  const written: Array<{ filePath: string; content: string }> = [];

  const deps: AutoRepairShadowDeps = {
    createTempTestFile: vi.fn(async () => 'tests/test_auto_repair_tmp.py'),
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

const TEST_SRC = 'def test_x():\n    pass\n';

describe('runAutoRepairShadowLoop', () => {
  it('reports "transient" when the sandbox passes the required consecutive runs with no fix', async () => {
    const { deps } = buildDeps({ smokeResults: [smoke('passed'), smoke('passed')] });

    const result = await runAutoRepairShadowLoop({ testContent: TEST_SRC }, deps);

    expect(result.ran).toBe(true);
    expect(result.finalStatus).toBe('transient');
    expect(result.fixAttemptsUsed).toBe(0);
    expect(result.consecutivePassesAchieved).toBe(2);
    expect(result.wouldChangeTest).toBe(false);
    expect(deps.autoFix).not.toHaveBeenCalled();
    expect(deps.deleteTempTestFile).toHaveBeenCalledTimes(1);
  });

  it('reports "would_repair" after one fix that passes twice consecutively', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('passed'), smoke('passed')],
      autoFixResults: [{ fixedTest: 'FIXED', changedFiles: ['test_file'], explanation: 'patched' }],
    });

    const result = await runAutoRepairShadowLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('would_repair');
    expect(result.fixAttemptsUsed).toBe(1);
    expect(result.wouldChangeTest).toBe(true);
    expect(result.wouldBeTestContent).toBe('FIXED');
    expect(result.wouldChangePageObject).toBe(false);
    expect(deps.autoFix).toHaveBeenCalledTimes(1);
  });

  it('does not count a flaky green (pass then fail) as stable; keeps fixing within budget', async () => {
    const { deps } = buildDeps({
      smokeResults: [
        smoke('failed'), // round 1
        smoke('passed'), // round 2, run 1
        smoke('failed'), // round 2, run 2 -> not stable
        smoke('passed'), // round 3, run 1
        smoke('passed'), // round 3, run 2 -> stable
      ],
      autoFixResults: [
        { fixedTest: 'FIX1', changedFiles: ['test_file'] },
        { fixedTest: 'FIX2', changedFiles: ['test_file'] },
      ],
    });

    const result = await runAutoRepairShadowLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('would_repair');
    expect(result.fixAttemptsUsed).toBe(2);
    expect(result.wouldBeTestContent).toBe('FIX2');
    expect(deps.autoFix).toHaveBeenCalledTimes(2);
  });

  it('reports "unrepairable" when the fix budget is exhausted', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('failed')],
      autoFixResults: [{ fixedTest: 'FIX1', changedFiles: ['test_file'] }],
    });

    const result = await runAutoRepairShadowLoop(
      { testContent: TEST_SRC, maxFixAttempts: 1 },
      deps
    );

    expect(result.finalStatus).toBe('unrepairable');
    expect(result.fixAttemptsUsed).toBe(1);
    expect(result.warnings.some((w) => w.includes('percobaan auto-fix'))).toBe(true);
  });

  it('stops as "unrepairable" when auto-fix returns no usable change', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed')],
      autoFixResults: [null],
    });

    const result = await runAutoRepairShadowLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('unrepairable');
    expect(result.fixAttemptsUsed).toBe(0);
    expect(result.attempts.at(-1)?.autoFixApplied).toBe(false);
    expect(result.warnings.some((w) => w.includes('tidak menghasilkan perubahan'))).toBe(true);
  });

  it('records a proposed page-object change but does not apply it (shadow test-only)', async () => {
    const { deps } = buildDeps({
      smokeResults: [smoke('failed'), smoke('passed'), smoke('passed')],
      autoFixResults: [
        { fixedTest: 'FIXED', fixedPageObject: 'POM2', changedFiles: ['test_file', 'page_object'] },
      ],
    });

    const result = await runAutoRepairShadowLoop(
      { testContent: TEST_SRC, pageObjectContent: 'POM1' },
      deps
    );

    expect(result.finalStatus).toBe('would_repair');
    expect(result.wouldChangePageObject).toBe(true);
    expect(result.warnings.some((w) => w.includes('page object'))).toBe(true);
  });

  it('skips empty content without touching the filesystem', async () => {
    const { deps } = buildDeps({ smokeResults: [] });

    const result = await runAutoRepairShadowLoop({ testContent: '   ' }, deps);

    expect(result.ran).toBe(false);
    expect(result.finalStatus).toBe('skipped');
    expect(deps.createTempTestFile).not.toHaveBeenCalled();
    expect(deps.runSmokeTest).not.toHaveBeenCalled();
  });

  it('treats a single required pass when configured', async () => {
    const { deps } = buildDeps({ smokeResults: [smoke('passed')] });

    const result = await runAutoRepairShadowLoop(
      { testContent: TEST_SRC, requiredConsecutivePasses: 1 },
      deps
    );

    expect(result.finalStatus).toBe('transient');
    expect(result.consecutivePassesAchieved).toBe(1);
    expect(deps.runSmokeTest).toHaveBeenCalledTimes(1);
  });

  it('cleans up the temp file even when the smoke run throws', async () => {
    const deleteTempTestFile = vi.fn(async () => {});
    const deps: AutoRepairShadowDeps = {
      createTempTestFile: vi.fn(async () => 'tests/test_auto_repair_tmp.py'),
      writeTempTestFile: vi.fn(async () => {}),
      deleteTempTestFile,
      runSmokeTest: vi.fn(async () => {
        throw new Error('pytest spawn failed');
      }),
      autoFix: vi.fn(async () => null),
    };

    const result = await runAutoRepairShadowLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('error');
    expect(result.warnings.some((w) => w.includes('Loop auto-repair error'))).toBe(true);
    expect(deleteTempTestFile).toHaveBeenCalledTimes(1);
  });
});

describe('resolveMaxFixAttempts', () => {
  it('defaults to 3 and clamps to [0, 3]', () => {
    expect(resolveMaxFixAttempts(undefined)).toBe(3);
    expect(resolveMaxFixAttempts(Number.NaN)).toBe(3);
    expect(resolveMaxFixAttempts(-2)).toBe(0);
    expect(resolveMaxFixAttempts(9)).toBe(3);
    expect(resolveMaxFixAttempts(2)).toBe(2);
  });
});

describe('resolveRequiredConsecutivePasses', () => {
  it('defaults to 2 and clamps to [1, 3]', () => {
    expect(resolveRequiredConsecutivePasses(undefined)).toBe(2);
    expect(resolveRequiredConsecutivePasses(0)).toBe(1);
    expect(resolveRequiredConsecutivePasses(9)).toBe(3);
    expect(resolveRequiredConsecutivePasses(3)).toBe(3);
  });
});

describe('auto-repair config', () => {
  it('is disabled unless SCENARIO_AUTO_REPAIR_SHADOW_ENABLED is truthy', () => {
    expect(isAutoRepairShadowEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isAutoRepairShadowEnabled({ SCENARIO_AUTO_REPAIR_SHADOW_ENABLED: 'true' } as NodeJS.ProcessEnv)
    ).toBe(true);
    expect(
      isAutoRepairShadowEnabled({ SCENARIO_AUTO_REPAIR_SHADOW_ENABLED: 'off' } as NodeJS.ProcessEnv)
    ).toBe(false);
  });

  it('resolves max attempts / required passes from env with clamping', () => {
    expect(resolveAutoRepairMaxAttempts({} as NodeJS.ProcessEnv)).toBe(3);
    expect(
      resolveAutoRepairMaxAttempts({ SCENARIO_AUTO_REPAIR_MAX_ATTEMPTS: '2' } as NodeJS.ProcessEnv)
    ).toBe(2);
    expect(
      resolveAutoRepairMaxAttempts({ SCENARIO_AUTO_REPAIR_MAX_ATTEMPTS: '99' } as NodeJS.ProcessEnv)
    ).toBe(3);
    expect(resolveAutoRepairRequiredConsecutivePasses({} as NodeJS.ProcessEnv)).toBe(2);
    expect(
      resolveAutoRepairRequiredConsecutivePasses({
        SCENARIO_AUTO_REPAIR_REQUIRE_CONSECUTIVE_PASSES: '1',
      } as NodeJS.ProcessEnv)
    ).toBe(1);
  });

  it('resolves daily quota with a default of 10 and sane bounds', () => {
    expect(resolveAutoRepairDailyQuota({} as NodeJS.ProcessEnv)).toBe(10);
    expect(
      resolveAutoRepairDailyQuota({ SCENARIO_AUTO_REPAIR_DAILY_QUOTA: '0' } as NodeJS.ProcessEnv)
    ).toBe(0);
    expect(
      resolveAutoRepairDailyQuota({ SCENARIO_AUTO_REPAIR_DAILY_QUOTA: '25' } as NodeJS.ProcessEnv)
    ).toBe(25);
    expect(
      resolveAutoRepairDailyQuota({ SCENARIO_AUTO_REPAIR_DAILY_QUOTA: 'abc' } as NodeJS.ProcessEnv)
    ).toBe(10);
    expect(
      resolveAutoRepairDailyQuota({ SCENARIO_AUTO_REPAIR_DAILY_QUOTA: '999999' } as NodeJS.ProcessEnv)
    ).toBe(1000);
  });
});

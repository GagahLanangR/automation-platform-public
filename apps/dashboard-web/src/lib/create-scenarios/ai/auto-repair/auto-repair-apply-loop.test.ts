import { describe, expect, it, vi } from 'vitest';

import {
  runAutoRepairApplyLoop,
  type AutoRepairApplyAutoFixResult,
  type AutoRepairApplyDeps,
  type AutoRepairImporterVerdict,
} from '@/lib/create-scenarios/ai/auto-repair/auto-repair-apply-loop';
import type { AutoRepairSmokeResult } from '@/lib/create-scenarios/ai/auto-repair/auto-repair-shadow-loop';

type SmokeStep = AutoRepairSmokeResult | 'THROW';

function smoke(
  status: AutoRepairSmokeResult['status'],
  exitCode: number | null = status === 'passed' ? 0 : 1
): AutoRepairSmokeResult {
  return { status, exitCode, stdout: `stdout:${status}`, stderr: '' };
}

function buildDeps(config: {
  smokeResults: SmokeStep[];
  autoFixResults?: Array<AutoRepairApplyAutoFixResult | null>;
  importerVerdict?: AutoRepairImporterVerdict;
  withPom?: boolean;
}) {
  let smokeIndex = 0;
  let fixIndex = 0;
  const calls = {
    writeTest: [] as string[],
    writePom: [] as string[],
    restoreTest: 0,
    restorePom: 0,
    revalidate: 0,
  };

  const deps: AutoRepairApplyDeps = {
    runSmokeTest: vi.fn(async () => {
      const step = config.smokeResults[smokeIndex] ?? smoke('failed');
      smokeIndex += 1;
      if (step === 'THROW') throw new Error('pytest spawn failed');
      return step;
    }),
    autoFix: vi.fn(async () => {
      const result = config.autoFixResults?.[fixIndex] ?? null;
      fixIndex += 1;
      return result;
    }),
    writeTest: vi.fn(async (content: string) => {
      calls.writeTest.push(content);
    }),
    restoreTest: vi.fn(async () => {
      calls.restoreTest += 1;
    }),
  };

  if (config.withPom) {
    deps.writePageObject = vi.fn(async (content: string) => {
      calls.writePom.push(content);
    });
    deps.restorePageObject = vi.fn(async () => {
      calls.restorePom += 1;
    });
    deps.revalidateImporters = vi.fn(async () => {
      calls.revalidate += 1;
      return config.importerVerdict ?? { allPassed: true, checked: 2, regressed: [] };
    });
  }

  return { deps, calls };
}

const TEST_SRC = 'def test_x():\n    pass\n';

describe('runAutoRepairApplyLoop', () => {
  it('reports transient_no_change when the real test already passes, writing nothing', async () => {
    const { deps, calls } = buildDeps({ smokeResults: [smoke('passed'), smoke('passed')] });

    const result = await runAutoRepairApplyLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('transient_no_change');
    expect(result.applied).toBe(false);
    expect(calls.writeTest).toHaveLength(0);
    expect(result.restoredToOriginal).toBe(false);
    expect(deps.autoFix).not.toHaveBeenCalled();
  });

  it('applies a test-only fix and keeps it when stable', async () => {
    const { deps, calls } = buildDeps({
      smokeResults: [smoke('failed'), smoke('passed'), smoke('passed')],
      autoFixResults: [{ fixedTest: 'FIXED', changedFiles: ['test_file'] }],
    });

    const result = await runAutoRepairApplyLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('applied');
    expect(result.applied).toBe(true);
    expect(result.appliedTestContent).toBe('FIXED');
    expect(result.pageObjectChanged).toBe(false);
    expect(calls.writeTest).toEqual(['FIXED']);
    expect(calls.restoreTest).toBe(0);
  });

  it('does not apply a POM-requiring fix when POM apply is disabled', async () => {
    const { deps, calls } = buildDeps({
      smokeResults: [smoke('failed')],
      autoFixResults: [
        { fixedTest: 'FIXED', fixedPageObject: 'POM2', changedFiles: ['test_file', 'page_object'] },
      ],
    });

    const result = await runAutoRepairApplyLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('pom_change_required');
    expect(result.applied).toBe(false);
    expect(calls.writeTest).toHaveLength(0);
    expect(result.restoredToOriginal).toBe(false);
  });

  it('applies a test+POM fix when enabled and importers still pass', async () => {
    const { deps, calls } = buildDeps({
      withPom: true,
      importerVerdict: { allPassed: true, checked: 3, regressed: [] },
      smokeResults: [smoke('failed'), smoke('passed'), smoke('passed')],
      autoFixResults: [
        { fixedTest: 'FIXED', fixedPageObject: 'POM2', changedFiles: ['test_file', 'page_object'] },
      ],
    });

    const result = await runAutoRepairApplyLoop(
      { testContent: TEST_SRC, pageObjectContent: 'POM1', allowPageObjectApply: true },
      deps
    );

    expect(result.finalStatus).toBe('applied');
    expect(result.pageObjectChanged).toBe(true);
    expect(result.appliedPageObjectContent).toBe('POM2');
    expect(calls.writeTest).toEqual(['FIXED']);
    expect(calls.writePom).toEqual(['POM2']);
    expect(calls.revalidate).toBe(1);
    expect(calls.restoreTest).toBe(0);
    expect(calls.restorePom).toBe(0);
  });

  it('rolls back a POM change that regresses importing tests', async () => {
    const { deps, calls } = buildDeps({
      withPom: true,
      importerVerdict: { allPassed: false, checked: 3, regressed: ['tests/test_other.py'] },
      smokeResults: [smoke('failed')],
      autoFixResults: [
        { fixedTest: 'FIXED', fixedPageObject: 'POM2', changedFiles: ['test_file', 'page_object'] },
      ],
    });

    const result = await runAutoRepairApplyLoop(
      { testContent: TEST_SRC, pageObjectContent: 'POM1', allowPageObjectApply: true },
      deps
    );

    expect(result.finalStatus).toBe('importer_regression');
    expect(result.applied).toBe(false);
    expect(result.pageObjectChanged).toBe(false);
    expect(result.restoredToOriginal).toBe(true);
    expect(calls.restoreTest).toBe(1);
    expect(calls.restorePom).toBe(1);
    expect(result.importerCheck?.regressed).toEqual(['tests/test_other.py']);
  });

  it('rolls back to original when the fix budget is exhausted', async () => {
    const { deps, calls } = buildDeps({
      smokeResults: [smoke('failed'), smoke('failed')],
      autoFixResults: [{ fixedTest: 'FIX1', changedFiles: ['test_file'] }],
    });

    const result = await runAutoRepairApplyLoop(
      { testContent: TEST_SRC, maxFixAttempts: 1 },
      deps
    );

    expect(result.finalStatus).toBe('unrepairable');
    expect(result.applied).toBe(false);
    expect(calls.writeTest).toEqual(['FIX1']);
    expect(result.restoredToOriginal).toBe(true);
    expect(calls.restoreTest).toBe(1);
  });

  it('stops as unrepairable without writing when no usable fix is produced', async () => {
    const { deps, calls } = buildDeps({
      smokeResults: [smoke('failed')],
      autoFixResults: [null],
    });

    const result = await runAutoRepairApplyLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('unrepairable');
    expect(calls.writeTest).toHaveLength(0);
    expect(result.restoredToOriginal).toBe(false);
  });

  it('restores the applied write when a later smoke run throws', async () => {
    const { deps, calls } = buildDeps({
      smokeResults: [smoke('failed'), 'THROW'],
      autoFixResults: [{ fixedTest: 'FIX1', changedFiles: ['test_file'] }],
    });

    const result = await runAutoRepairApplyLoop({ testContent: TEST_SRC }, deps);

    expect(result.finalStatus).toBe('error');
    expect(calls.writeTest).toEqual(['FIX1']);
    expect(result.restoredToOriginal).toBe(true);
    expect(calls.restoreTest).toBe(1);
  });

  it('skips empty content', async () => {
    const { deps, calls } = buildDeps({ smokeResults: [] });

    const result = await runAutoRepairApplyLoop({ testContent: '   ' }, deps);

    expect(result.ran).toBe(false);
    expect(result.finalStatus).toBe('skipped');
    expect(deps.runSmokeTest).not.toHaveBeenCalled();
    expect(calls.writeTest).toHaveLength(0);
  });
});

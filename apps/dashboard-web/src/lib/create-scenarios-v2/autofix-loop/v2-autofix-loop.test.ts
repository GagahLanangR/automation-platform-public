import { describe, expect, it, vi } from 'vitest';

import {
  isV2AutoFixLoopEnabled,
  resolveV2AutoFixMaxIterations,
  resolveV2AutoFixMaxIterationsFromEnv,
  runV2AutoFixLoop,
  type V2AutoFixLoopDeps,
  type V2AutoFixValidationResult,
} from './v2-autofix-loop';

const baseInput = { testContent: 'def test_x():\n    pass\n', pageObjectContent: 'class P:\n    pass\n' };

function pass(batchId = 'b-pass'): V2AutoFixValidationResult {
  return { status: 'passed', batchId, stdout: 'passed', stderr: '', exitCode: 0 };
}
function fail(batchId = 'b-fail'): V2AutoFixValidationResult {
  return { status: 'failed', batchId, stdout: 'AssertionError', stderr: '', exitCode: 1 };
}

describe('resolveV2AutoFixMaxIterations', () => {
  it('defaults to 3 and clamps to [1, 5]', () => {
    expect(resolveV2AutoFixMaxIterations(undefined)).toBe(3);
    expect(resolveV2AutoFixMaxIterations(0)).toBe(1);
    expect(resolveV2AutoFixMaxIterations(99)).toBe(5);
    expect(resolveV2AutoFixMaxIterations(2)).toBe(2);
  });
});

describe('env config', () => {
  it('isV2AutoFixLoopEnabled is opt-in', () => {
    expect(isV2AutoFixLoopEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isV2AutoFixLoopEnabled({ V2_AUTOFIX_LOOP_ENABLED: 'true' } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(isV2AutoFixLoopEnabled({ V2_AUTOFIX_LOOP_ENABLED: 'off' } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
  it('resolveV2AutoFixMaxIterationsFromEnv reads + clamps', () => {
    expect(resolveV2AutoFixMaxIterationsFromEnv({} as NodeJS.ProcessEnv)).toBe(3);
    expect(resolveV2AutoFixMaxIterationsFromEnv({ V2_AUTOFIX_MAX_ITERATIONS: '9' } as unknown as NodeJS.ProcessEnv)).toBe(5);
  });
});

describe('runV2AutoFixLoop', () => {
  it('skips when a draft is empty', async () => {
    const deps: V2AutoFixLoopDeps = { runValidation: vi.fn(), autoFix: vi.fn() };
    const result = await runV2AutoFixLoop({ testContent: '', pageObjectContent: 'x' }, deps);
    expect(result.ran).toBe(false);
    expect(result.finalStatus).toBe('skipped');
    expect(deps.runValidation).not.toHaveBeenCalled();
  });

  it('passes on the first run with no fix needed', async () => {
    const runValidation = vi.fn().mockResolvedValue(pass('b1'));
    const autoFix = vi.fn();
    const result = await runV2AutoFixLoop(baseInput, { runValidation, autoFix });
    expect(result.finalStatus).toBe('passed');
    expect(result.finalBatchId).toBe('b1');
    expect(result.fixAttemptsUsed).toBe(0);
    expect(result.contentChanged).toBe(false);
    expect(autoFix).not.toHaveBeenCalled();
    expect(result.attempts).toHaveLength(1);
  });

  it('fails once, fixes, then passes on the second run', async () => {
    const runValidation = vi
      .fn()
      .mockResolvedValueOnce(fail('b1'))
      .mockResolvedValueOnce(pass('b2'));
    const autoFix = vi.fn().mockResolvedValue({
      fixedTest: 'def test_x():\n    assert True\n',
      fixedPage: baseInput.pageObjectContent,
      changedFiles: ['test_file'],
      explanation: 'perbaiki assertion',
    });
    const result = await runV2AutoFixLoop(baseInput, { runValidation, autoFix });
    expect(result.finalStatus).toBe('passed');
    expect(result.finalBatchId).toBe('b2');
    expect(result.fixAttemptsUsed).toBe(1);
    expect(result.contentChanged).toBe(true);
    expect(result.finalTestContent).toContain('assert True');
    expect(runValidation).toHaveBeenCalledTimes(2);
  });

  it('gives up as failed_exhausted after maxIterations fixes', async () => {
    const runValidation = vi.fn().mockResolvedValue(fail());
    let n = 0;
    const autoFix = vi.fn().mockImplementation(async () => ({
      fixedTest: `def test_x():\n    assert ${n++}\n`,
      fixedPage: baseInput.pageObjectContent,
      changedFiles: ['test_file'],
    }));
    const result = await runV2AutoFixLoop({ ...baseInput, maxIterations: 2 }, { runValidation, autoFix });
    expect(result.finalStatus).toBe('failed_exhausted');
    expect(result.fixAttemptsUsed).toBe(2);
    // runs: initial + after fix1 + after fix2 = 3
    expect(runValidation).toHaveBeenCalledTimes(3);
  });

  it('stops as non_fixable after two consecutive dud fixes', async () => {
    const runValidation = vi.fn().mockResolvedValue(fail());
    const autoFix = vi.fn().mockResolvedValue(null); // never a usable change
    const result = await runV2AutoFixLoop({ ...baseInput, maxIterations: 5 }, { runValidation, autoFix });
    expect(result.finalStatus).toBe('non_fixable');
    expect(autoFix).toHaveBeenCalledTimes(2);
  });

  it('treats a no-change fix (same content) as a dud', async () => {
    const runValidation = vi.fn().mockResolvedValue(fail());
    const autoFix = vi.fn().mockResolvedValue({
      fixedTest: baseInput.testContent, // identical → dud
      fixedPage: baseInput.pageObjectContent,
    });
    const result = await runV2AutoFixLoop({ ...baseInput, maxIterations: 5 }, { runValidation, autoFix });
    expect(result.finalStatus).toBe('non_fixable');
    expect(result.contentChanged).toBe(false);
  });

  it('stops as infra_error on a worker error without calling autoFix', async () => {
    const runValidation = vi
      .fn()
      .mockResolvedValue({ status: 'error', batchId: null, stdout: '', stderr: 'worker down', exitCode: null });
    const autoFix = vi.fn();
    const result = await runV2AutoFixLoop(baseInput, { runValidation, autoFix });
    expect(result.finalStatus).toBe('infra_error');
    expect(autoFix).not.toHaveBeenCalled();
  });

  it('stops as cancelled when checkCancelled returns true', async () => {
    const runValidation = vi.fn().mockResolvedValue(fail());
    const autoFix = vi.fn();
    const checkCancelled = vi.fn().mockResolvedValue(true);
    const result = await runV2AutoFixLoop(baseInput, { runValidation, autoFix, checkCancelled });
    expect(result.finalStatus).toBe('cancelled');
    expect(runValidation).not.toHaveBeenCalled();
  });

  it('fixes the page object too when the AI changes it', async () => {
    const runValidation = vi.fn().mockResolvedValueOnce(fail('b1')).mockResolvedValueOnce(pass('b2'));
    const autoFix = vi.fn().mockResolvedValue({
      fixedTest: baseInput.testContent,
      fixedPage: 'class P:\n    def go(self):\n        pass\n',
      changedFiles: ['page_object'],
    });
    const result = await runV2AutoFixLoop(baseInput, { runValidation, autoFix });
    expect(result.finalStatus).toBe('passed');
    expect(result.finalPageObjectContent).toContain('def go');
    expect(result.attempts.find((a) => a.autoFixApplied)?.changedFiles).toEqual(['page_object']);
  });

  it('records progress via onProgress for each attempt', async () => {
    const runValidation = vi.fn().mockResolvedValueOnce(fail('b1')).mockResolvedValueOnce(pass('b2'));
    const autoFix = vi.fn().mockResolvedValue({ fixedTest: 'def test_x():\n    assert True\n', changedFiles: ['test_file'] });
    const onProgress = vi.fn();
    await runV2AutoFixLoop(baseInput, { runValidation, autoFix, onProgress });
    expect(onProgress).toHaveBeenCalledTimes(2);
  });
});

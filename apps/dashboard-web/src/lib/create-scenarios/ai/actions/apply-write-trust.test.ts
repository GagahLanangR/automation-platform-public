import { describe, expect, it, vi } from 'vitest';

import { applyWriteWithTrustLayer } from '@/lib/create-scenarios/ai/actions/apply-write-trust';

describe('apply write trust integration helper', () => {
  it('uses executeSafeWrite and returns write metadata', async () => {
    const executeSafeWriteFn = vi.fn(async () => ({
      operationId: 'op-1',
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      targetKind: 'pages_python',
      wroteAt: '2026-01-01T00:00:00.000Z',
      bytesWritten: 123,
      prepared: {
        operationId: 'op-1',
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        targetKind: 'pages_python',
        existedBefore: true,
        preparedAt: '2026-01-01T00:00:00.000Z',
        snapshot: {
          snapshotId: 'snap-1',
          createdAt: '2026-01-01T00:00:00.000Z',
          targetFilePath: 'pages/login.py',
          storageKey: 'k',
          bytes: 10,
          sha256: 'abc',
        },
      },
      smokeTest: { mode: 'skip', status: 'skipped', reason: 'disabled' },
    }));

    const result = await applyWriteWithTrustLayer(
      {
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        content: 'hello',
        options: { createSnapshotBeforeOverwrite: true },
      },
      {
        executeSafeWriteFn: executeSafeWriteFn as any,
      }
    );

    expect(result.writeStatus).toBe('written');
    expect(result.snapshot?.snapshotId).toBe('snap-1');
    expect(result.bytesWritten).toBe(123);
    expect(executeSafeWriteFn).toHaveBeenCalledWith(
      expect.objectContaining({
        snapshotBeforeOverwrite: true,
        targetFilePath: 'pages/login.py',
      }),
      undefined
    );
  });

  it('runs smoke test when option enabled', async () => {
    const executeSafeWriteFn = vi.fn(async () => ({
      operationId: 'op-2',
      projectCode: 'CRM',
      targetFilePath: 'tests/test_login.py',
      targetKind: 'tests_python',
      wroteAt: '2026-01-01T00:00:00.000Z',
      bytesWritten: 321,
      prepared: {
        operationId: 'op-2',
        projectCode: 'CRM',
        targetFilePath: 'tests/test_login.py',
        targetKind: 'tests_python',
        existedBefore: true,
        preparedAt: '2026-01-01T00:00:00.000Z',
      },
      smokeTest: { mode: 'skip', status: 'skipped', reason: 'disabled' },
    }));

    const runSmokeTestForTargetFn = vi.fn(async () => ({
      status: 'passed' as const,
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      mode: 'target_pytest' as const,
      timeoutMs: 15000,
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:02.000Z',
      durationMs: 2000,
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
      userMessage: 'Smoke test berhasil.',
      reasonCode: 'passed',
    }));

    const result = await applyWriteWithTrustLayer(
      {
        projectCode: 'CRM',
        targetFilePath: 'tests/test_login.py',
        content: 'hello',
        options: { runSmokeTestAfterWrite: true, smokeTestTimeoutMs: 9000 },
      },
      {
        executeSafeWriteFn: executeSafeWriteFn as any,
        runSmokeTestForTargetFn: runSmokeTestForTargetFn as any,
      }
    );

    expect(result.smokeTest?.status).toBe('passed');
    expect(runSmokeTestForTargetFn).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        timeoutMs: 9000,
      }),
      undefined
    );
  });
});

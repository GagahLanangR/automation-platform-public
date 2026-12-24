import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  runSmokeTestForTarget,
  shouldRunSmokeTestForWrite,
  SmokeTestCommandSpec,
} from '@/lib/create-scenarios/write-safety/smoke-test';

describe('shouldRunSmokeTestForWrite', () => {
  it('returns false for invalid path', () => {
    const result = shouldRunSmokeTestForWrite({
      targetFilePath: '../outside.py',
    });
    expect(result.shouldRun).toBe(false);
    expect(result.reason).toBe('invalid_target_path');
  });

  it('returns skipped reason for non-test path', () => {
    const result = shouldRunSmokeTestForWrite({
      targetFilePath: 'pages/login.py',
    });
    expect(result.shouldRun).toBe(false);
    expect(result.reason).toBe('target_not_tests_python');
  });
});

describe('runSmokeTestForTarget', () => {
  it('skips when target is not tests/*.py', async () => {
    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'pages/login.py',
      },
      {
        resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
      }
    );

    expect(result.status).toBe('skipped');
    expect(result.reasonCode).toBe('target_not_tests_python');
    expect(result.exitCode).toBeNull();
  });

  it('returns timeout status when command timed out', async () => {
    const executeCommand = vi.fn(async (_spec: SmokeTestCommandSpec) => ({
      exitCode: null,
      stdout: '',
      stderr: 'timeout',
      timedOut: true,
    }));

    let tick = 0;
    const now = () => {
      const date = new Date(Date.UTC(2026, 3, 10, 0, 0, tick));
      tick += 2;
      return date;
    };

    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        timeoutMs: 500,
      },
      {
        resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
        executeCommand,
        now,
      }
    );

    expect(result.status).toBe('timeout');
    expect(result.reasonCode).toBe('timeout');
    expect(result.timedOut).toBe(true);
    expect(result.durationMs).toBeGreaterThan(0);
    expect(executeCommand).toHaveBeenCalledOnce();
  });

  it('supports happy path with scoped pytest target', async () => {
    const executeCommand = vi.fn(async (spec: SmokeTestCommandSpec) => ({
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
    }));

    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_ganti_password.py',
        sourceAction: 'apply_reviewed_test',
      },
      {
        resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
        executeCommand,
      }
    );

    expect(result.status).toBe('passed');
    expect(result.reasonCode).toBe('passed');
    expect(result.command).toBe('pytest');
    expect(result.args).toContain('projects/CRM/tests/test_ganti_password.py');
    expect(result.args).toContain('--maxfail=1');
    expect(result.args).toContain('-q');
    expect(result.sourceAction).toBe('apply_reviewed_test');
    expect(executeCommand).toHaveBeenCalledOnce();
  });

  it('uses workspace-scoped pytest target when workspace layout mode is enabled', async () => {
    const executeCommand = vi.fn(async (_spec: SmokeTestCommandSpec) => ({
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
    }));

    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CRM',
        workspaceCode: 'newclient',
        targetTestFilePath: 'tests/test_workspace_scoped.py',
      },
      {
        resolveWorkspacePaths: async () => ({
          workerRoot: 'D:/repo/apps/playwright-worker',
          projectsRoot: 'D:/repo/apps/playwright-worker/workspaces/newclient/projects',
          testDataRoot: 'D:/repo/apps/playwright-worker/workspaces/newclient/test_data',
          layoutMode: 'workspace_scoped',
          workspaceCode: 'newclient',
        }),
        resolveProjectRoot: async () =>
          'D:/repo/apps/playwright-worker/workspaces/newclient/projects/CRM',
        executeCommand,
      }
    );

    expect(result.status).toBe('passed');
    expect(result.args).toContain(
      'workspaces/newclient/projects/CRM/tests/test_workspace_scoped.py'
    );
    expect(result.cwd).toBe(path.resolve('D:/repo/apps/playwright-worker'));
    expect(executeCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          PYTHONPATH: path.resolve('D:/repo/apps/playwright-worker/workspaces/newclient'),
        }),
      })
    );
  });

  it('passes runtime project URL context to pytest env', async () => {
    const executeCommand = vi.fn(async (_spec: SmokeTestCommandSpec) => ({
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
    }));

    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        runtimeUrlContext: {
          projectBaseUrl: 'https://cms.example/login',
          baseUrlSource: 'temporary_override',
          valueHash: 'hash-override',
        },
      },
      {
        resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
        executeCommand,
      }
    );

    expect(result.status).toBe('passed');
    expect(executeCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          WORKER_PROJECT_CODE: 'CMS',
          WORKER_PROJECT_BASE_URL: 'https://cms.example/login',
          WORKER_PROJECT_URL_SOURCE: 'temporary_override',
          WORKER_PROJECT_URL_HASH: 'hash-override',
        }),
      })
    );
  });

  it('injects default Playwright browser cache when env is not set', async () => {
    const executeCommand = vi.fn(async (_spec: SmokeTestCommandSpec) => ({
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
    }));

    const result = await runSmokeTestForTarget(
      {
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_lupa_password.py',
      },
      {
        resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
        resolvePlaywrightBrowsersPath: async () =>
          'C:/Users/example/AppData/Local/ms-playwright',
        executeCommand,
      }
    );

    expect(result.status).toBe('passed');
    expect(executeCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          PLAYWRIGHT_BROWSERS_PATH: 'C:/Users/example/AppData/Local/ms-playwright',
        }),
      })
    );
  });

  it('preserves explicit PLAYWRIGHT_BROWSERS_PATH when already set', async () => {
    const executeCommand = vi.fn(async (_spec: SmokeTestCommandSpec) => ({
      exitCode: 0,
      stdout: '1 passed',
      stderr: '',
      timedOut: false,
    }));

    const previousValue = process.env.PLAYWRIGHT_BROWSERS_PATH;
    process.env.PLAYWRIGHT_BROWSERS_PATH = 'D:/custom/ms-playwright';

    try {
      const result = await runSmokeTestForTarget(
        {
          projectCode: 'CRM',
          targetTestFilePath: 'tests/test_lupa_password.py',
        },
        {
          resolveWorkerRoot: async () => 'D:/repo/apps/playwright-worker',
          resolvePlaywrightBrowsersPath: async () =>
            'C:/Users/example/AppData/Local/ms-playwright',
          executeCommand,
        }
      );

      expect(result.status).toBe('passed');
      expect(executeCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({
            PLAYWRIGHT_BROWSERS_PATH: 'D:/custom/ms-playwright',
          }),
        })
      );
    } finally {
      if (previousValue === undefined) {
        delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      } else {
        process.env.PLAYWRIGHT_BROWSERS_PATH = previousValue;
      }
    }
  });

  it('returns user-friendly error for invalid project code', async () => {
    const result = await runSmokeTestForTarget({
      projectCode: '123-invalid',
      targetTestFilePath: 'tests/test_login.py',
    });

    expect(result.status).toBe('error');
    expect(result.reasonCode).toBe('invalid_project_code');
    expect(result.userMessage).toMatch(/projectCode tidak valid/i);
  });
});

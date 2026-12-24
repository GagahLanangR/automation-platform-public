import { describe, expect, it, vi, beforeEach } from 'vitest';

import {
  CreateScenariosProjectWorkspaceError,
  resolveWorkerProjectRoot,
} from '@/lib/create-scenarios/project-workspace';
import { resolveSnapshotProjectRoot } from '@/lib/create-scenarios/write-safety/snapshot-project-root';

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.name = 'CreateScenariosProjectWorkspaceError';
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_PROJECT_WORKSPACE_ERROR';
    }
  },
  resolveWorkerProjectRoot: vi.fn(),
}));

describe('resolveSnapshotProjectRoot', () => {
  const mockedResolveWorkerProjectRoot = vi.mocked(resolveWorkerProjectRoot);

  beforeEach(() => {
    mockedResolveWorkerProjectRoot.mockReset();
  });

  it('uses real worker project root when available', async () => {
    mockedResolveWorkerProjectRoot.mockResolvedValue('D:/worker/projects/CRM');

    const result = await resolveSnapshotProjectRoot({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
    });

    expect(result).toBe('D:/worker/projects/CRM');
  });

  it('falls back to a writable shadow snapshot root when worker root is missing', async () => {
    mockedResolveWorkerProjectRoot.mockRejectedValue(
      new CreateScenariosProjectWorkspaceError('Project CRM belum ada di worker workspace.', {
        status: 404,
        code: 'CS_PROJECT_WORKER_ROOT_MISSING',
      })
    );

    const result = await resolveSnapshotProjectRoot({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
    });

    expect(result.toLowerCase()).toContain('automation-platform');
    expect(result.toLowerCase()).toContain('create-scenarios-snapshot-shadow');
    expect(result.toLowerCase()).toContain('democorp');
    expect(result.toLowerCase()).toContain('crm');
  });

  it('does not hide workspace ownership errors', async () => {
    mockedResolveWorkerProjectRoot.mockRejectedValue(
      new CreateScenariosProjectWorkspaceError(
        'Project CRM dimiliki workspace lain.',
        {
          status: 403,
          code: 'CS_PROJECT_WORKSPACE_FORBIDDEN',
        }
      )
    );

    await expect(
      resolveSnapshotProjectRoot({
        projectCode: 'CRM',
        workspaceCode: 'democorp',
      })
    ).rejects.toThrow('Project CRM dimiliki workspace lain.');
  });
});

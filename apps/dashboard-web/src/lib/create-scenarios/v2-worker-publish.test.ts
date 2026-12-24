import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  commitWorkerProjectFiles,
  finalizeWorkerProjectFiles,
  prepareWorkerProjectFiles,
  rollbackWorkerProjectFiles,
} from '@/lib/create-scenarios/project-workspace';
import { publishScenarioWithWorkerTransaction } from '@/lib/create-scenarios/v2-atomic-publish';

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  prepareWorkerProjectFiles: vi.fn(),
  commitWorkerProjectFiles: vi.fn(),
  rollbackWorkerProjectFiles: vi.fn(),
  finalizeWorkerProjectFiles: vi.fn(),
}));

const baseInput = {
  projectCode: 'CRM',
  workspaceCode: 'acme',
  files: [{ relativePath: 'tests/test_login.py', content: 'def test_login(): pass\n' }],
};

describe('publishScenarioWithWorkerTransaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prepareWorkerProjectFiles).mockResolvedValue({
      transactionId: '11111111-1111-4111-8111-111111111111',
      writtenFiles: [],
      unchangedFiles: [],
    });
    vi.mocked(commitWorkerProjectFiles).mockResolvedValue({
      transactionId: '11111111-1111-4111-8111-111111111111',
      writtenFiles: ['tests/test_login.py'],
      unchangedFiles: [],
    });
    vi.mocked(rollbackWorkerProjectFiles).mockResolvedValue({
      transactionId: '11111111-1111-4111-8111-111111111111',
      writtenFiles: ['tests/test_login.py'],
      unchangedFiles: [],
    });
    vi.mocked(finalizeWorkerProjectFiles).mockResolvedValue({
      transactionId: '11111111-1111-4111-8111-111111111111',
      writtenFiles: ['tests/test_login.py'],
      unchangedFiles: [],
    });
  });

  it('prepares and commits worker files before database publish, then finalizes', async () => {
    const order: string[] = [];
    vi.mocked(prepareWorkerProjectFiles).mockImplementation(async () => {
      order.push('prepare');
      return { transactionId: '11111111-1111-4111-8111-111111111111', writtenFiles: [], unchangedFiles: [] };
    });
    vi.mocked(commitWorkerProjectFiles).mockImplementation(async () => {
      order.push('commit');
      return { transactionId: '11111111-1111-4111-8111-111111111111', writtenFiles: ['tests/test_login.py'], unchangedFiles: [] };
    });
    vi.mocked(finalizeWorkerProjectFiles).mockImplementation(async () => {
      order.push('finalize');
      return { transactionId: '11111111-1111-4111-8111-111111111111', writtenFiles: [], unchangedFiles: [] };
    });

    const result = await publishScenarioWithWorkerTransaction({
      ...baseInput,
      publishScenario: async () => {
        order.push('database');
        return { success: true };
      },
      isPublishSuccess: (value) => value.success,
    });

    expect(order).toEqual(['prepare', 'commit', 'database', 'finalize']);
    expect(result.writtenFiles).toEqual(['tests/test_login.py']);
    expect(rollbackWorkerProjectFiles).not.toHaveBeenCalled();
  });

  it('rolls back committed worker files when database publish fails', async () => {
    await expect(
      publishScenarioWithWorkerTransaction({
        ...baseInput,
        publishScenario: async () => ({ success: false }),
        isPublishSuccess: (value) => value.success,
      })
    ).rejects.toThrow('File baru dibatalkan');

    expect(rollbackWorkerProjectFiles).toHaveBeenCalledWith({
      projectCode: 'CRM',
      workspaceCode: 'acme',
      transactionId: '11111111-1111-4111-8111-111111111111',
    });
    expect(finalizeWorkerProjectFiles).not.toHaveBeenCalled();
  });

  it('does not publish the database when worker conflict check fails', async () => {
    vi.mocked(prepareWorkerProjectFiles).mockRejectedValue(new Error('file conflict'));
    const publishScenario = vi.fn(async () => ({ success: true }));

    await expect(
      publishScenarioWithWorkerTransaction({
        ...baseInput,
        publishScenario,
        isPublishSuccess: (value) => value.success,
      })
    ).rejects.toThrow('file conflict');

    expect(publishScenario).not.toHaveBeenCalled();
    expect(commitWorkerProjectFiles).not.toHaveBeenCalled();
  });

  it('does not publish the database when worker commit fails', async () => {
    vi.mocked(commitWorkerProjectFiles).mockRejectedValue(new Error('worker unavailable'));
    const publishScenario = vi.fn(async () => ({ success: true }));

    await expect(
      publishScenarioWithWorkerTransaction({
        ...baseInput,
        publishScenario,
        isPublishSuccess: (value) => value.success,
      })
    ).rejects.toThrow('worker unavailable');

    expect(publishScenario).not.toHaveBeenCalled();
    expect(rollbackWorkerProjectFiles).toHaveBeenCalledTimes(1);
  });
});

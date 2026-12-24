import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRun } from '@/features/run-test/services/run-test-service';
import { getStoredSession } from '@/lib/session/storage';

vi.mock('@/lib/session/storage', () => ({
  getStoredSession: vi.fn(),
}));

describe('run-test-service.createRun', () => {
  const mockedGetStoredSession = vi.mocked(getStoredSession);

  beforeEach(() => {
    mockedGetStoredSession.mockReturnValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa_user',
      userId: 'qa_user',
      workspaceCode: 'democorp',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends verified session headers when creating a run', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        success: true,
        batchId: 'batch-1',
        queuedCount: 1,
        status: 'queued',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await createRun({
      environmentCode: 'staging',
      runType: 'selected',
      scenarioIds: ['scenario-1'],
      requestedBy: 'auth-1',
      workspaceCode: 'democorp',
    });

    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/test-runs',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'x-user-auth-id': 'auth-1',
          'x-user-role': 'Quality Assurance',
          'x-user-workspace-code': 'democorp',
        }),
      })
    );
  });

  it('falls back to stored workspace when input workspace is empty', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      json: async () => ({
        error: 'Forbidden',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await createRun({
      environmentCode: 'staging',
      runType: 'all',
      requestedBy: 'auth-1',
      workspaceCode: '',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/test-runs',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-user-auth-id': 'auth-1',
          'x-user-role': 'Quality Assurance',
          'x-user-workspace-code': 'democorp',
        }),
      })
    );
  });
});

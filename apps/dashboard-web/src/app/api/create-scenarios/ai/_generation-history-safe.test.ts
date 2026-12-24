import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({ mocked: true })),
}));

vi.mock('@/lib/create-scenarios/generation-history', async () => {
  const actual = await vi.importActual<typeof import('@/lib/create-scenarios/generation-history')>(
    '@/lib/create-scenarios/generation-history'
  );
  return {
    ...actual,
    recordGenerationHistory: vi.fn(),
  };
});

import { recordGenerationHistorySafe } from '@/app/api/create-scenarios/ai/_generation-history';
import { recordGenerationHistory } from '@/lib/create-scenarios/generation-history';

describe('recordGenerationHistorySafe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('logs success and does not throw when insert succeeds', async () => {
    vi.mocked(recordGenerationHistory).mockResolvedValueOnce({
      id: 'hist-1',
      projectCode: 'CRM',
      targetPagePath: 'pages/login.py',
      targetTestPath: null,
      workflowMode: 'manual_fast_path',
      applyMode: 'single_apply',
      pageWriteStatus: 'written',
      testWriteStatus: 'not_requested',
      configWriteStatus: 'not_requested',
      smokeTestStatus: 'not_requested',
      snapshotIds: [],
      summary: {},
      requestedBy: 'admin',
      createdAt: '2026-04-10T00:00:00.000Z',
    });

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      recordGenerationHistorySafe({
        projectCode: 'CRM',
        pageWriteStatus: 'written',
        testWriteStatus: 'not_requested',
        configWriteStatus: 'not_requested',
        smokeTestStatus: 'not_requested',
      })
    ).resolves.toBeUndefined();

    expect(infoSpy).toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('logs failure and degrades gracefully when insert fails', async () => {
    vi.mocked(recordGenerationHistory).mockRejectedValueOnce(new Error('db down'));

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      recordGenerationHistorySafe({
        projectCode: 'CRM',
        pageWriteStatus: 'written',
        testWriteStatus: 'not_requested',
        configWriteStatus: 'not_requested',
        smokeTestStatus: 'not_requested',
      })
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
  });
});


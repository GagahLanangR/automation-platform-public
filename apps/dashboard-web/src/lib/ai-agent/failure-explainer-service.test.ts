import { beforeEach, describe, expect, it, vi } from 'vitest';

import { explainFailure } from './failure-explainer-service';

global.fetch = vi.fn();

describe('FailureExplainerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reuses the existing diagnose-failure API and returns a safe explainer result', async () => {
    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        summary: 'Gagal di C:/Users/someone/project/tests/login.py token=abcdefghijklmnopqrstuvwxyz123456',
        failureType: 'selector_timeout',
        primaryFilePath: 'tests/login.py',
        candidates: [
          {
            filePath: 'tests/login.py',
            role: 'test',
            reason: 'Selector tombol submit berubah',
            evidence: ['timeout'],
            confidence: 'high',
            risk: 'low',
            patchAllowed: true,
            recommendedAction: 'Buka repair flow',
          },
        ],
        recommendedActions: ['Buka repair flow'],
        nonCodeActions: [],
        warnings: [],
      }),
    });

    const result = await explainFailure({
      batchId: 'test_batch',
      scenarioId: 'tests/login.py',
      failureCode: 'test_failure',
      failureDetail: 'Test failure detail',
      stepSummary: 'Test step summary',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/create-scenarios/ai/diagnose-failure',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
        }),
        body: expect.stringContaining('test_failure'),
      })
    );
    expect(result.narrativeExplanation).toContain('[redacted-path]');
    expect(result.narrativeExplanation).toContain('token: [redacted-secret]');
    expect(result.suggestedActions[0]?.id).toBe('START_EXISTING_REPAIR_FLOW');
  });

  it('handles API errors', async () => {
    (global.fetch as any).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Internal server error' }),
    });

    await expect(
      explainFailure({
        batchId: 'test_batch',
        scenarioId: 'test_scenario',
        failureCode: 'test_failure',
        failureDetail: 'Test failure detail',
      })
    ).rejects.toThrow('Internal server error');
  });

  it('handles network errors', async () => {
    (global.fetch as any).mockRejectedValueOnce(new Error('Network error'));

    await expect(
      explainFailure({
        batchId: 'test_batch',
        scenarioId: 'test_scenario',
        failureCode: 'test_failure',
        failureDetail: 'Test failure detail',
      })
    ).rejects.toThrow('Network error');
  });

  it('validates required fields', async () => {
    await expect(
      explainFailure({
        batchId: '',
        scenarioId: 'test_scenario',
        failureCode: 'test_failure',
        failureDetail: 'Test failure detail',
      })
    ).rejects.toThrow('batchId is required');

    await expect(
      explainFailure({
        batchId: 'test_batch',
        scenarioId: '',
        failureCode: 'test_failure',
        failureDetail: 'Test failure detail',
      })
    ).rejects.toThrow('scenarioId is required');

    await expect(
      explainFailure({
        batchId: 'test_batch',
        scenarioId: 'test_scenario',
        failureCode: '',
        failureDetail: 'Test failure detail',
      })
    ).rejects.toThrow('failureCode is required');
  });
});
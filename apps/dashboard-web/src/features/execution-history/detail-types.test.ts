import { describe, expect, it } from 'vitest';

import type { ExecutionDetailResponse } from '@/features/execution-history/detail-types';

describe('ExecutionDetailResponse htmlReport contract', () => {
  it('accepts htmlReport metadata alongside captureReport', () => {
    const detail: ExecutionDetailResponse = {
      batchId: 'batch-1',
      batchNo: 1,
      runName: 'Smoke Run',
      batchStatus: 'completed',
      environment: {
        id: 'env-1',
        code: 'demo',
        name: 'Demo',
      },
      requestedTotal: 1,
      totals: {
        passed: 1,
        failed: 0,
        pending: 0,
        running: 0,
        error: 0,
        skipped: 0,
        cancelled: 0,
      },
      scenarioCount: 1,
      viewMode: 'single',
      isLive: false,
      captureReport: {
        available: true,
        storageBackend: 'local_disk',
        cleanupSchedule: 'weekly',
        retentionDays: 7,
      },
      htmlReport: {
        available: true,
        storageBackend: 'local_disk',
        cleanupSchedule: 'weekly',
        retentionDays: 7,
        generatedAt: '2026-04-19T10:01:00Z',
        selectedFromBatchItemId: 'item-1',
        selectedScenarioName: 'Login Scenario',
      },
      artifactManifest: {
        enabled: true,
        available: true,
        reason: 'available',
        matchedScope: 'workspace',
        artifactCount: 1,
        manifestArtifactId: 'artifact-1',
        manifestPath: null,
        artifacts: [
          {
            id: 'artifact-1',
            batchItemId: 'item-1',
            queueItemId: 'queue-1',
            scenarioId: 'scenario-1',
            artifactType: 'artifact_manifest',
            storageBackend: 'managed_artifact',
            storageKey: null,
            relativePath: null,
            mimeType: 'application/json',
            sizeBytes: 512,
            sha256: null,
            retentionHint: 'weekly',
            retentionUntil: null,
            status: 'available',
            createdAt: '2026-05-04T09:00:00Z',
          },
        ],
      },
      scenarios: [],
    };

    expect(detail.htmlReport?.available).toBe(true);
    expect(detail.htmlReport?.storageBackend).toBe('local_disk');
    expect(detail.htmlReport?.generatedAt).toBe('2026-04-19T10:01:00Z');
    expect(detail.htmlReport?.selectedFromBatchItemId).toBe('item-1');
    expect(detail.htmlReport?.selectedScenarioName).toBe('Login Scenario');
    expect(detail.artifactManifest?.artifactCount).toBe(1);
    expect(detail.artifactManifest?.artifacts[0]?.artifactType).toBe('artifact_manifest');
  });
});

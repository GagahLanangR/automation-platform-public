import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSupabaseServerMock } = vi.hoisted(() => ({
  getSupabaseServerMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: getSupabaseServerMock,
}));

type Row = Record<string, unknown>;

function createSupabaseMock(options?: {
  flagRows?: Row[];
  artifactRows?: Row[];
  artifactError?: Row | null;
}) {
  const flagRows = options?.flagRows ?? [];
  const artifactRows = options?.artifactRows ?? [];
  const artifactError = options?.artifactError ?? null;

  return {
    from: vi.fn((table: string) => {
      if (table === 'feature_flags') {
        const state: { flagKey: string | null } = { flagKey: null };
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: unknown) => {
            if (column === 'flag_key') state.flagKey = String(value);
            return builder;
          }),
          limit: vi.fn(async () => ({
            data: state.flagKey
              ? flagRows.filter((row) => row.flag_key === state.flagKey)
              : flagRows,
            error: null,
          })),
        };
        return builder;
      }

      if (table === 'execution_artifacts') {
        const state: { workspaceCode: string | null; batchId: string | null } = {
          workspaceCode: null,
          batchId: null,
        };
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: unknown) => {
            if (column === 'workspace_code') state.workspaceCode = String(value);
            if (column === 'batch_id') state.batchId = String(value);
            return builder;
          }),
          order: vi.fn(() => builder),
          limit: vi.fn(async () => ({
            data: artifactRows.filter(
              (row) =>
                String(row.workspace_code) === state.workspaceCode &&
                String(row.batch_id) === state.batchId
            ),
            error: artifactError,
          })),
        };
        return builder;
      }

      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

describe('execution artifact manifest reader', () => {
  beforeEach(() => {
    vi.resetModules();
    getSupabaseServerMock.mockReset();
  });

  it('keeps artifact manifest disabled when feature flag is off', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_manifest_enabled',
            global_enabled: false,
            enabled: false,
            rollout_percentage: 0,
          },
        ],
      })
    );

    const { getExecutionArtifactManifestForBatch } = await import('@/lib/execution-artifacts');

    await expect(
      getExecutionArtifactManifestForBatch({
        workspaceCode: 'democorp',
        batchId: 'batch-1',
      })
    ).resolves.toMatchObject({
      enabled: false,
      available: false,
      artifacts: [],
      reason: 'disabled_or_rollout_blocked',
    });
  });

  it('returns sanitized metadata when workspace flag is enabled', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_manifest_enabled',
            workspace_code: 'democorp',
            enabled: true,
            rollout_percentage: 100,
          },
        ],
        artifactRows: [
          {
            id: 'artifact-manifest-1',
            workspace_code: 'democorp',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            artifact_type: 'artifact_manifest',
            storage_backend: 'local_disk',
            storage_key: 'artifact-manifests/democorp/crm/batch-1/item-1/artifact-manifest.json',
            relative_path: 'artifact-manifests/democorp/crm/batch-1/item-1/artifact-manifest.json',
            mime_type: 'application/json',
            size_bytes: 512,
            sha256: 'abc123',
            status: 'available',
            created_at: '2026-05-04T09:00:00Z',
          },
          {
            id: 'artifact-html-1',
            workspace_code: 'democorp',
            batch_id: 'batch-1',
            batch_item_id: 'item-1',
            artifact_type: 'html_report',
            storage_backend: 'local_disk',
            storage_key: 'html/report_1.html',
            relative_path: 'html/report_1.html',
            mime_type: 'text/html; charset=utf-8',
            size_bytes: 2048,
            status: 'available',
            created_at: '2026-05-04T09:00:01Z',
          },
        ],
      })
    );

    const { getExecutionArtifactManifestForBatch } = await import('@/lib/execution-artifacts');
    const result = await getExecutionArtifactManifestForBatch({
      workspaceCode: 'democorp',
      batchId: 'batch-1',
      actorKey: 'auth-1',
    });

    expect(result).toMatchObject({
      enabled: true,
      available: true,
      matchedScope: 'workspace',
      artifactCount: 2,
      manifestArtifactId: 'artifact-manifest-1',
      manifestPath: null,
    });
    expect(result.artifacts[1]).toMatchObject({
      artifactType: 'html_report',
      storageBackend: 'managed_artifact',
      storageKey: null,
      relativePath: null,
      sha256: null,
      sizeBytes: 2048,
    });
  });

  it('does not expose storage pointers from defensive rows', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_manifest_enabled',
            workspace_code: 'democorp',
            enabled: true,
            rollout_percentage: 100,
          },
        ],
        artifactRows: [
          {
            id: 'artifact-1',
            workspace_code: 'democorp',
            batch_id: 'batch-1',
            artifact_type: 'capture_pdf',
            storage_backend: 'local_disk',
            storage_key: 'C:/worker/reports/captures/capture.pdf',
            relative_path: '../capture.pdf',
            status: 'available',
            created_at: '2026-05-04T09:00:00Z',
          },
        ],
      })
    );

    const { getExecutionArtifactManifestForBatch } = await import('@/lib/execution-artifacts');
    const result = await getExecutionArtifactManifestForBatch({
      workspaceCode: 'democorp',
      batchId: 'batch-1',
    });

    expect(result.manifestPath).toBeNull();
    expect(result.artifacts[0].storageKey).toBeNull();
    expect(result.artifacts[0].relativePath).toBeNull();
    expect(result.artifacts[0].storageBackend).toBe('managed_artifact');
  });
});

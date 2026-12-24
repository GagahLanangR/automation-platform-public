import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getSupabaseServerMock, verifyWorkspaceContextMock } = vi.hoisted(() => ({
  getSupabaseServerMock: vi.fn(),
  verifyWorkspaceContextMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: getSupabaseServerMock,
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: verifyWorkspaceContextMock,
}));

type Row = Record<string, unknown>;

function createSupabaseMock(options?: {
  itemRow?: Row | null;
  batchRow?: Row | null;
  artifactRows?: Row[];
  flagRows?: Row[];
}) {
  const itemRow = options?.itemRow ?? {
    id: '00000000-0000-0000-0000-000000000031',
    batch_id: '00000000-0000-0000-0000-000000000021',
  };
  const batchRow = options?.batchRow ?? {
    id: '00000000-0000-0000-0000-000000000021',
    workspace_code: 'democorp',
    requested_by: 'auth-1',
  };
  const artifactRows = options?.artifactRows ?? [];
  const flagRows = options?.flagRows ?? [];

  return {
    from: vi.fn((table: string) => {
      if (table === 'execution_batch_items') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: itemRow,
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'execution_batches') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: batchRow,
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'execution_artifacts') {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: unknown) => {
            filters[column] = value;
            return builder;
          }),
          order: vi.fn(() => builder),
          limit: vi.fn(async () => ({
            data: artifactRows.filter(
              (row) =>
                String(row.workspace_code) === String(filters.workspace_code) &&
                String(row.batch_item_id) === String(filters.batch_item_id)
            ),
            error: null,
          })),
        };
        return builder;
      }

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

      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

function verifiedWorkspace(workspaceCode = 'democorp', isSuperAdmin = false) {
  return {
    authId: isSuperAdmin ? 'auth-sa' : 'auth-1',
    role: isSuperAdmin ? 'Super Admin' : 'Admin',
    workspaceCode,
    isAdmin: true,
    isSuperAdmin,
    workspace: {
      id: `workspace-${workspaceCode}`,
      workspaceCode,
      workspaceName: workspaceCode,
      description: '',
      isActive: true,
      metadata: null,
      createdAt: '',
      updatedAt: '',
    },
  };
}

describe('GET /api/executions/[batchItemId]/artifacts', () => {
  beforeEach(() => {
    vi.resetModules();
    getSupabaseServerMock.mockReset();
    verifyWorkspaceContextMock.mockReset();
    process.env.ARTIFACT_OFFLOAD_ENABLED = 'true';
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace());
  });

  afterEach(() => {
    delete process.env.ARTIFACT_OFFLOAD_ENABLED;
    vi.restoreAllMocks();
  });

  it('returns artifact metadata without exposing storage pointers when offload flag is enabled', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_offload_enabled',
            workspace_code: 'democorp',
            enabled: true,
            rollout_percentage: 100,
          },
        ],
        artifactRows: [
          {
            id: '00000000-0000-0000-0000-000000000101',
            workspace_code: 'democorp',
            project_code: 'CRM',
            batch_id: '00000000-0000-0000-0000-000000000021',
            batch_item_id: '00000000-0000-0000-0000-000000000031',
            artifact_type: 'html_report',
            storage_backend: 'local_disk',
            storage_key: 'html/report.html',
            relative_path: 'html/report.html',
            mime_type: 'text/html; charset=utf-8',
            size_bytes: 128,
            status: 'available',
            created_at: '2026-05-04T09:00:00Z',
          },
        ],
      }) as any
    );

    const { GET } = await import('@/app/api/executions/[batchItemId]/artifacts/route');
    const response = await GET(
      new Request('http://localhost/api/executions/00000000-0000-0000-0000-000000000031/artifacts'),
      {
        params: Promise.resolve({
          batchItemId: '00000000-0000-0000-0000-000000000031',
        }),
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      enabled: true,
      artifactCount: 1,
      artifacts: [
        {
          id: '00000000-0000-0000-0000-000000000101',
          workspaceCode: 'democorp',
          artifactType: 'html_report',
          downloadAvailable: true,
          downloadUrl:
            '/api/artifacts/00000000-0000-0000-0000-000000000101/download',
        },
      ],
    });
    expect(payload.artifacts[0].storageKey).toBeUndefined();
    expect(payload.artifacts[0].relativePath).toBeUndefined();
  });

  it('keeps list output empty when artifact offload flag is disabled', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_offload_enabled',
            workspace_code: 'democorp',
            enabled: false,
            rollout_percentage: 0,
          },
        ],
        artifactRows: [
          {
            id: '00000000-0000-0000-0000-000000000101',
            workspace_code: 'democorp',
            batch_id: '00000000-0000-0000-0000-000000000021',
            batch_item_id: '00000000-0000-0000-0000-000000000031',
            artifact_type: 'capture_pdf',
            storage_backend: 'local_disk',
            storage_key: 'captures/capture.pdf',
            status: 'available',
          },
        ],
      }) as any
    );

    const { GET } = await import('@/app/api/executions/[batchItemId]/artifacts/route');
    const response = await GET(
      new Request('http://localhost/api/executions/00000000-0000-0000-0000-000000000031/artifacts'),
      {
        params: Promise.resolve({
          batchItemId: '00000000-0000-0000-0000-000000000031',
        }),
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      enabled: false,
      artifactCount: 0,
      artifacts: [],
    });
  });

  it('rejects cross-workspace list access for non-super admin users', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace('other'));
    getSupabaseServerMock.mockReturnValue(createSupabaseMock() as any);

    const { GET } = await import('@/app/api/executions/[batchItemId]/artifacts/route');
    const response = await GET(
      new Request('http://localhost/api/executions/00000000-0000-0000-0000-000000000031/artifacts'),
      {
        params: Promise.resolve({
          batchItemId: '00000000-0000-0000-0000-000000000031',
        }),
      }
    );

    expect(response.status).toBe(403);
  });

  it('allows super admin users to list cross-workspace artifacts', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace('other', true));
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_offload_enabled',
            workspace_code: 'democorp',
            enabled: true,
            rollout_percentage: 100,
          },
        ],
        artifactRows: [
          {
            id: '00000000-0000-0000-0000-000000000101',
            workspace_code: 'democorp',
            project_code: 'CRM',
            batch_id: '00000000-0000-0000-0000-000000000021',
            batch_item_id: '00000000-0000-0000-0000-000000000031',
            artifact_type: 'capture_pdf',
            storage_backend: 'local_disk',
            storage_key: 'captures/capture.pdf',
            status: 'available',
          },
        ],
      }) as any
    );

    const { GET } = await import('@/app/api/executions/[batchItemId]/artifacts/route');
    const response = await GET(
      new Request('http://localhost/api/executions/00000000-0000-0000-0000-000000000031/artifacts'),
      {
        params: Promise.resolve({
          batchItemId: '00000000-0000-0000-0000-000000000031',
        }),
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.artifactCount).toBe(1);
    expect(payload.artifacts[0].workspaceCode).toBe('democorp');
  });
});

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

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

function createSupabaseMock(options: {
  artifactRow?: Row | null;
  flagRows?: Row[];
}) {
  const artifactRow = options.artifactRow ?? null;
  const flagRows = options.flagRows ?? [];

  return {
    from: vi.fn((table: string) => {
      if (table === 'execution_artifacts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: artifactRow,
                error: null,
              })),
            })),
          })),
        };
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

function flagEnabled() {
  return [
    {
      id: 'flag-1',
      flag_key: 'artifact_offload_enabled',
      workspace_code: 'democorp',
      enabled: true,
      rollout_percentage: 100,
    },
  ];
}

function artifactRow(storageKey: string, overrides?: Row): Row {
  return {
    id: '00000000-0000-0000-0000-000000000101',
    workspace_code: 'democorp',
    project_code: 'CRM',
    batch_id: '00000000-0000-0000-0000-000000000021',
    batch_item_id: '00000000-0000-0000-0000-000000000031',
    artifact_type: 'html_report',
    storage_backend: 'local_disk',
    storage_key: storageKey,
    relative_path: storageKey,
    mime_type: 'text/html; charset=utf-8',
    size_bytes: 32,
    status: 'available',
    created_at: '2026-05-04T09:00:00Z',
    ...overrides,
  };
}

describe('GET /api/artifacts/[artifactId]/download', () => {
  let tempRoot = '';

  beforeEach(() => {
    vi.resetModules();
    getSupabaseServerMock.mockReset();
    verifyWorkspaceContextMock.mockReset();
    tempRoot = mkdtempSync(path.join(tmpdir(), 'automation-artifact-root-'));
    process.env.ARTIFACT_STORAGE_ROOT = tempRoot;
    process.env.ARTIFACT_OFFLOAD_ENABLED = 'true';
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace());
  });

  afterEach(async () => {
    delete process.env.ARTIFACT_STORAGE_ROOT;
    delete process.env.ARTIFACT_OFFLOAD_ENABLED;
    vi.restoreAllMocks();
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('downloads a local artifact with safe attachment headers', async () => {
    const storageKey =
      'democorp/CRM/00000000-0000-0000-0000-000000000021/00000000-0000-0000-0000-000000000031/report.html';
    const reportPath = path.join(tempRoot, storageKey);
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, '<html><body>artifact report</body></html>', 'utf-8');
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow(storageKey),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toContain('report.html');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(body).toContain('artifact report');
  });

  it('sanitizes text artifacts for workspace admin downloads', async () => {
    const storageKey =
      'democorp/CRM/00000000-0000-0000-0000-000000000021/00000000-0000-0000-0000-000000000031/report.html';
    const reportPath = path.join(tempRoot, storageKey);
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(
      reportPath,
      'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/CRM/tests/test_checkout.py", line 9',
      'utf-8'
    );
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow(storageKey),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('project://CRM/tests/test_checkout.py');
    expect(body).not.toContain('/opt/automation-platform');
    expect(body).not.toContain('workspaces/democorp/projects');
  });

  it('rejects cross-workspace artifact download for non-super admin users', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace('other'));
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow('html/report.html'),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );

    expect(response.status).toBe(403);
  });

  it('allows super admin users to download cross-workspace artifacts', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace('other', true));
    const storageKey =
      'democorp/CRM/00000000-0000-0000-0000-000000000021/00000000-0000-0000-0000-000000000031/report.html';
    const reportPath = path.join(tempRoot, storageKey);
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, '<html><body>super admin report</body></html>', 'utf-8');
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow(storageKey),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('super admin report');
  });

  it('keeps raw text artifacts available to super admin downloads', async () => {
    verifyWorkspaceContextMock.mockResolvedValue(verifiedWorkspace('other', true));
    const storageKey =
      'democorp/CRM/00000000-0000-0000-0000-000000000021/00000000-0000-0000-0000-000000000031/report.html';
    const reportPath = path.join(tempRoot, storageKey);
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(
      reportPath,
      'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/CRM/tests/test_checkout.py", line 9',
      'utf-8'
    );
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow(storageKey),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('/opt/automation-platform');
    expect(body).toContain('workspaces/democorp/projects/CRM/tests/test_checkout.py');
  });

  it('does not download artifacts while offload flag is disabled', async () => {
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow('html/report.html'),
        flagRows: [
          {
            id: 'flag-1',
            flag_key: 'artifact_offload_enabled',
            workspace_code: 'democorp',
            enabled: false,
            rollout_percentage: 0,
          },
        ],
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );

    expect(response.status).toBe(404);
  });

  it('blocks traversal storage pointers from artifact metadata rows', async () => {
    const secretPath = path.join(tempRoot, 'secret.html');
    writeFileSync(secretPath, '<html><body>secret</body></html>', 'utf-8');
    getSupabaseServerMock.mockReturnValue(
      createSupabaseMock({
        artifactRow: artifactRow('../secret.html'),
        flagRows: flagEnabled(),
      }) as any
    );

    const { GET } = await import('@/app/api/artifacts/[artifactId]/download/route');
    const response = await GET(
      new Request('http://localhost/api/artifacts/00000000-0000-0000-0000-000000000101/download'),
      {
        params: Promise.resolve({
          artifactId: '00000000-0000-0000-0000-000000000101',
        }),
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toContain('storage pointer');
  });
});

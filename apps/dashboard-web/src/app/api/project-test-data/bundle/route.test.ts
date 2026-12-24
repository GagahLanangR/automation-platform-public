import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/project-test-data/bundle/route';
import {
  listProjectTestDataAuditLogs,
  listProjectTestDataFields,
  listProjectTestDataGroups,
  listProjectTestDataRows,
  listProjectTestDataScenarioBindings,
  listProjectTestDataScenarioOptions,
} from '@/lib/project-test-data/project-test-data-store';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/project-test-data/project-test-data-store', () => ({
  listProjectTestDataAuditLogs: vi.fn(),
  listProjectTestDataFields: vi.fn(),
  listProjectTestDataGroups: vi.fn(),
  listProjectTestDataRows: vi.fn(),
  listProjectTestDataScenarioBindings: vi.fn(),
  listProjectTestDataScenarioOptions: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function success(items: unknown[], extra?: Record<string, unknown>) {
  return {
    success: true,
    data: {
      schemaReady: true,
      workspaceCode: 'democorp',
      projectCode: 'CRM',
      items,
      pagination: { limit: 100, offset: 0, total: items.length },
      ...extra,
    },
  };
}

describe('GET /api/project-test-data/bundle', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedListGroups = vi.mocked(listProjectTestDataGroups);
  const mockedListFields = vi.mocked(listProjectTestDataFields);
  const mockedListRows = vi.mocked(listProjectTestDataRows);
  const mockedListBindings = vi.mocked(listProjectTestDataScenarioBindings);
  const mockedListScenarioOptions = vi.mocked(listProjectTestDataScenarioOptions);
  const mockedListAuditLogs = vi.mocked(listProjectTestDataAuditLogs);

  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-1',
        workspaceCode: 'democorp',
        workspaceName: 'Democorp',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    mockedListGroups.mockResolvedValue(success([{ id: 'group-1', groupName: 'Login' }]) as any);
    mockedListFields.mockResolvedValue(success([{ id: 'field-1', label: 'Username' }]) as any);
    mockedListRows.mockResolvedValue(success([{ id: 'row-1', rowAlias: 'valid-user' }]) as any);
    mockedListBindings.mockResolvedValue(success([{ id: 'binding-1', bindingName: 'Smoke login' }]) as any);
    mockedListScenarioOptions.mockResolvedValue(success([{ id: 'scenario-1', scenarioName: 'Login smoke' }]) as any);
    mockedListAuditLogs.mockResolvedValue(success([{ id: 'audit-1', action: 'create' }]) as any);
  });

  it('requires Admin access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'User',
      workspaceCode: 'democorp',
      isAdmin: false,
      isSuperAdmin: false,
      workspace: null,
    });

    const res = await GET(new Request('http://localhost/api/project-test-data/bundle'));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden: admin access required');
    expect(mockedListGroups).not.toHaveBeenCalled();
  });

  it('returns one bundled payload for the Project Test Data page', async () => {
    const res = await GET(
      new Request('http://localhost/api/project-test-data/bundle?workspaceCode=democorp&projectCode=CRM')
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      schemaReady: true,
      warning: '',
      groups: [{ id: 'group-1', groupName: 'Login' }],
      fields: [{ id: 'field-1', label: 'Username' }],
      rows: [{ id: 'row-1', rowAlias: 'valid-user' }],
      bindings: [{ id: 'binding-1', bindingName: 'Smoke login' }],
      scenarioOptions: [{ id: 'scenario-1', scenarioName: 'Login smoke' }],
      audit: [{ id: 'audit-1', action: 'create' }],
    });
    expect(mockedListGroups).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedWorkspaceCode: 'democorp',
        projectCode: 'CRM',
        limit: 100,
        offset: 0,
      })
    );
    expect(mockedListFields).toHaveBeenCalledTimes(1);
    expect(mockedListRows).toHaveBeenCalledTimes(1);
    expect(mockedListBindings).toHaveBeenCalledTimes(1);
    expect(mockedListScenarioOptions).toHaveBeenCalledTimes(1);
    expect(mockedListAuditLogs).toHaveBeenCalledTimes(1);
  });

  it('passes through store failures with the original status', async () => {
    mockedListRows.mockResolvedValue({
      success: false,
      reasonCode: 'database_error',
      message: 'Gagal membaca data rows.',
      status: 500,
    } as any);

    const res = await GET(new Request('http://localhost/api/project-test-data/bundle'));
    const payload = await res.json();

    expect(res.status).toBe(500);
    expect(payload).toMatchObject({
      success: false,
      reasonCode: 'database_error',
      error: 'Gagal membaca data rows.',
    });
  });
});

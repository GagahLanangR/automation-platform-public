import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/validate-scenario/route';
import { resolveWorkspaceProjectRuntimeUrl } from '@/lib/create-scenarios/project-runtime-url-resolver';
import { recordWorkspaceProjectRuntimeUrlTemporaryOverride } from '@/lib/create-scenarios/project-runtime-url-store';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { resolveLocalValidationAvailability } from '@/lib/create-scenarios/project-workspace';
import { runSmokeTestForTarget } from '@/lib/create-scenarios/write-safety/smoke-test';

vi.mock('@/app/api/create-scenarios/ai/_shared', () => ({
  getCreateScenariosAiAdminContext: vi.fn(async () => ({
    isAdmin: true,
    authId: 'admin-1',
    role: 'admin',
    workspaceCode: 'democorp',
  })),
  createCreateScenariosAiForbiddenResponse: vi.fn(() =>
    new Response(JSON.stringify({ success: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  resolveLocalValidationAvailability: vi.fn(async () => ({
    available: true,
    reasonCode: 'available',
  })),
}));

vi.mock('@/lib/create-scenarios/queued-smoke-test', () => ({
  enqueueQueuedSmokeTest: vi.fn(async () => ({
    success: true,
    batchId: 'batch-1',
    queueStatus: 'queued',
  })),
}));

vi.mock('@/lib/create-scenarios/project-runtime-url-store', () => ({
  recordWorkspaceProjectRuntimeUrlTemporaryOverride: vi.fn(async () => ({
    success: true,
    data: {
      baseUrl: 'https://override.example/login',
      valueHash: 'hash-override',
      safePreview: 'https://override.example/login',
    },
  })),
}));

vi.mock('@/lib/create-scenarios/project-runtime-url-resolver', () => ({
  resolveWorkspaceProjectRuntimeUrl: vi.fn(async () => ({
    success: true,
    data: {
      workspaceCode: 'democorp',
      projectCode: 'CMS',
      parameterKey: 'project.base_url',
      baseUrl: '',
      source: 'empty',
      found: false,
      canEdit: true,
      warning: 'URL project belum diset.',
    },
  })),
}));

vi.mock('@/lib/create-scenarios/write-safety/smoke-test', () => ({
  runSmokeTestForTarget: vi.fn(async () => ({
    status: 'passed',
    targetTestFilePath: 'tests/test_login.py',
    userMessage: 'Validation pass.',
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({})),
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/validate-scenario', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/validate-scenario', () => {
  beforeEach(() => {
    vi.mocked(resolveLocalValidationAvailability).mockClear();
    vi.mocked(runSmokeTestForTarget).mockClear();
    vi.mocked(enqueueQueuedSmokeTest).mockClear();
    vi.mocked(recordWorkspaceProjectRuntimeUrlTemporaryOverride).mockClear();
    vi.mocked(resolveWorkspaceProjectRuntimeUrl).mockClear();
    vi.mocked(resolveWorkspaceProjectRuntimeUrl).mockResolvedValue({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'CMS',
        parameterKey: 'project.base_url',
        baseUrl: '',
        source: 'empty',
        found: false,
        canEdit: true,
        warning: 'URL project belum diset.',
      },
    } as any);
  });

  it('returns 409 when local validation is unavailable in dashboard runtime', async () => {
    vi.mocked(resolveLocalValidationAvailability).mockResolvedValueOnce({
      available: false,
      reasonCode: 'worker_workspace_unavailable',
      detail:
        'Local Validation tidak tersedia di runtime dashboard ini. Gunakan queued validation melalui worker pipeline.',
    });

    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        mode: 'local_validation_run',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain('Local Validation');
    expect(vi.mocked(runSmokeTestForTarget)).not.toHaveBeenCalled();
  });

  it('still runs local validation when worker workspace is available', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        mode: 'local_validation_run',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(runSmokeTestForTarget)).toHaveBeenCalledTimes(1);
  });

  it('derives queued validation target from pytestTarget when direct test path is missing', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CMS',
        pytestTarget: 'projects/CMS/tests/test_isi_konten_save.py',
        mode: 'queued_validation_run',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_isi_konten_save.py',
        preferredRunType: 'selected',
      }),
      expect.any(Object)
    );
  });

  it('uses authenticated admin id instead of client requestedBy for queued validation', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        mode: 'queued_validation_run',
        requestedBy: 'auto-scenario-generator',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedBy: 'admin-1',
      }),
      expect.any(Object)
    );
  });

  it('validates temporary runtime URL override before queued validation', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        mode: 'queued_validation_run',
        runtimeUrlOverride: {
          baseUrl: 'https://override.example/login',
        },
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(recordWorkspaceProjectRuntimeUrlTemporaryOverride)).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: expect.objectContaining({
          authId: 'admin-1',
          workspaceCode: 'democorp',
        }),
        projectCode: 'CMS',
        baseUrl: 'https://override.example/login',
      })
    );
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        runtimeUrlContext: expect.objectContaining({
          projectBaseUrl: 'https://override.example/login',
          baseUrlSource: 'temporary_override',
          valueHash: 'hash-override',
        }),
      }),
      expect.any(Object)
    );
  });

  it('sends stored Project URL context to queued validation when no manual override is used', async () => {
    vi.mocked(resolveWorkspaceProjectRuntimeUrl).mockResolvedValueOnce({
      success: true,
      data: {
        workspaceCode: 'democorp',
        projectCode: 'SHOP',
        parameterKey: 'project.base_url',
        baseUrl: 'https://demo.example.com/id',
        source: 'workspace_project_runtime_configs',
        found: true,
        canEdit: true,
        warning: '',
        safePreview: 'https://demo.example.com/id',
        valueHash: 'hash-shop',
      },
    } as any);

    const res = await POST(
      buildRequest({
        projectCode: 'SHOP',
        targetTestFilePath: 'tests/test_klik_menu_header.py',
        mode: 'queued_validation_run',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(recordWorkspaceProjectRuntimeUrlTemporaryOverride)).not.toHaveBeenCalled();
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        targetTestFilePath: 'tests/test_klik_menu_header.py',
        runtimeUrlContext: expect.objectContaining({
          projectBaseUrl: 'https://demo.example.com/id',
          baseUrlSource: 'workspace_project_runtime_configs',
          valueHash: 'hash-shop',
          usingTemporaryOverride: false,
        }),
      }),
      expect.any(Object)
    );
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/enqueue-smoke-test/route';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';

vi.mock('@/app/api/create-scenarios/ai/_shared', () => ({
  getCreateScenariosAiAdminContext: vi.fn(async () => ({
    isAdmin: true,
    authId: 'admin-1',
    workspaceCode: 'democorp',
  })),
  createCreateScenariosAiForbiddenResponse: vi.fn(() =>
    new Response(JSON.stringify({ success: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

vi.mock('@/lib/create-scenarios/queued-smoke-test', () => ({
  enqueueQueuedSmokeTest: vi.fn(async () => ({
    success: true,
    mode: 'queued_smoke_test',
    projectCode: 'CMS',
    targetTestFilePath: 'tests/test_generated.py',
    pytestTarget: 'projects/CMS/tests/test_generated.py',
    requestedBy: 'admin-1',
    environmentCodeUsed: 'staging_demo',
    runTypeRequested: 'selected',
    runTypeUsed: 'selected',
    fallbackUsed: false,
    matchedScenarioCount: 1,
    matchedScenarioIds: ['scenario-1'],
    batchId: 'batch-1',
    queuedCount: 1,
    queueStatus: 'queued',
    metadataTagged: true,
    warnings: [],
  })),
}));

vi.mock('@/lib/create-scenarios/generation-history', () => ({
  recordGenerationHistory: vi.fn(async () => ({ id: 'history-1' })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({})),
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/enqueue-smoke-test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/enqueue-smoke-test', () => {
  beforeEach(() => {
    vi.mocked(enqueueQueuedSmokeTest).mockClear();
  });

  it('uses authenticated admin identity and workspace instead of client supplied requestedBy', async () => {
    const response = await POST(
      buildRequest({
        projectCode: 'CMS',
        targetTestFilePath: 'tests/test_generated.py',
        requestedBy: 'spoofed-user-from-other-workspace',
        preferredRunType: 'selected',
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedBy: 'admin-1',
        workspaceCode: 'democorp',
      }),
      expect.any(Object)
    );
  });
});

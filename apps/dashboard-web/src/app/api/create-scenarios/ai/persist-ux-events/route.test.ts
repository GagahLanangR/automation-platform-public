import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/persist-ux-events/route';
import { recordGenerationHistory } from '@/lib/create-scenarios/generation-history';
import { assertProjectBelongsToWorkspace } from '@/lib/create-scenarios/project-workspace';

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

vi.mock('@/lib/create-scenarios/generation-history', () => ({
  recordGenerationHistory: vi.fn(async (input) => ({
    id: 'history-1',
    createdAt: input.createdAt || '2026-05-06T01:00:00.000Z',
    ...input,
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({ from: vi.fn() })),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  normalizeProjectCode: (value: string) => value.trim(),
  assertProjectBelongsToWorkspace: vi.fn(async () => ({
    id: 'module-1',
    module_code: 'CRM',
    module_name: 'CRM',
    workspace_code: 'democorp',
  })),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_WORKSPACE_ERROR';
    }
  },
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/persist-ux-events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/persist-ux-events', () => {
  beforeEach(() => {
    vi.mocked(recordGenerationHistory).mockClear();
    vi.mocked(assertProjectBelongsToWorkspace).mockClear();
  });

  it('persists sanitized UX event batches into generation history', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        workspaceCode: 'spoofed',
        sessionId: 'local-session-1',
        events: [
          {
            event: 'mode_selected',
            createdAt: '2026-05-06T01:00:00.000Z',
            flowMode: 'create_scenario',
            step: 1,
            projectCode: 'CRM',
            metadata: {
              ok: true,
              note: 'x'.repeat(400),
            },
          },
        ],
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.persistedCount).toBe(1);
    expect(vi.mocked(assertProjectBelongsToWorkspace)).toHaveBeenCalledWith(
      'CRM',
      'democorp'
    );
    expect(vi.mocked(recordGenerationHistory)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'CRM',
        workflowMode: 'manual_fast_path',
        applyMode: 'preview_only',
        pageWriteStatus: 'not_requested',
        testWriteStatus: 'not_requested',
        configWriteStatus: 'not_requested',
        smokeTestStatus: 'not_requested',
        requestedBy: 'admin-1',
        summary: expect.objectContaining({
          actionVariant: 'ux_event_batch',
          eventCount: 1,
          workspaceCode: 'democorp',
          events: [
            expect.objectContaining({
              event: 'mode_selected',
              workspaceCode: 'democorp',
              metadata: expect.objectContaining({
                ok: true,
                note: expect.stringMatching(/^x{120}$/),
              }),
            }),
          ],
        }),
      }),
      expect.objectContaining({
        supabaseServer: expect.anything(),
      })
    );
  });

  it('rejects empty or unknown event batches', async () => {
    const res = await POST(
      buildRequest({
        projectCode: 'CRM',
        events: [
          {
            event: 'unknown_event',
            createdAt: '2026-05-06T01:00:00.000Z',
          },
        ],
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(vi.mocked(recordGenerationHistory)).not.toHaveBeenCalled();
  });
});

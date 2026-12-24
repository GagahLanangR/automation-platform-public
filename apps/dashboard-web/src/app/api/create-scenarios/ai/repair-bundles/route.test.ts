import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/repair-bundles/route';
import { GET } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/route';
import { POST as APPLY_POST } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/apply/route';
import { POST as AUTO_HEAL_POST } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/auto-heal/route';
import { POST as ROLLBACK_POST } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/rollback/route';
import { POST as RERUN_VALIDATION_POST } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/rerun-validation/route';
import { GET as VALIDATION_STATUS_GET } from '@/app/api/create-scenarios/ai/repair-bundles/[bundleId]/validation-status/route';
import {
  assertProjectBelongsToWorkspace,
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';
import { runEditMiniAssistLlmAction } from '@/lib/create-scenarios/ai/actions/edit-mini-assist-action';
import { hashAiFixRepairContent } from '@/lib/create-scenarios/ai/validation-repair-bundle';
import {
  cleanupExpiredAiFixRepairBundles,
  clearAiFixRepairBundleMemoryStoreForTests,
  saveAiFixRepairBundle,
} from '@/lib/create-scenarios/ai/validation-repair-bundle-store';
import {
  createFileSnapshot,
  restoreFileSnapshot,
} from '@/lib/create-scenarios/write-safety/snapshot-store';
import { enqueueQueuedSmokeTest } from '@/lib/create-scenarios/queued-smoke-test';
import { runAiFixAutoRollbackWatch } from '@/lib/create-scenarios/ai/validation-repair-bundle-auto-rollback-watch';

const mockFiles = vi.hoisted(() => ({
  contentByPath: new Map<string, string>(),
}));

const mockQueuedStatus = vi.hoisted(() => ({
  payload: null as Record<string, unknown> | null,
}));

const mockAutoHealFlag = vi.hoisted(() => ({
  enabled: true,
  reason: 'enabled',
}));

const mockDatabase = vi.hoisted(() => ({
  cleanupDeletedCount: 0,
  persistedBundles: new Map<string, unknown>(),
  autoHealQuotaUsed: 0,
  autoHealQuotaMax: 10,
  unsafe: vi.fn(async (query: string, params?: unknown[]) => {
    const text = String(query);
    if (text.includes("to_regclass('public.ai_fix_repair_bundles')")) {
      return [{ exists: true }];
    }
    if (text.includes("to_regclass('public.ai_fix_auto_heal_daily_quotas')")) {
      return [{ exists: true }];
    }
    if (text.includes('insert into public.ai_fix_repair_bundles')) {
      const id = String(Array.isArray(params) ? params[0] : '');
      const bundleJson = Array.isArray(params) ? params[15] : null;
      mockDatabase.persistedBundles.set(id, bundleJson);
      return [];
    }
    if (text.includes('insert into public.ai_fix_repair_bundle_events')) {
      return [];
    }
    if (text.includes('select bundle_json') && text.includes('from public.ai_fix_repair_bundles')) {
      const id = String(Array.isArray(params) ? params[0] : '');
      const bundleJson = mockDatabase.persistedBundles.get(id);
      return bundleJson ? [{ bundle_json: bundleJson }] : [];
    }
    if (text.includes('delete from public.ai_fix_repair_bundles')) {
      return [{ deleted_count: mockDatabase.cleanupDeletedCount }];
    }
    if (text.includes('insert into public.ai_fix_auto_heal_daily_quotas')) {
      if (mockDatabase.autoHealQuotaUsed >= mockDatabase.autoHealQuotaMax) {
        return [];
      }
      mockDatabase.autoHealQuotaUsed += 1;
      return [
        {
          used_count: mockDatabase.autoHealQuotaUsed,
          max_count: mockDatabase.autoHealQuotaMax,
        },
      ];
    }
    if (text.includes('from public.ai_fix_auto_heal_daily_quotas')) {
      return [
        {
          used_count: mockDatabase.autoHealQuotaUsed,
          max_count: mockDatabase.autoHealQuotaMax,
        },
      ];
    }
    if (text.includes('insert into public.ai_fix_auto_heal_attempts')) {
      return [];
    }
    return [];
  }),
}));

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

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  normalizeProjectCode: (value: string) => value.trim(),
  assertProjectBelongsToWorkspace: vi.fn(async () => ({
    id: 'module-1',
    module_code: 'SHOP',
    module_name: 'SHOP',
    workspace_code: 'democorp',
  })),
  readWorkerProjectFile: vi.fn(async ({ filePath }: { filePath: string }) => ({
    projectCode: 'SHOP',
    filePath,
    content: mockFiles.contentByPath.get(filePath) || 'def test_klik_menu_header(page): pass\n',
  })),
  writeWorkerProjectFile: vi.fn(
    async ({ filePath, content }: { filePath: string; content: string }) => {
      mockFiles.contentByPath.set(filePath, content);
      return {
        projectCode: 'SHOP',
        filePath,
      };
    }
  ),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status: number;
    code: string;

    constructor(message: string, options?: { status?: number; code?: string }) {
      super(message);
      this.status = options?.status ?? 400;
      this.code = options?.code ?? 'CS_PROJECT_WORKSPACE_ERROR';
    }
  },
}));

vi.mock('@/lib/create-scenarios/ai/actions/edit-mini-assist-action', () => ({
  runEditMiniAssistLlmAction: vi.fn(async (input) => ({
    success: true,
    action: 'fix_validation_failure',
    projectCode: input.projectCode,
    filePath: input.filePath,
    summary: 'patched',
    warnings: [],
    sourceContext: {
      usedSelectedCode: false,
      usedFileContent: true,
      usedDomHtml: false,
    },
    suggestion: {
      summary: 'safe patch',
      warnings: [],
      explanation: `Safe patch proposal for ${input.filePath}`,
      suggestedCode: `${input.fileContent}\n# safe wait added by AI Fix bundle\n`,
      suggestedSelectors: [],
      possibleActions: ['replace_file'],
      runtimeValueHints: [],
      recommendedApplyMode: 'replace_file',
    },
    providerMeta: { mode: 'llm', attempts: 1, durationMs: 10 },
  })),
}));

vi.mock('@/lib/create-scenarios/write-safety/snapshot-project-root', () => ({
  resolveSnapshotProjectRoot: vi.fn(async () => 'D:/mock/project/root'),
}));

vi.mock('@/lib/create-scenarios/write-safety/snapshot-store', () => ({
  createFileSnapshot: vi.fn(async ({ targetFilePath }: { targetFilePath: string }) => ({
    snapshotId: `snap-${targetFilePath.replace(/[^a-z0-9]+/gi, '-')}`,
    projectCode: 'SHOP',
    targetFilePath,
    createdAt: '2026-05-14T00:00:00.000Z',
    storageKey: `${targetFilePath}.json`,
    bytes: 10,
    contentHash: 'hash',
    content: 'original',
    sourceAction: 'apply_ai_fix_repair_bundle',
    reason: 'test',
  })),
  restoreFileSnapshot: vi.fn(async ({ targetFilePath, snapshotId }: { targetFilePath: string; snapshotId: string }) => ({
    restoredAt: '2026-05-14T00:00:01.000Z',
    projectCode: 'SHOP',
    targetFilePath,
    snapshotId,
    bytesWritten: 10,
  })),
}));

vi.mock('@/lib/create-scenarios/queued-smoke-test', () => ({
  enqueueQueuedSmokeTest: vi.fn(async () => ({
    success: true,
    mode: 'queued_smoke_test',
    projectCode: 'SHOP',
    targetTestFilePath: 'tests/test_klik_menu_header.py',
    pytestTarget: 'projects/SHOP/tests/test_klik_menu_header.py',
    requestedBy: 'admin-1',
    environmentCodeUsed: 'staging_demo',
    runTypeRequested: 'selected',
    runTypeUsed: 'selected',
    fallbackUsed: false,
    matchedScenarioCount: 1,
    matchedScenarioIds: ['scenario-1'],
    batchId: 'batch-rerun-1',
    queuedCount: 1,
    queueStatus: 'queued',
    sourceAction: 'ai_fix_repair_bundle_rerun_validation',
    warnings: [],
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(() => mockDatabase),
  getSupabaseServer: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: [{ id: 'queue-rerun-1' }], error: null })),
    })),
  })),
}));

vi.mock('@/lib/feature-flags', () => ({
  evaluateFeatureFlag: vi.fn(async () => ({
    flagKey: 'self_healing_auto_apply_enabled',
    enabled: mockAutoHealFlag.enabled,
    matchedScope: mockAutoHealFlag.enabled ? 'workspace' : 'default_off',
    rolloutPercentage: mockAutoHealFlag.enabled ? 100 : 0,
    reason: mockAutoHealFlag.reason,
    row: null,
  })),
}));

vi.mock('@/app/api/create-scenarios/ai/queued-smoke-status/route', () => ({
  POST: vi.fn(async () =>
    new Response(
      JSON.stringify(
        mockQueuedStatus.payload || {
          success: true,
          batchId: 'batch-rerun-1',
          batchStatus: 'completed',
          queueStatus: 'completed',
          detailUrl: '/execution-history/batch-rerun-1',
          queueItems: [
            {
              queueItemId: 'queue-rerun-1',
              queueStatus: 'completed',
              attemptCount: 1,
            },
          ],
          stepSummary: {
            total: 3,
            passed: 3,
            failed: 0,
            error: 0,
            running: 0,
            pending: 0,
            skipped: 0,
          },
          warnings: [],
        }
      ),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }
    )
  ),
}));

function buildPostRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/repair-bundles', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function buildAutoRollbackWatchSupabase() {
  return {
    from: vi.fn((table: string) => {
      if (table === 'execution_batches') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn(async () => ({
            data: {
              id: 'batch-rerun-1',
              batch_status: 'completed_with_failures',
              requested_at: '2026-05-14T00:00:00.000Z',
              started_at: '2026-05-14T00:00:01.000Z',
              finished_at: '2026-05-14T00:00:05.000Z',
            },
            error: null,
          })),
        };
      }
      if (table === 'execution_queue_items') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          limit: vi.fn(async () => ({
            data: [
              {
                id: 'queue-rerun-1',
                batch_item_id: 'batch-item-1',
                queue_status: 'completed',
                attempt_count: 1,
                updated_at: '2026-05-14T00:00:05.000Z',
              },
            ],
            error: null,
          })),
        };
      }
      if (table === 'execution_item_logs') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          limit: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      if (table === 'execution_item_step_results') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          limit: vi.fn(async () => ({
            data: [
              {
                batch_item_id: 'batch-item-1',
                step_no: 4,
                step_name: 'Produk',
                step_status: 'failed',
                action_type: 'click',
                target: 'navbar-link-desktop-product',
                error_message: 'Locator produk tidak visible.',
              },
            ],
            error: null,
          })),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn(async () => ({ data: [], error: null })),
        maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      };
    }),
  };
}

describe('POST /api/create-scenarios/ai/repair-bundles', () => {
  beforeEach(() => {
    clearAiFixRepairBundleMemoryStoreForTests();
    mockDatabase.persistedBundles.clear();
    mockDatabase.cleanupDeletedCount = 0;
    mockDatabase.autoHealQuotaUsed = 0;
    mockDatabase.autoHealQuotaMax = 10;
    mockDatabase.unsafe.mockClear();
    (globalThis as any).__automationPlatformAiFixRepairBundleTableCheck = undefined;
    (globalThis as any).__automationPlatformAiFixAutoHealQuotaTableCheck = undefined;
    (globalThis as any).__automationPlatformAiFixRepairBundleLastCleanupAt = undefined;
    process.env.AI_FIX_MULTI_FILE_REPAIR = 'true';
    process.env.AI_FIX_MULTI_FILE_APPLY = 'true';
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'false';
    mockAutoHealFlag.enabled = true;
    mockAutoHealFlag.reason = 'enabled';
    mockFiles.contentByPath.clear();
    mockFiles.contentByPath.set(
      'pages/klik_menu_header.py',
      [
        'class KlikMenuHeaderPage:',
        '    def run_generated_steps(self):',
        '        self.page.get_by_test_id("navbar-link-desktop-product").click()',
      ].join('\n')
    );
    mockFiles.contentByPath.set('tests/test_klik_menu_header.py', 'def test_klik_menu_header(page): pass\n');
    mockFiles.contentByPath.set('conftest.py', 'def config():\n    return {}\n');
    vi.mocked(assertProjectBelongsToWorkspace).mockClear();
    vi.mocked(readWorkerProjectFile).mockClear();
    vi.mocked(writeWorkerProjectFile).mockClear();
    vi.mocked(writeWorkerProjectFile).mockImplementation(async ({ filePath, content }) => {
      mockFiles.contentByPath.set(filePath, content);
      return {
        projectCode: 'SHOP',
        filePath,
      };
    });
    vi.mocked(runEditMiniAssistLlmAction).mockClear();
    vi.mocked(createFileSnapshot).mockClear();
    vi.mocked(restoreFileSnapshot).mockClear();
    vi.mocked(enqueueQueuedSmokeTest).mockClear();
    mockQueuedStatus.payload = null;
  });

  it('creates a workspace-scoped read-only repair bundle', async () => {
    const res = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: [
          'TimeoutError: waiting for locator to be visible',
          'File "projects/SHOP/pages/klik_menu_header.py", line 44, in run_generated_steps',
        ].join('\n'),
        relatedFilePaths: ['pages/klik_menu_header.py'],
        sourceBatchId: 'batch-1',
        sourceQueueItemId: 'queue-1',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.bundle.task).toBe('ai_fix_multi_file_repair');
    expect(payload.bundle.status).toBe('draft');
    expect(payload.bundle.workspaceCode).toBe('democorp');
    expect(payload.bundle.sourceBatchId).toBe('batch-1');
    expect(payload.bundle.patches.length).toBeGreaterThanOrEqual(1);
    expect(payload.bundle.patches.every((patch: { filePath: string }) => !patch.filePath.startsWith('helpers/'))).toBe(
      true
    );
    expect(vi.mocked(assertProjectBelongsToWorkspace)).toHaveBeenCalledWith('SHOP', 'democorp');
    expect(mockDatabase.persistedBundles.has(payload.bundle.id)).toBe(true);

    clearAiFixRepairBundleMemoryStoreForTests();
    const getRes = await GET(
      new Request(`http://localhost/api/create-scenarios/ai/repair-bundles/${payload.bundle.id}`),
      { params: Promise.resolve({ bundleId: payload.bundle.id }) }
    );
    const getPayload = await getRes.json();

    expect(getRes.status).toBe(200);
    expect(getPayload.bundle.id).toBe(payload.bundle.id);
  });

  it('cleans expired durable repair bundles through the 30-day retention helper', async () => {
    mockDatabase.cleanupDeletedCount = 2;

    const result = await cleanupExpiredAiFixRepairBundles({
      sql: mockDatabase as any,
      now: new Date('2026-06-15T00:00:00.000Z'),
    });

    expect(result.deletedCount).toBe(2);
    expect(
      mockDatabase.unsafe.mock.calls.some(([query]) =>
        String(query).includes('delete from public.ai_fix_repair_bundles')
      )
    ).toBe(true);
  });

  it('keeps blocked helper paths out of patches', async () => {
    const res = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: 'AttributeError in projects/SHOP/helpers/private_secret.py',
        relatedFiles: [
          {
            filePath: 'helpers/private_secret.py',
            content: 'TOKEN = "secret"\n',
            role: 'helper',
          },
        ],
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(
      payload.bundle.patches.every((patch: { filePath: string }) => !patch.filePath.startsWith('helpers/'))
    ).toBe(true);
    expect(vi.mocked(runEditMiniAssistLlmAction)).not.toHaveBeenCalledWith(
      expect.objectContaining({ filePath: 'helpers/private_secret.py' })
    );
  });

  it('does not pass secret-like support files into AI repair context', async () => {
    mockFiles.contentByPath.set('helpers/private_secret.py', 'TOKEN = "secret"\n');
    const res = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: 'TimeoutError in projects/SHOP/pages/klik_menu_header.py',
        relatedFilePaths: ['helpers/private_secret.py'],
        relatedFiles: [
          {
            filePath: 'helpers/credential_store.py',
            content: 'API_KEY = "super-secret"\n',
            role: 'helper',
          },
        ],
      })
    );
    const payload = await res.json();
    const llmCalls = vi.mocked(runEditMiniAssistLlmAction).mock.calls;

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.warnings.join(' ')).toContain('credential_store.py');
    expect(JSON.stringify(llmCalls)).not.toContain('private_secret.py');
    expect(JSON.stringify(llmCalls)).not.toContain('credential_store.py');
    expect(vi.mocked(readWorkerProjectFile)).not.toHaveBeenCalledWith(
      expect.objectContaining({ filePath: 'helpers/private_secret.py' })
    );
  });

  it('allows safe workspace-internal helper patches in repair bundles', async () => {
    const res = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: 'AttributeError in projects/SHOP/helpers/navigation.py',
        relatedFiles: [
          {
            filePath: 'helpers/navigation.py',
            content: 'def click_menu(page, test_id):\n    page.get_by_test_id(test_id).click()\n',
            role: 'helper',
          },
        ],
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.bundle.patches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: 'helpers/navigation.py',
          risk: 'medium',
          blastRadius: 'moderate',
        }),
      ])
    );
    expect(vi.mocked(runEditMiniAssistLlmAction)).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: 'helpers/navigation.py' })
    );
  });

  it('can be disabled by feature flag env', async () => {
    process.env.AI_FIX_MULTI_FILE_REPAIR = 'false';

    const res = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
      })
    );
    const payload = await res.json();

    expect(res.status).toBe(423);
    expect(payload.success).toBe(false);
  });

  it('applies selected patches with snapshots and bundle status update', async () => {
    const createRes = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: [
          'TimeoutError: waiting for locator to be visible',
          'File "projects/SHOP/pages/klik_menu_header.py", line 44, in run_generated_steps',
        ].join('\n'),
        relatedFilePaths: ['pages/klik_menu_header.py'],
      })
    );
    const createPayload = await createRes.json();
    const selectedFilePath = createPayload.bundle.patches[0].filePath;

    const applyRes = await APPLY_POST(
      new Request(
        `http://localhost/api/create-scenarios/ai/repair-bundles/${createPayload.bundle.id}/apply`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ selectedFilePaths: [selectedFilePath] }),
        }
      ),
      { params: Promise.resolve({ bundleId: createPayload.bundle.id }) }
    );
    const applyPayload = await applyRes.json();

    expect(applyRes.status).toBe(200);
    expect(applyPayload.success).toBe(true);
    expect(applyPayload.appliedFiles).toEqual([selectedFilePath]);
    expect(applyPayload.snapshotIds).toHaveLength(1);
    expect(applyPayload.bundle.status).toBe('applied');
    expect(vi.mocked(createFileSnapshot)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(writeWorkerProjectFile)).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: selectedFilePath })
    );
  });

  it('blocks apply when current file hash differs from bundle originalHash', async () => {
    const createRes = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: [
          'TimeoutError: waiting for locator to be visible',
          'File "projects/SHOP/pages/klik_menu_header.py", line 44, in run_generated_steps',
        ].join('\n'),
        relatedFilePaths: ['pages/klik_menu_header.py'],
      })
    );
    const createPayload = await createRes.json();
    const selectedFilePath = createPayload.bundle.patches[0].filePath;
    mockFiles.contentByPath.set(selectedFilePath, 'modified after bundle\n');

    const applyRes = await APPLY_POST(
      new Request(
        `http://localhost/api/create-scenarios/ai/repair-bundles/${createPayload.bundle.id}/apply`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ selectedFilePaths: [selectedFilePath] }),
        }
      ),
      { params: Promise.resolve({ bundleId: createPayload.bundle.id }) }
    );
    const applyPayload = await applyRes.json();

    expect(applyRes.status).toBe(409);
    expect(applyPayload.success).toBe(false);
    expect(applyPayload.code).toBe('AI_FIX_REPAIR_HASH_CONFLICT');
    expect(vi.mocked(createFileSnapshot)).not.toHaveBeenCalled();
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('blocks manual apply for repair bundle paths outside the AI Fix allowlist', async () => {
    const secretHelperContent = 'TOKEN = "secret"\n';
    mockFiles.contentByPath.set('helpers/private_secret.py', secretHelperContent);
    saveAiFixRepairBundle({
      id: 'bundle-apply-secret-helper-blocked',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'blocked apply bundle',
      rootCause: {
        title: 'secret helper',
        explanation: 'secret helper must not be applied',
        primaryFilePath: 'helpers/private_secret.py',
        failureType: 'base_page_helper',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'helpers/private_secret.py',
          reason: 'blocked',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(secretHelperContent),
          patchedCode: `${secretHelperContent}\n# unsafe\n`,
          changeType: 'fix_helper',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const applyRes = await APPLY_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-apply-secret-helper-blocked/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ selectedFilePaths: ['helpers/private_secret.py'] }),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-apply-secret-helper-blocked' }) }
    );
    const applyPayload = await applyRes.json();

    expect(applyRes.status).toBe(409);
    expect(applyPayload.success).toBe(false);
    expect(applyPayload.code).toBe('AI_FIX_REPAIR_APPLY_PATH_BLOCKED');
    expect(vi.mocked(readWorkerProjectFile)).not.toHaveBeenCalled();
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('restores already written files when a later write fails', async () => {
    const pageContent = mockFiles.contentByPath.get('pages/klik_menu_header.py') || '';
    const testContent = mockFiles.contentByPath.get('tests/test_klik_menu_header.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-write-fail',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'test bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'pages/klik_menu_header.py',
          reason: 'patch page',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(pageContent),
          patchedCode: `${pageContent}\n# patch page\n`,
          changeType: 'add_wait',
          confidence: 'high',
        },
        {
          filePath: 'tests/test_klik_menu_header.py',
          reason: 'patch test',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(testContent),
          patchedCode: `${testContent}\n# patch test\n`,
          changeType: 'other',
          confidence: 'medium',
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });
    let writeCount = 0;
    vi.mocked(writeWorkerProjectFile).mockImplementation(async ({ filePath, content }) => {
      writeCount += 1;
      if (writeCount === 2) {
        throw new Error('disk full');
      }
      mockFiles.contentByPath.set(filePath, content);
      return { projectCode: 'SHOP', filePath };
    });

    const applyRes = await APPLY_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-write-fail/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          selectedFilePaths: ['pages/klik_menu_header.py', 'tests/test_klik_menu_header.py'],
        }),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-write-fail' }) }
    );
    const applyPayload = await applyRes.json();

    expect(applyRes.status).toBe(500);
    expect(applyPayload.success).toBe(false);
    expect(applyPayload.code).toBe('AI_FIX_REPAIR_WRITE_FAILED');
    expect(applyPayload.rolledBackFiles).toEqual(['pages/klik_menu_header.py']);
    expect(vi.mocked(restoreFileSnapshot)).toHaveBeenCalledWith(
      expect.objectContaining({
        targetFilePath: 'pages/klik_menu_header.py',
      }),
      expect.any(Object)
    );
  });

  it('rolls back an applied repair bundle from stored snapshot metadata', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-rollback',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'applied',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'test bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      appliedFilePaths: ['pages/klik_menu_header.py'],
      snapshotIds: ['snap-page'],
    });

    const rollbackRes = await ROLLBACK_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-rollback/rollback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-rollback' }) }
    );
    const rollbackPayload = await rollbackRes.json();

    expect(rollbackRes.status).toBe(200);
    expect(rollbackPayload.success).toBe(true);
    expect(rollbackPayload.rolledBackFiles).toEqual(['pages/klik_menu_header.py']);
    expect(rollbackPayload.bundle.status).toBe('rolled_back');
    expect(vi.mocked(restoreFileSnapshot)).toHaveBeenCalledWith(
      expect.objectContaining({
        targetFilePath: 'pages/klik_menu_header.py',
        snapshotId: 'snap-page',
      }),
      expect.any(Object)
    );
  });

  it('reruns validation for an applied bundle and links the batch to the bundle', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-rerun',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'applied',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'test bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      appliedFilePaths: ['pages/klik_menu_header.py'],
      snapshotIds: ['snap-page'],
    });

    const rerunRes = await RERUN_VALIDATION_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-rerun/rerun-validation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-rerun' }) }
    );
    const rerunPayload = await rerunRes.json();

    expect(rerunRes.status).toBe(200);
    expect(rerunPayload.success).toBe(true);
    expect(rerunPayload.batchId).toBe('batch-rerun-1');
    expect(rerunPayload.queueItemId).toBe('queue-rerun-1');
    expect(rerunPayload.bundle.status).toBe('validation_pending');
    expect(rerunPayload.bundle.validationBatchId).toBe('batch-rerun-1');
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        targetTestFilePath: 'tests/test_klik_menu_header.py',
        preferredRunType: 'selected',
        workspaceCode: 'democorp',
      }),
      expect.any(Object)
    );
  });

  it('reads validation status and marks bundle validation passed', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-status-pass',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_pending',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'test bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      validationBatchId: 'batch-rerun-1',
      validationStatus: 'pending',
    });

    const statusRes = await VALIDATION_STATUS_GET(
      new Request(
        'http://localhost/api/create-scenarios/ai/repair-bundles/bundle-status-pass/validation-status'
      ),
      { params: Promise.resolve({ bundleId: 'bundle-status-pass' }) }
    );
    const statusPayload = await statusRes.json();

    expect(statusRes.status).toBe(200);
    expect(statusPayload.success).toBe(true);
    expect(statusPayload.status).toBe('passed');
    expect(statusPayload.bundle.status).toBe('validation_passed');
    expect(statusPayload.executionHistoryUrl).toBe('/execution-history/batch-rerun-1');
  });

  it('marks completed-with-failures validation as failed and allows a new repair iteration', async () => {
    mockQueuedStatus.payload = {
      success: true,
      batchId: 'batch-rerun-1',
      batchStatus: 'completed_with_failures',
      queueStatus: 'completed',
      detailUrl: '/execution-history/batch-rerun-1',
      queueItems: [
        {
          queueItemId: 'queue-rerun-1',
          queueStatus: 'completed',
          attemptCount: 1,
        },
      ],
      stepSummary: {
        total: 4,
        passed: 3,
        failed: 1,
        error: 0,
        running: 0,
        pending: 0,
        skipped: 0,
      },
      failureDetail: {
        source: 'step_result',
        severity: 'failed',
        title: 'Gagal di langkah: Produk',
        message: 'Locator produk tidak visible.',
        stepNo: 4,
        stepName: 'Produk',
        actionType: 'click',
        target: 'navbar-link-desktop-product',
        queueItemId: 'queue-rerun-1',
      },
      warnings: [],
    };
    saveAiFixRepairBundle({
      id: 'bundle-status-fail',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_pending',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      repairIteration: 1,
      summary: 'test bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      validationBatchId: 'batch-rerun-1',
      validationStatus: 'pending',
    });

    const statusRes = await VALIDATION_STATUS_GET(
      new Request(
        'http://localhost/api/create-scenarios/ai/repair-bundles/bundle-status-fail/validation-status'
      ),
      { params: Promise.resolve({ bundleId: 'bundle-status-fail' }) }
    );
    const statusPayload = await statusRes.json();

    expect(statusRes.status).toBe(200);
    expect(statusPayload.success).toBe(true);
    expect(statusPayload.status).toBe('failed');
    expect(statusPayload.bundle.status).toBe('validation_failed');
    expect(statusPayload.canGenerateNewRepair).toBe(true);
    expect(statusPayload.failureDetail.title).toBe('Gagal di langkah: Produk');
  });

  it('increments repair iteration only from a matching failed source bundle', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-source-failed',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_failed',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      repairIteration: 1,
      summary: 'failed source bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
    });

    const createRes = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        failureText: 'TimeoutError: waiting for locator to be visible',
        relatedFilePaths: ['pages/klik_menu_header.py'],
        sourceRepairBundleId: 'bundle-source-failed',
      })
    );
    const createPayload = await createRes.json();

    expect(createRes.status).toBe(200);
    expect(createPayload.success).toBe(true);
    expect(createPayload.bundle.sourceRepairBundleId).toBe('bundle-source-failed');
    expect(createPayload.bundle.repairIteration).toBe(2);
  });

  it('blocks new repair generation from a non-failed source bundle', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-source-pending',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_pending',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'pending source bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
    });

    const createRes = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        sourceRepairBundleId: 'bundle-source-pending',
      })
    );
    const createPayload = await createRes.json();

    expect(createRes.status).toBe(409);
    expect(createPayload.success).toBe(false);
    expect(createPayload.code).toBe('AI_FIX_SOURCE_REPAIR_BUNDLE_STATUS_BLOCKED');
  });

  it('blocks new repair generation after the max iteration limit', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-source-limit',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_failed',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      repairIteration: 2,
      summary: 'limit source bundle',
      rootCause: {
        title: 'test',
        explanation: 'test',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
    });

    const createRes = await POST(
      buildPostRequest({
        projectCode: 'SHOP',
        validationTargetPath: 'tests/test_klik_menu_header.py',
        sourceRepairBundleId: 'bundle-source-limit',
      })
    );
    const createPayload = await createRes.json();

    expect(createRes.status).toBe(409);
    expect(createPayload.success).toBe(false);
    expect(createPayload.code).toBe('AI_FIX_REPAIR_ITERATION_LIMIT_REACHED');
    expect(createPayload.repairIteration).toBe(2);
  });

  it('blocks controlled auto-heal when the feature flag is off', async () => {
    const pageContent = mockFiles.contentByPath.get('pages/klik_menu_header.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-auto-flag-off',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'pages/klik_menu_header.py',
          reason: 'add wait',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(pageContent),
          patchedCode: `${pageContent}\n# auto safe wait\n`,
          changeType: 'add_wait',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-flag-off/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-flag-off' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(423);
    expect(autoPayload.success).toBe(false);
    expect(autoPayload.code).toBe('AI_FIX_AUTO_HEAL_DISABLED');
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('blocks controlled auto-heal when DB workspace allowlist flag is off', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    mockAutoHealFlag.enabled = false;
    mockAutoHealFlag.reason = 'disabled_or_rollout_blocked';
    const pageContent = mockFiles.contentByPath.get('pages/klik_menu_header.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-auto-db-flag-off',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'pages/klik_menu_header.py',
          reason: 'add wait',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(pageContent),
          patchedCode: `${pageContent}\n# auto safe wait\n`,
          changeType: 'add_wait',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-db-flag-off/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-db-flag-off' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(423);
    expect(autoPayload.success).toBe(false);
    expect(autoPayload.code).toBe('AI_FIX_AUTO_HEAL_DISABLED');
    expect(autoPayload.decision.reasons.join(' ')).toContain('DB feature flag');
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('auto-heals an eligible low-risk repair bundle and queues validation', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    const pageContent = mockFiles.contentByPath.get('pages/klik_menu_header.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-auto-eligible',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'pages/klik_menu_header.py',
          reason: 'add wait',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(pageContent),
          patchedCode: `${pageContent}\n# auto safe wait\n`,
          changeType: 'add_wait',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-eligible/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-eligible' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(200);
    expect(autoPayload.success).toBe(true);
    expect(autoPayload.decision.eligible).toBe(true);
    expect(autoPayload.applyResult.appliedFiles).toEqual(['pages/klik_menu_header.py']);
    expect(autoPayload.validationResult.batchId).toBe('batch-rerun-1');
    expect(autoPayload.bundle.status).toBe('validation_pending');
    expect(autoPayload.bundle.autoHeal.status).toBe('applied_validation_pending');
    expect(vi.mocked(writeWorkerProjectFile)).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: 'pages/klik_menu_header.py' })
    );
    expect(vi.mocked(enqueueQueuedSmokeTest)).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceAction: 'ai_fix_auto_heal_validation',
        workspaceCode: 'democorp',
      }),
      expect.any(Object)
    );
    expect(
      mockDatabase.unsafe.mock.calls.some(([query]) =>
        String(query).includes('insert into public.ai_fix_auto_heal_daily_quotas')
      )
    ).toBe(true);
  });

  it('blocks controlled auto-heal when DB daily quota is exhausted', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    mockDatabase.autoHealQuotaUsed = 10;
    mockDatabase.autoHealQuotaMax = 10;
    const pageContent = mockFiles.contentByPath.get('pages/klik_menu_header.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-auto-db-quota-exhausted',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'pages/klik_menu_header.py',
          reason: 'add wait',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(pageContent),
          patchedCode: `${pageContent}\n# auto safe wait\n`,
          changeType: 'add_wait',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-db-quota-exhausted/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-db-quota-exhausted' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(429);
    expect(autoPayload.success).toBe(false);
    expect(autoPayload.code).toBe('AI_FIX_AUTO_HEAL_RATE_LIMITED');
    expect(autoPayload.error).toContain('10/10');
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
    expect(
      mockDatabase.unsafe.mock.calls.some(([query]) =>
        String(query).includes('insert into public.ai_fix_auto_heal_attempts')
      )
    ).toBe(true);
  });

  it('auto-heals project conftest.py within the active workspace/module boundary', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    const conftestContent = mockFiles.contentByPath.get('conftest.py') || '';
    saveAiFixRepairBundle({
      id: 'bundle-auto-conftest-project-scoped',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'blocked auto bundle',
      rootCause: {
        title: 'fixture config',
        explanation: 'conftest needs update',
        primaryFilePath: 'conftest.py',
        failureType: 'fixture_config',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'conftest.py',
          reason: 'add fixture',
          risk: 'medium',
          blastRadius: 'moderate',
          originalHash: hashAiFixRepairContent(conftestContent),
          patchedCode: `${conftestContent}\n# fixture patch\n`,
          changeType: 'add_fixture',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-conftest-project-scoped/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-conftest-project-scoped' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(200);
    expect(autoPayload.success).toBe(true);
    expect(autoPayload.decision.selectedFilePaths).toEqual(['conftest.py']);
    expect(vi.mocked(writeWorkerProjectFile)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        workspaceCode: 'democorp',
        filePath: 'conftest.py',
      })
    );
  });

  it('auto-heals safe helper and runtime config files inside the active workspace/module boundary', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    const helperContent = 'def click_menu(page, test_id):\n    page.get_by_test_id(test_id).click()\n';
    const runtimeConfigContent = 'BASE_URL_KEY = "base_url"\n';
    mockFiles.contentByPath.set('helpers/navigation.py', helperContent);
    mockFiles.contentByPath.set('config/runtime.py', runtimeConfigContent);
    saveAiFixRepairBundle({
      id: 'bundle-auto-support-project-scoped',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'support auto bundle',
      rootCause: {
        title: 'helper and runtime config',
        explanation: 'support files need controlled update',
        primaryFilePath: 'helpers/navigation.py',
        failureType: 'base_page_helper',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'helpers/navigation.py',
          reason: 'make helper wait safer',
          risk: 'medium',
          blastRadius: 'moderate',
          originalHash: hashAiFixRepairContent(helperContent),
          patchedCode: `${helperContent}\n# safe helper patch\n`,
          changeType: 'fix_helper',
          confidence: 'high',
          linesChanged: 2,
        },
        {
          filePath: 'config/runtime.py',
          reason: 'add runtime default helper',
          risk: 'medium',
          blastRadius: 'moderate',
          originalHash: hashAiFixRepairContent(runtimeConfigContent),
          patchedCode: `${runtimeConfigContent}\nDEFAULT_TIMEOUT_MS = 10000\n`,
          changeType: 'add_config',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-support-project-scoped/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-support-project-scoped' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(200);
    expect(autoPayload.success).toBe(true);
    expect(autoPayload.decision.selectedFilePaths).toEqual(['helpers/navigation.py', 'config/runtime.py']);
    expect(vi.mocked(writeWorkerProjectFile)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        workspaceCode: 'democorp',
        filePath: 'helpers/navigation.py',
      })
    );
    expect(vi.mocked(writeWorkerProjectFile)).toHaveBeenCalledWith(
      expect.objectContaining({
        projectCode: 'SHOP',
        workspaceCode: 'democorp',
        filePath: 'config/runtime.py',
      })
    );
  });

  it('blocks controlled auto-heal for shared/helper-like files even when metadata says low risk', async () => {
    process.env.SELF_HEALING_AUTO_APPLY_ENABLED = 'true';
    const secretHelperContent = 'TOKEN = "secret"\n';
    mockFiles.contentByPath.set('helpers/private_secret.py', secretHelperContent);
    saveAiFixRepairBundle({
      id: 'bundle-auto-low-risk-name-blocked',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'draft',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'blocked low risk file name bundle',
      rootCause: {
        title: 'secret helper',
        explanation: 'secret helper should not be auto edited',
        primaryFilePath: 'helpers/private_secret.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [
        {
          filePath: 'helpers/private_secret.py',
          reason: 'do not patch secrets',
          risk: 'low',
          blastRadius: 'minimal',
          originalHash: hashAiFixRepairContent(secretHelperContent),
          patchedCode: `${secretHelperContent}\n# unsafe patch\n`,
          changeType: 'add_wait',
          confidence: 'high',
          linesChanged: 2,
        },
      ],
      nonCodeActions: [],
      warnings: [],
    });

    const autoRes = await AUTO_HEAL_POST(
      new Request('http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-low-risk-name-blocked/auto-heal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ bundleId: 'bundle-auto-low-risk-name-blocked' }) }
    );
    const autoPayload = await autoRes.json();

    expect(autoRes.status).toBe(409);
    expect(autoPayload.success).toBe(false);
    expect(autoPayload.code).toBe('AI_FIX_AUTO_HEAL_POLICY_BLOCKED');
    expect(autoPayload.decision.reasons.join(' ')).toContain('file bukan low-risk auto-heal allowlist');
    expect(vi.mocked(writeWorkerProjectFile)).not.toHaveBeenCalled();
  });

  it('auto-rolls back a controlled auto-heal when validation fails', async () => {
    mockQueuedStatus.payload = {
      success: true,
      batchId: 'batch-rerun-1',
      batchStatus: 'completed_with_failures',
      queueStatus: 'completed',
      detailUrl: '/execution-history/batch-rerun-1',
      queueItems: [
        {
          queueItemId: 'queue-rerun-1',
          queueStatus: 'completed',
          attemptCount: 1,
        },
      ],
      stepSummary: {
        total: 2,
        passed: 1,
        failed: 1,
        error: 0,
      },
      failureDetail: {
        title: 'Gagal di langkah Produk',
        message: 'Locator produk masih timeout.',
        stepNo: 4,
        stepName: 'Produk',
        actionType: 'click',
        target: 'navbar-link-desktop-product',
        queueItemId: 'queue-rerun-1',
      },
      warnings: [],
    };
    saveAiFixRepairBundle({
      id: 'bundle-auto-validation-failed',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_pending',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      appliedFilePaths: ['pages/klik_menu_header.py'],
      snapshotIds: ['snap-page'],
      validationBatchId: 'batch-rerun-1',
      validationStatus: 'pending',
      autoHeal: {
        status: 'applied_validation_pending',
        attemptedAt: '2026-05-14T00:00:00.000Z',
        actor: 'admin-1',
        policyVersion: 'ai_fix_auto_heal_v1',
        selectedFilePaths: ['pages/klik_menu_header.py'],
        validationBatchId: 'batch-rerun-1',
        autoRollbackOnValidationFailure: true,
      },
    });

    const statusRes = await VALIDATION_STATUS_GET(
      new Request(
        'http://localhost/api/create-scenarios/ai/repair-bundles/bundle-auto-validation-failed/validation-status'
      ),
      { params: Promise.resolve({ bundleId: 'bundle-auto-validation-failed' }) }
    );
    const statusPayload = await statusRes.json();

    expect(statusRes.status).toBe(200);
    expect(statusPayload.status).toBe('failed');
    expect(statusPayload.bundle.status).toBe('rolled_back');
    expect(statusPayload.bundle.autoHeal.status).toBe('auto_rolled_back');
    expect(statusPayload.autoRollback.triggered).toBe(true);
    expect(statusPayload.autoRollback.rollbackResult.rolledBackFiles).toEqual(['pages/klik_menu_header.py']);
    expect(vi.mocked(restoreFileSnapshot)).toHaveBeenCalledWith(
      expect.objectContaining({
        targetFilePath: 'pages/klik_menu_header.py',
        snapshotId: 'snap-page',
      }),
      expect.any(Object)
    );
  });

  it('background watcher auto-rolls back failed auto-heal without UI polling', async () => {
    saveAiFixRepairBundle({
      id: 'bundle-auto-watch-failed',
      task: 'ai_fix_multi_file_repair',
      schemaVersion: '1.0',
      status: 'validation_pending',
      createdAt: '2026-05-14T00:00:00.000Z',
      workspaceCode: 'democorp',
      projectCode: 'SHOP',
      validationTargetPath: 'tests/test_klik_menu_header.py',
      summary: 'auto bundle',
      rootCause: {
        title: 'selector timeout',
        explanation: 'page needs wait before click',
        primaryFilePath: 'pages/klik_menu_header.py',
        failureType: 'selector_timeout',
        confidence: 'high',
      },
      patches: [],
      nonCodeActions: [],
      warnings: [],
      appliedFilePaths: ['pages/klik_menu_header.py'],
      snapshotIds: ['snap-page'],
      validationBatchId: 'batch-rerun-1',
      validationStatus: 'pending',
      autoHeal: {
        status: 'applied_validation_pending',
        attemptedAt: '2026-05-14T00:00:00.000Z',
        actor: 'admin-1',
        policyVersion: 'ai_fix_auto_heal_v1',
        selectedFilePaths: ['pages/klik_menu_header.py'],
        validationBatchId: 'batch-rerun-1',
        autoRollbackOnValidationFailure: true,
      },
    });

    const result = await runAiFixAutoRollbackWatch({
      supabaseServer: buildAutoRollbackWatchSupabase(),
      actor: 'watcher-test',
      limit: 5,
    });

    expect(result.checked).toBe(1);
    expect(result.rolledBack).toBe(1);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        bundleId: 'bundle-auto-watch-failed',
        validationStatus: 'failed',
        bundleStatus: 'rolled_back',
        autoRollbackTriggered: true,
      })
    );
    expect(vi.mocked(restoreFileSnapshot)).toHaveBeenCalledWith(
      expect.objectContaining({
        targetFilePath: 'pages/klik_menu_header.py',
        snapshotId: 'snap-page',
      }),
      expect.any(Object)
    );
  });
});

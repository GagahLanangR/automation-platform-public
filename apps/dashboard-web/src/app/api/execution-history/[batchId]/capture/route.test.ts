import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const envMock = vi.hoisted(() => vi.fn(() => ({})));

import { GET } from '@/app/api/execution-history/[batchId]/capture/route';
import { getEnv } from '@/lib/env';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/env', () => ({
  getEnv: envMock,
  getRequiredR2Env: vi.fn(() => {
    const env = envMock() as Record<string, string>;
    const required = [
      'R2_BUCKET_NAME',
      'R2_ENDPOINT',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
    ];
    for (const key of required) {
      if (!env[key]) {
        throw new Error(`Missing required environment variable: ${key}`);
      }
    }
    return env;
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function createCaptureSupabaseMock(batchItems: Array<Record<string, unknown>>) {
  return {
    from: vi.fn((table: string) => {
      if (table === 'execution_batches') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: {
                  id: 'batch-1',
                  requested_by: 'auth-1',
                  workspace_code: 'democorp',
                },
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'execution_batch_items') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(async () => ({
              data: batchItems,
              error: null,
            })),
          })),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    }),
  };
}

describe('GET /api/execution-history/[batchId]/capture', () => {
  const mockedGetEnv = vi.mocked(getEnv);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  let tempReportsRoot = '';

  beforeEach(() => {
    tempReportsRoot = mkdtempSync(path.join(tmpdir(), 'automation-capture-report-'));
    process.env.WORKER_REPORTS_DIR = tempReportsRoot;
    mockedGetEnv.mockReturnValue({} as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      workspaceCode: 'democorp',
      isAdmin: false,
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
  });

  afterEach(async () => {
    delete process.env.WORKER_REPORTS_DIR;
    vi.restoreAllMocks();
    if (tempReportsRoot) {
      await rm(tempReportsRoot, { recursive: true, force: true });
    }
  });

  it('still downloads local capture pdf successfully', async () => {
    const captureDir = path.join(tempReportsRoot, 'captures', 'batches');
    mkdirSync(captureDir, { recursive: true });
    const capturePath = path.join(captureDir, 'capture_batch_1.pdf');
    writeFileSync(capturePath, 'pdf-content', 'utf-8');

    mockedGetSupabaseServer.mockReturnValue(
      createCaptureSupabaseMock([
        {
          id: 'item-1',
          finished_at: '2026-04-19T10:05:00Z',
          artifacts: {
            capture_pdf: capturePath,
            capture_storage_backend: 'local_disk',
          },
        },
      ]) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/capture'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('capture_batch-1.pdf');
  });
});

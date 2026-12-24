import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockS3Send } = vi.hoisted(() => ({
  mockS3Send: vi.fn(),
}));
const envMock = vi.hoisted(() => vi.fn(() => ({})));

vi.mock('@aws-sdk/client-s3', () => ({
  GetObjectCommand: class GetObjectCommand {
    input: Record<string, unknown>;

    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  },
  S3Client: class S3Client {
    send = mockS3Send;
  },
}));

import { GET } from '@/app/api/execution-history/[batchId]/html-report/route';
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
  getWorkerRemoteEnv: vi.fn(() => {
    const env = envMock() as Record<string, string>;
    return {
      WORKER_REMOTE_API_BASE_URL: env.WORKER_REMOTE_API_BASE_URL || '',
      WORKER_REMOTE_API_TOKEN: env.WORKER_REMOTE_API_TOKEN || '',
      WORKER_REMOTE_API_TIMEOUT_MS: env.WORKER_REMOTE_API_TIMEOUT_MS || '15000',
    };
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function createHtmlReportSupabaseMock(options?: {
  batchRow?: Record<string, unknown> | null;
  batchItems?: Array<Record<string, unknown>>;
}) {
  const batchRow = options?.batchRow ?? {
    id: 'batch-1',
    requested_by: 'auth-1',
    workspace_code: 'democorp',
  };
  const batchItems = options?.batchItems ?? [];

  return {
    from: vi.fn((table: string) => {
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

describe('GET /api/execution-history/[batchId]/html-report', () => {
  const mockedGetEnv = vi.mocked(getEnv);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const originalFetch = global.fetch;
  let tempReportsRoot = '';

  beforeEach(() => {
    tempReportsRoot = mkdtempSync(path.join(tmpdir(), 'automation-html-report-'));
    process.env.WORKER_REPORTS_DIR = tempReportsRoot;
    mockedGetEnv.mockReturnValue({} as any);
    mockS3Send.mockReset();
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
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    if (tempReportsRoot) {
      await rm(tempReportsRoot, { recursive: true, force: true });
    }
  });

  it('rejects cross-workspace access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Quality Assurance',
      workspaceCode: 'acme',
      isAdmin: false,
      isSuperAdmin: false,
      workspace: {
        id: 'workspace-2',
        workspaceCode: 'acme',
        workspaceName: 'Acme',
        description: '',
        isActive: true,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
    });
    mockedGetSupabaseServer.mockReturnValue(createHtmlReportSupabaseMock() as any);

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.error).toBe('Forbidden');
  });

  it('rejects access when batch is owned by another user', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchRow: {
          id: 'batch-1',
          requested_by: 'other-auth',
          workspace_code: 'democorp',
        },
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(404);
    expect(payload.error).toBe('Execution batch not found');
  });

  it('returns 404 when no html report is available', async () => {
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            created_at: '2026-04-19T10:00:00Z',
            finished_at: '2026-04-19T10:01:00Z',
            artifacts: {},
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(404);
    expect(payload.error).toBe('HTML report belum tersedia untuk batch ini');
  });

  it('downloads older available report when latest batch item has no html report', async () => {
    const htmlDir = path.join(tempReportsRoot, 'html');
    mkdirSync(htmlDir, { recursive: true });
    const availableReportPath = path.join(htmlDir, 'report_available.html');
    writeFileSync(availableReportPath, '<html><body>available older report</body></html>', 'utf-8');

    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            finished_at: '2026-04-19T10:00:00Z',
            artifacts: {
              html_report: availableReportPath,
            },
          },
          {
            id: 'item-2',
            finished_at: '2026-04-19T10:10:00Z',
            artifacts: {},
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toContain('available older report');
  });

  it('returns 410 when local html report file has been cleaned up', async () => {
    const missingPath = path.join(tempReportsRoot, 'html', 'report_missing.html');
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            created_at: '2026-04-19T10:00:00Z',
            finished_at: '2026-04-19T10:01:00Z',
            artifacts: {
              html_report: missingPath,
            },
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const payload = await res.json();

    expect(res.status).toBe(410);
    expect(payload.error).toContain('HTML report file has been deleted');
  });

  it('downloads latest local html report with html content-type', async () => {
    const htmlDir = path.join(tempReportsRoot, 'html');
    mkdirSync(htmlDir, { recursive: true });
    const latestReportPath = path.join(htmlDir, 'report_latest.html');
    writeFileSync(latestReportPath, '<html><body>latest report</body></html>', 'utf-8');

    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            finished_at: '2026-04-19T10:00:00Z',
            artifacts: {
              html_report: path.join(htmlDir, 'report_old.html'),
            },
          },
          {
            id: 'item-2',
            finished_at: '2026-04-19T10:05:00Z',
            artifacts: {
              html_report: latestReportPath,
            },
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toContain('report_batch-1.html');
    expect(body).toContain('latest report');
  });

  it('sanitizes internal paths from downloaded local html report', async () => {
    const htmlDir = path.join(tempReportsRoot, 'html');
    mkdirSync(htmlDir, { recursive: true });
    const latestReportPath = path.join(htmlDir, 'report_sensitive.html');
    writeFileSync(
      latestReportPath,
      [
        '<html><body>',
        'File "/opt/automation-platform/apps/playwright-worker/workspaces/democorp/projects/SHOP/tests/test_landing_page.py", line 22',
        '/opt/automation-platform/apps/playwright-worker/.venv/lib/python3.12/site-packages/_pytest/python.py',
        '</body></html>',
      ].join('\n'),
      'utf-8'
    );

    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            finished_at: '2026-04-19T10:00:00Z',
            artifacts: {
              html_report: latestReportPath,
            },
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toContain('project://SHOP/tests/test_landing_page.py');
    expect(body).toContain('<python-env>/_pytest/python.py');
    expect(body).not.toContain('/opt/automation-platform');
    expect(body).not.toContain('workspaces/democorp/projects');
  });

  it('prefers the newest available html report when multiple items have reports', async () => {
    const htmlDir = path.join(tempReportsRoot, 'html');
    mkdirSync(htmlDir, { recursive: true });
    const oldReportPath = path.join(htmlDir, 'report_old.html');
    const newReportPath = path.join(htmlDir, 'report_new.html');
    writeFileSync(oldReportPath, '<html><body>old report</body></html>', 'utf-8');
    writeFileSync(newReportPath, '<html><body>newest report</body></html>', 'utf-8');

    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-1',
            finished_at: '2026-04-19T10:00:00Z',
            artifacts: {
              html_report: oldReportPath,
            },
          },
          {
            id: 'item-2',
            finished_at: '2026-04-19T10:15:00Z',
            artifacts: {
              html_report: newReportPath,
            },
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toContain('newest report');
    expect(body).not.toContain('old report');
  });

  it('downloads html report from r2 backend when object key is selected', async () => {
    mockedGetEnv.mockReturnValue({
      R2_BUCKET_NAME: 'automation-artifacts',
      R2_ENDPOINT: 'https://r2.example.com',
      R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret',
    } as any);
    mockS3Send.mockResolvedValue({
      Body: {
        transformToByteArray: async () =>
          new TextEncoder().encode('<html><body>r2 report</body></html>'),
      },
    });
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-r2',
            finished_at: '2026-04-19T10:20:00Z',
            artifacts: {
              html_report_object_key: 'reports/html/report_r2.html',
              html_report_storage_backend: 'r2',
            },
          },
        ],
      }) as any
    );

    const res = await GET(new Request('http://localhost/api/execution-history/batch-1/html-report'), {
      params: Promise.resolve({ batchId: 'batch-1' }),
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(body).toContain('r2 report');
    expect(mockS3Send).toHaveBeenCalledTimes(1);
  });

  it('relays local-disk html report download through remote worker api when file is not available on dashboard host', async () => {
    mockedGetEnv.mockReturnValue({
      WORKER_REMOTE_API_BASE_URL: 'https://worker.example.com',
      WORKER_REMOTE_API_TOKEN: 'token-remote',
      WORKER_REMOTE_API_TIMEOUT_MS: '15000',
    } as any);
    global.fetch = vi.fn(async () =>
      new Response('<html><body>remote html report</body></html>', {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
        },
      })
    ) as typeof fetch;
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-remote',
            finished_at: '2026-04-20T03:05:47Z',
            artifacts: {
              html_report: '/opt/automation-platform/apps/playwright-worker/reports/html/report_worker_remote.html',
              html_report_storage_backend: 'local_disk',
            },
          },
        ],
      }) as any
    );

    const res = await GET(
      new Request('http://localhost/api/execution-history/batch-1/html-report'),
      {
        params: Promise.resolve({ batchId: 'batch-1' }),
      }
    );
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toContain('remote html report');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://worker.example.com/internal/artifacts/html-report',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-worker-remote-token': 'token-remote',
        }),
      })
    );
  });

  it('returns 410 when remote worker api reports html artifact already cleaned up', async () => {
    mockedGetEnv.mockReturnValue({
      WORKER_REMOTE_API_BASE_URL: 'https://worker.example.com',
      WORKER_REMOTE_API_TOKEN: 'token-remote',
      WORKER_REMOTE_API_TIMEOUT_MS: '15000',
    } as any);
    global.fetch = vi.fn(async () =>
      Response.json(
        {
          success: false,
          error:
            'Your HTML report file has been deleted because it has passed the storage period, please rerun the desired scenario.',
        },
        { status: 410 }
      )
    ) as typeof fetch;
    mockedGetSupabaseServer.mockReturnValue(
      createHtmlReportSupabaseMock({
        batchItems: [
          {
            id: 'item-remote-missing',
            finished_at: '2026-04-20T03:05:47Z',
            artifacts: {
              html_report: '/opt/automation-platform/apps/playwright-worker/reports/html/report_worker_missing.html',
              html_report_storage_backend: 'local_disk',
            },
          },
        ],
      }) as any
    );

    const res = await GET(
      new Request('http://localhost/api/execution-history/batch-1/html-report'),
      {
        params: Promise.resolve({ batchId: 'batch-1' }),
      }
    );
    const payload = await res.json();

    expect(res.status).toBe(410);
    expect(payload.error).toContain('HTML report file has been deleted');
  });
});

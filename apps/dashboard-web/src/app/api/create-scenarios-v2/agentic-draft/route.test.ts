import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { createAgenticJob, getAgenticJobStatus } from '@/lib/create-scenarios-v2/agentic/agentic-job-store';
import { GET, POST } from '@/app/api/create-scenarios-v2/agentic-draft/route';

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

vi.mock('@/lib/security/mutation-guards', () => ({
  enforceBrowserMutationProtection: vi.fn(() => null),
  consumeRateLimit: vi.fn(async () => null),
}));

vi.mock('@/lib/create-scenarios/project-workspace', () => ({
  assertProjectBelongsToWorkspace: vi.fn(async () => undefined),
  normalizeProjectCode: (value: string) => value.trim(),
  CreateScenariosProjectWorkspaceError: class extends Error {
    status = 403;
    code = 'CS_PROJECT_FORBIDDEN';
  },
}));

vi.mock('@/lib/create-scenarios-v2/agentic/agentic-job-store', () => ({
  createAgenticJob: vi.fn(),
  getAgenticJobStatus: vi.fn(),
}));

const verifyMock = vi.mocked(verifyWorkspaceContext);
const createMock = vi.mocked(createAgenticJob);
const statusMock = vi.mocked(getAgenticJobStatus);

function admin() {
  return {
    authId: 'a1',
    role: 'admin',
    workspaceCode: 'democorp',
    isAdmin: true,
    isSuperAdmin: false,
    workspace: { workspaceCode: 'democorp', isActive: true },
  } as never;
}

function post(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios-v2/agentic-draft', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function get(jobId?: string) {
  const url = jobId
    ? `http://localhost/api/create-scenarios-v2/agentic-draft?jobId=${jobId}`
    : 'http://localhost/api/create-scenarios-v2/agentic-draft';
  return new Request(url, { method: 'GET' });
}

const els = [{ id: 'e1', tag: 'button', textContent: 'Masuk' }];
const validBody = { projectCode: 'CMS', targetUrl: 'https://x/login', intent: 'login lalu cek dashboard', elements: els };

describe('agentic-draft job route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CREATE_SCENARIOS_V2_AGENTIC_ENABLED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('POST rejects unauthenticated with 401', async () => {
    verifyMock.mockResolvedValue(null);
    expect((await POST(post(validBody))).status).toBe(401);
  });

  it('POST rejects non-admin with 403', async () => {
    verifyMock.mockResolvedValue({ ...(admin() as object), isAdmin: false } as never);
    expect((await POST(post(validBody))).status).toBe(403);
  });

  it('POST returns 503 when the feature flag is off', async () => {
    vi.stubEnv('CREATE_SCENARIOS_V2_AGENTIC_ENABLED', 'false');
    verifyMock.mockResolvedValue(admin());
    const res = await POST(post(validBody));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('CS_AGENTIC_DISABLED');
  });

  it('POST requires elements (client must scan first)', async () => {
    verifyMock.mockResolvedValue(admin());
    const res = await POST(post({ projectCode: 'CMS', intent: 'login lalu cek', elements: [] }));
    expect(res.status).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('POST enqueues a job and returns jobId', async () => {
    verifyMock.mockResolvedValue(admin());
    createMock.mockResolvedValue('job-123');
    const res = await POST(post(validBody));
    const payload = await res.json();
    expect(res.status).toBe(200);
    expect(payload).toMatchObject({ success: true, jobId: 'job-123', status: 'queued' });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceCode: 'democorp', projectCode: 'CMS', intent: validBody.intent })
    );
  });

  it('GET requires jobId', async () => {
    verifyMock.mockResolvedValue(admin());
    expect((await GET(get())).status).toBe(400);
  });

  it('GET returns the job status/result scoped to workspace', async () => {
    verifyMock.mockResolvedValue(admin());
    statusMock.mockResolvedValue({ status: 'done', result: { draftSteps: [] }, error: null });
    const res = await GET(get('job-123'));
    const payload = await res.json();
    expect(res.status).toBe(200);
    expect(payload.status).toBe('done');
    expect(statusMock).toHaveBeenCalledWith({ id: 'job-123', workspaceCode: 'democorp' });
  });

  it('GET returns 404 for an unknown job', async () => {
    verifyMock.mockResolvedValue(admin());
    statusMock.mockResolvedValue(null);
    expect((await GET(get('nope'))).status).toBe(404);
  });
});

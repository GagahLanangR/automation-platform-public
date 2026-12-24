import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getCreateScenariosAiAdminContext } from '@/app/api/create-scenarios/ai/_shared';
import {
  AUTOMATION_CSRF_HEADER,
  AUTOMATION_CSRF_HEADER_VALUE,
} from '@/lib/security/mutation-headers';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(async () => ({
    isAdmin: true,
    authId: 'admin-1',
    role: 'admin',
    workspaceCode: 'democorp',
  })),
}));

describe('getCreateScenariosAiAdminContext', () => {
  beforeEach(() => {
    vi.mocked(verifyWorkspaceContext).mockClear();
  });

  it('allows read requests to use the existing workspace guard', async () => {
    const context = await getCreateScenariosAiAdminContext(
      new Request('http://localhost/api/create-scenarios/ai/review-page', {
        method: 'GET',
      })
    );

    expect(context.isAdmin).toBe(true);
    expect(context.workspaceCode).toBe('democorp');
    expect(verifyWorkspaceContext).toHaveBeenCalledTimes(1);
  });

  it('blocks mutation requests without the CSRF baseline', async () => {
    const context = await getCreateScenariosAiAdminContext(
      new Request('http://localhost/api/create-scenarios/ai/review-page', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'test:mutation',
        },
      })
    );

    expect(context.isAdmin).toBe(false);
    expect(context.role).toBe('mutation_guard_failed');
    expect(verifyWorkspaceContext).not.toHaveBeenCalled();
  });

  it('blocks mutation requests without an idempotency key', async () => {
    const context = await getCreateScenariosAiAdminContext(
      new Request('http://localhost/api/create-scenarios/ai/review-page', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
        },
      })
    );

    expect(context.isAdmin).toBe(false);
    expect(context.role).toBe('mutation_guard_failed');
    expect(verifyWorkspaceContext).not.toHaveBeenCalled();
  });

  it('allows mutation requests with CSRF and idempotency headers', async () => {
    const context = await getCreateScenariosAiAdminContext(
      new Request('http://localhost/api/create-scenarios/ai/review-page', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test:mutation',
        },
      })
    );

    expect(context.isAdmin).toBe(true);
    expect(context.authId).toBe('admin-1');
    expect(verifyWorkspaceContext).toHaveBeenCalledTimes(1);
  });
});

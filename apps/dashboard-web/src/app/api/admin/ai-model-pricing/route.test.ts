import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, PUT } from '@/app/api/admin/ai-model-pricing/route';
import { AUTOMATION_CSRF_HEADER, AUTOMATION_CSRF_HEADER_VALUE } from '@/lib/security/mutation-headers';
import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

describe('/api/admin/ai-model-pricing', () => {
  const unsafe = vi.fn();
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);

  beforeEach(() => {
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedVerifyWorkspaceContext.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-sa',
      role: 'Super Admin',
      workspaceCode: 'nova',
      isAdmin: true,
      isSuperAdmin: true,
      workspace: null,
    } as any);
  });

  it('requires super admin access', async () => {
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Admin',
      workspaceCode: 'nova',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: null,
    } as any);

    const response = await GET(new Request('http://localhost/api/admin/ai-model-pricing'));
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toContain('super admin');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('lists model pricing rows', async () => {
    unsafe.mockResolvedValue([
      {
        id: 'pricing-1',
        provider: 'openai_compatible',
        model: 'gpt-4o-mini',
        currency: 'USD',
        input_usd_per_million: '0.15',
        output_usd_per_million: '0.60',
        status: 'active',
        updated_by: 'migration',
        created_at: '2026-05-26T00:00:00.000Z',
        updated_at: '2026-05-26T00:00:00.000Z',
      },
    ]);

    const response = await GET(new Request('http://localhost/api/admin/ai-model-pricing'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.items).toEqual([
      expect.objectContaining({
        provider: 'openai_compatible',
        model: 'gpt-4o-mini',
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.6,
      }),
    ]);
  });

  it('upserts model pricing with mutation protection', async () => {
    unsafe.mockResolvedValue([
      {
        id: 'pricing-1',
        provider: 'openai_compatible',
        model: 'custom-model',
        currency: 'USD',
        input_usd_per_million: '0.25',
        output_usd_per_million: '0.75',
        status: 'active',
        updated_by: 'auth-sa',
        created_at: '2026-05-26T00:00:00.000Z',
        updated_at: '2026-05-26T00:00:00.000Z',
      },
    ]);

    const response = await PUT(
      new Request('http://localhost/api/admin/ai-model-pricing', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test-key',
        },
        body: JSON.stringify({
          provider: 'openai_compatible',
          model: 'custom-model',
          inputUsdPerMillion: 0.25,
          outputUsdPerMillion: 0.75,
          status: 'active',
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.item).toMatchObject({
      model: 'custom-model',
      inputUsdPerMillion: 0.25,
      outputUsdPerMillion: 0.75,
    });
    expect(unsafe).toHaveBeenCalledWith(expect.stringContaining('ai_model_pricing'), [
      'openai_compatible',
      'custom-model',
      'USD',
      0.25,
      0.75,
      'active',
      'auth-sa',
      expect.any(String),
    ]);
  });

  it('validates price input', async () => {
    const response = await PUT(
      new Request('http://localhost/api/admin/ai-model-pricing', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test-key',
        },
        body: JSON.stringify({
          provider: 'openai_compatible',
          model: 'custom-model',
          inputUsdPerMillion: -1,
          outputUsdPerMillion: 0.75,
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain('Input cost');
    expect(unsafe).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, PUT } from '@/app/api/admin/ai-budget-policy/route';
import { AUTOMATION_CSRF_HEADER, AUTOMATION_CSRF_HEADER_VALUE } from '@/lib/security/mutation-headers';
import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  normalizeWorkspaceCode: (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '',
  verifyWorkspaceContext: vi.fn(),
}));

describe('/api/admin/ai-budget-policy', () => {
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

    const response = await GET(new Request('http://localhost/api/admin/ai-budget-policy'));
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toContain('super admin');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('lists budget policies with USD conversion', async () => {
    unsafe.mockResolvedValue([
      {
        id: 'policy-1',
        workspace_code: null,
        status: 'active',
        alert_severity: 'warning',
        daily_request_warning_limit: 100,
        monthly_request_warning_limit: 1500,
        daily_token_warning_limit: 500000,
        monthly_token_warning_limit: 10000000,
        daily_cost_warning_micro_usd: 1000000,
        monthly_cost_warning_micro_usd: 20000000,
        updated_by: 'migration',
        updated_at: '2026-07-05T00:00:00.000Z',
      },
    ]);

    const response = await GET(new Request('http://localhost/api/admin/ai-budget-policy'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.items).toEqual([
      expect.objectContaining({
        workspaceCode: null,
        status: 'active',
        dailyRequestWarningLimit: 100,
        dailyCostWarningUsd: 1,
        monthlyCostWarningUsd: 20,
      }),
    ]);
  });

  it('upserts thresholds converting USD to micro USD, empty values clear to null', async () => {
    unsafe.mockResolvedValue([
      {
        id: 'policy-1',
        workspace_code: null,
        status: 'active',
        alert_severity: 'critical',
        daily_request_warning_limit: 200,
        monthly_request_warning_limit: null,
        daily_token_warning_limit: null,
        monthly_token_warning_limit: null,
        daily_cost_warning_micro_usd: 2500000,
        monthly_cost_warning_micro_usd: null,
        updated_by: 'auth-sa',
        updated_at: '2026-07-05T00:00:00.000Z',
      },
    ]);

    const response = await PUT(
      new Request('http://localhost/api/admin/ai-budget-policy', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test-key',
        },
        body: JSON.stringify({
          workspaceCode: '',
          status: 'active',
          alertSeverity: 'critical',
          dailyRequestWarningLimit: 200,
          monthlyRequestWarningLimit: '',
          dailyTokenWarningLimit: null,
          monthlyTokenWarningLimit: '',
          dailyCostWarningUsd: 2.5,
          monthlyCostWarningUsd: '',
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.item).toMatchObject({
      alertSeverity: 'critical',
      dailyRequestWarningLimit: 200,
      dailyCostWarningUsd: 2.5,
      monthlyCostWarningUsd: null,
    });
    expect(unsafe).toHaveBeenCalledWith(expect.stringContaining('ai_usage_budget_policies'), [
      null,
      'active',
      'critical',
      200,
      null,
      null,
      null,
      2_500_000,
      null,
      'auth-sa',
      expect.any(String),
    ]);
  });

  it('stores email alert settings in alerting metadata and returns them', async () => {
    unsafe.mockResolvedValue([
      {
        id: 'policy-1',
        workspace_code: null,
        status: 'active',
        alert_severity: 'warning',
        daily_request_warning_limit: 100,
        monthly_request_warning_limit: null,
        daily_token_warning_limit: null,
        monthly_token_warning_limit: null,
        daily_cost_warning_micro_usd: null,
        monthly_cost_warning_micro_usd: null,
        metadata_json: {
          alerting: {
            emailEnabled: true,
            recipients: ['it@example.com'],
            lastAlertAt: '2026-07-05T01:00:00.000Z',
          },
        },
        updated_by: 'auth-sa',
        updated_at: '2026-07-05T00:00:00.000Z',
      },
    ]);

    const response = await PUT(
      new Request('http://localhost/api/admin/ai-budget-policy', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test-key',
        },
        body: JSON.stringify({
          dailyRequestWarningLimit: 100,
          emailAlertsEnabled: true,
          notifyEmails: 'IT@example.com, it@example.com',
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.item).toMatchObject({
      emailAlertsEnabled: true,
      notifyEmails: ['it@example.com'],
      lastAlertAt: '2026-07-05T01:00:00.000Z',
    });
    const metadataParam = JSON.parse(String(unsafe.mock.calls[0][1][10]));
    expect(metadataParam.alerting).toEqual({
      emailEnabled: true,
      recipients: ['it@example.com'],
    });
  });

  it('rejects enabling email alerts without recipients and invalid emails', async () => {
    const base = {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
        'idempotency-key': 'test-key',
      },
    };

    const noRecipient = await PUT(
      new Request('http://localhost/api/admin/ai-budget-policy', {
        ...base,
        body: JSON.stringify({ emailAlertsEnabled: true, notifyEmails: '' }),
      })
    );
    expect(noRecipient.status).toBe(400);
    expect((await noRecipient.json()).error).toContain('minimal satu email');

    const badEmail = await PUT(
      new Request('http://localhost/api/admin/ai-budget-policy', {
        ...base,
        body: JSON.stringify({ emailAlertsEnabled: true, notifyEmails: 'bukan-email' }),
      })
    );
    expect(badEmail.status).toBe(400);
    expect((await badEmail.json()).error).toContain('tidak valid');
    expect(unsafe).not.toHaveBeenCalled();
  });

  it('rejects negative thresholds', async () => {
    const response = await PUT(
      new Request('http://localhost/api/admin/ai-budget-policy', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
          'idempotency-key': 'test-key',
        },
        body: JSON.stringify({
          dailyRequestWarningLimit: -5,
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain('Batas request harian');
    expect(unsafe).not.toHaveBeenCalled();
  });
});

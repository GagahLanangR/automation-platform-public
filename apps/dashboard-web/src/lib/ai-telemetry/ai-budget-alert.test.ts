import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runAiBudgetAlertSweep } from '@/lib/ai-telemetry/ai-budget-alert';
import { loadEmailSettings } from '@/lib/email/email-settings';
import { sendEmail } from '@/lib/email/email-sender';
import { getDatabaseSql } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
  getSupabaseServer: vi.fn(() => ({ from: vi.fn() })),
}));

vi.mock('@/lib/email/email-sender', () => ({
  sendEmail: vi.fn(),
}));

vi.mock('@/lib/email/email-settings', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/email/email-settings')>();
  return {
    ...original,
    loadEmailSettings: vi.fn(),
  };
});

const EMAIL_SETTINGS = {
  enabled: true,
  host: 'smtp.example.com',
  port: 587,
  secure: false,
  username: 'user',
  password: 'pass',
  fromName: 'NovaAssure',
  fromEmail: 'noreply@example.com',
  replyTo: '',
  appUrl: 'https://app.example.com',
} as any;

function buildPolicyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'policy-1',
    workspace_code: null,
    alert_severity: 'warning',
    daily_request_warning_limit: 5,
    monthly_request_warning_limit: null,
    daily_token_warning_limit: null,
    monthly_token_warning_limit: null,
    daily_cost_warning_micro_usd: null,
    monthly_cost_warning_micro_usd: null,
    metadata_json: {
      alerting: {
        emailEnabled: true,
        recipients: ['it@example.com', 'qa@example.com'],
      },
    },
    ...overrides,
  };
}

function installSqlMock(input: {
  policyRows: Array<Record<string, unknown>>;
  usageRow?: Record<string, unknown>;
}) {
  const unsafe = vi.fn(async (query: string) => {
    const sqlText = String(query);
    if (sqlText.includes('to_regclass')) {
      return [
        {
          events: true,
          policies: true,
          day_anchor: '2026-07-05',
          month_anchor: '2026-07',
        },
      ];
    }
    if (sqlText.includes('from public.ai_usage_budget_policies') && sqlText.includes('select')) {
      return input.policyRows;
    }
    if (sqlText.includes('from public.ai_usage_events')) {
      return [
        input.usageRow || {
          requests_today: 10,
          requests_month: 10,
          tokens_today: 0,
          tokens_month: 0,
          cost_today: 0,
          cost_month: 0,
        },
      ];
    }
    return [];
  });
  vi.mocked(getDatabaseSql).mockReturnValue({ unsafe } as any);
  return unsafe;
}

describe('runAiBudgetAlertSweep', () => {
  const mockedSendEmail = vi.mocked(sendEmail);
  const mockedLoadEmailSettings = vi.mocked(loadEmailSettings);

  beforeEach(() => {
    vi.mocked(getDatabaseSql).mockReset();
    mockedSendEmail.mockReset();
    mockedLoadEmailSettings.mockReset();
    mockedLoadEmailSettings.mockResolvedValue(EMAIL_SETTINGS);
    mockedSendEmail.mockResolvedValue({ skipped: false, messageId: 'msg-1' });
  });

  it('sends breach emails to every recipient and stores the dedup signature', async () => {
    const unsafe = installSqlMock({ policyRows: [buildPolicyRow()] });

    const result = await runAiBudgetAlertSweep();

    // Setting email harus dibaca dari DB (menu Email Settings), bukan env default.
    expect(mockedLoadEmailSettings).toHaveBeenCalledWith(expect.anything());
    expect(mockedLoadEmailSettings.mock.calls[0][0]).toBeTruthy();
    expect(result.breachedPolicies).toBe(1);
    expect(result.emailsSent).toBe(2);
    expect(mockedSendEmail).toHaveBeenCalledTimes(2);
    expect(mockedSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'it@example.com',
        subject: expect.stringContaining('AI Budget Guard'),
      })
    );

    const updateCall = unsafe.mock.calls.find((call) =>
      String(call[0]).includes('lastAlertSignature')
    );
    expect(updateCall).toBeTruthy();
    expect(updateCall?.[1]).toEqual(['policy-1', 'today:requests@2026-07-05']);
  });

  it('skips resending when the breach signature has not changed', async () => {
    installSqlMock({
      policyRows: [
        buildPolicyRow({
          metadata_json: {
            alerting: {
              emailEnabled: true,
              recipients: ['it@example.com'],
              lastAlertSignature: 'today:requests@2026-07-05',
            },
          },
        }),
      ],
    });

    const result = await runAiBudgetAlertSweep();

    expect(result.breachedPolicies).toBe(1);
    expect(result.emailsSent).toBe(0);
    expect(result.results[0].skippedReason).toBe('already_notified');
    expect(mockedSendEmail).not.toHaveBeenCalled();
  });

  it('skips policies without email alerting and reports no breach when under limits', async () => {
    installSqlMock({
      policyRows: [
        buildPolicyRow({ id: 'policy-off', metadata_json: {} }),
        buildPolicyRow({ id: 'policy-under', daily_request_warning_limit: 100 }),
      ],
      usageRow: {
        requests_today: 10,
        requests_month: 10,
        tokens_today: 0,
        tokens_month: 0,
        cost_today: 0,
        cost_month: 0,
      },
    });

    const result = await runAiBudgetAlertSweep();

    expect(result.checkedPolicies).toBe(2);
    expect(result.results[0].skippedReason).toBe('email_alert_disabled');
    expect(result.results[1].breachCount).toBe(0);
    expect(mockedSendEmail).not.toHaveBeenCalled();
  });
});

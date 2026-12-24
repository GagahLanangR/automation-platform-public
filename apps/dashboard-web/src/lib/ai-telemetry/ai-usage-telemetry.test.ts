import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import { getDatabaseSql } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

describe('recordAiUsageEvent', () => {
  const unsafe = vi.fn();
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);

  beforeEach(() => {
    unsafe.mockReset();
    mockedGetDatabaseSql.mockReset();
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);
  });

  it('uses UI-managed model pricing from database before writing telemetry cost', async () => {
    let insertParams: unknown[] | undefined;
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes("to_regclass('public.ai_usage_events')")) {
        return [{ ok: true }];
      }
      if (sqlText.includes("to_regclass('public.ai_model_pricing')")) {
        return [{ ok: true }];
      }
      if (sqlText.includes('from public.ai_model_pricing')) {
        expect(params).toEqual(['custom-model', 'openai_compatible']);
        return [
          {
            input_usd_per_million: '2',
            output_usd_per_million: '4',
          },
        ];
      }
      if (sqlText.includes('insert into public.ai_usage_events')) {
        insertParams = params;
        return [];
      }
      return [];
    });

    await recordAiUsageEvent({
      workspaceCode: 'nova',
      projectCode: 'CRM',
      featureArea: 'create_scenarios_ai',
      operation: 'review_test',
      task: 'review_test',
      provider: 'openai_compatible',
      model: 'custom-model',
      status: 'success',
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
    });

    expect(insertParams?.[15]).toBe(400);
  });

  it('uses pricing rows even when the provider label differs from the event provider', async () => {
    let pricingQuery = '';
    let insertParams: unknown[] | undefined;
    unsafe.mockImplementation(async (query: string, params?: unknown[]) => {
      const sqlText = String(query);
      if (sqlText.includes('to_regclass')) {
        return [{ ok: true }];
      }
      if (sqlText.includes('from public.ai_model_pricing')) {
        pricingQuery = sqlText;
        // Row disimpan dengan provider lain (mis. 'sumopod'); harus tetap terpakai.
        return [
          {
            input_usd_per_million: '1',
            output_usd_per_million: '0.1',
          },
        ];
      }
      if (sqlText.includes('insert into public.ai_usage_events')) {
        insertParams = params;
        return [];
      }
      return [];
    });

    await recordAiUsageEvent({
      workspaceCode: 'democorp',
      projectCode: 'CRM',
      featureArea: 'create_scenarios_ai',
      operation: 'auto_scenario_code',
      task: 'auto_scenario_code',
      provider: 'openai_compatible',
      model: 'claude-haiku-4-5',
      status: 'success',
      promptTokens: 3556,
      completionTokens: 1855,
      totalTokens: 5411,
    });

    expect(pricingQuery).not.toContain('lower(provider) in');
    // 3556 * 1 + 1855 * 0.1 = 3741.5 -> dibulatkan 3742 micro USD
    expect(insertParams?.[15]).toBe(3742);
  });
});

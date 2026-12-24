import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchWorkspaceQuotaOverrides,
  parseQuotaValue,
  resolveGlobalAutoRepairQuota,
} from '@/lib/create-scenarios/ai/auto-repair/auto-repair-detection';

type FakeSql = { unsafe: (query: string, params?: unknown[]) => Promise<unknown> };

function sqlReturning(rows: unknown[]): FakeSql {
  return { unsafe: vi.fn(async () => rows) };
}
function sqlThrowing(): FakeSql {
  return {
    unsafe: vi.fn(async () => {
      throw new Error('relation does not exist');
    }),
  };
}

afterEach(() => {
  delete process.env.SCENARIO_AUTO_REPAIR_DAILY_QUOTA;
});

describe('parseQuotaValue', () => {
  it('parses numbers, numeric strings, and quoted json, clamping to [0, 1000]', () => {
    expect(parseQuotaValue(10)).toBe(10);
    expect(parseQuotaValue('25')).toBe(25);
    expect(parseQuotaValue('"7"')).toBe(7);
    expect(parseQuotaValue(9999)).toBe(1000);
    expect(parseQuotaValue(0)).toBe(0);
  });

  it('returns null for invalid / negative / non-numeric values', () => {
    expect(parseQuotaValue(-1)).toBeNull();
    expect(parseQuotaValue('abc')).toBeNull();
    expect(parseQuotaValue(null)).toBeNull();
    expect(parseQuotaValue(undefined)).toBeNull();
    expect(parseQuotaValue({})).toBeNull();
  });
});

describe('resolveGlobalAutoRepairQuota', () => {
  it('uses the system-parameters value when present', async () => {
    const sql = sqlReturning([{ value_json: 42 }]);
    await expect(resolveGlobalAutoRepairQuota(sql as never)).resolves.toBe(42);
  });

  it('falls back to env then default when no row exists', async () => {
    process.env.SCENARIO_AUTO_REPAIR_DAILY_QUOTA = '15';
    const sql = sqlReturning([]);
    await expect(resolveGlobalAutoRepairQuota(sql as never)).resolves.toBe(15);
  });

  it('falls back to the hardcoded default (10) when the table is unreadable', async () => {
    const sql = sqlThrowing();
    await expect(resolveGlobalAutoRepairQuota(sql as never)).resolves.toBe(10);
  });
});

describe('fetchWorkspaceQuotaOverrides', () => {
  it('maps lower(workspace) -> quota for non-null overrides', async () => {
    const sql = sqlReturning([
      { ws: 'acme', auto_repair_daily_quota: 3 },
      { ws: 'globex', auto_repair_daily_quota: 20 },
    ]);
    const map = await fetchWorkspaceQuotaOverrides(sql as never, ['ACME', 'Globex']);
    expect(map.get('acme')).toBe(3);
    expect(map.get('globex')).toBe(20);
  });

  it('returns an empty map for no workspaces without querying', async () => {
    const sql = sqlReturning([{ ws: 'acme', auto_repair_daily_quota: 3 }]);
    const map = await fetchWorkspaceQuotaOverrides(sql as never, []);
    expect(map.size).toBe(0);
    expect(sql.unsafe).not.toHaveBeenCalled();
  });

  it('returns an empty map when the column/table is absent', async () => {
    const sql = sqlThrowing();
    const map = await fetchWorkspaceQuotaOverrides(sql as never, ['acme']);
    expect(map.size).toBe(0);
  });
});

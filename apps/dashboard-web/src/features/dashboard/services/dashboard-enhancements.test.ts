import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getPeriodComparison } from '@/features/dashboard/services/dashboard-enhancements';
import { getDatabaseSql } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({
  getDatabaseSql: vi.fn(),
}));

describe('dashboard enhancements', () => {
  const mockedGetDatabaseSql = vi.mocked(getDatabaseSql);

  beforeEach(() => {
    mockedGetDatabaseSql.mockReset();
  });

  it('normalizes numeric SQL aggregates before returning period comparison data', async () => {
    const unsafe = vi.fn(async () => [
      {
        current_total: '8',
        current_passed: '6',
        current_failed: '2',
        current_avg_duration: '12.5',
        previous_total: '4',
        previous_passed: '1',
        previous_failed: '1',
        previous_avg_duration: '25',
      },
    ]);
    mockedGetDatabaseSql.mockReturnValue({ unsafe } as any);

    const comparison = await getPeriodComparison('democorp', 7);

    expect(comparison).toEqual({
      currentPeriod: {
        passRate: 75,
        totalRuns: 8,
        averageDuration: 12.5,
        failureCount: 2,
      },
      previousPeriod: {
        passRate: 25,
        totalRuns: 4,
        averageDuration: 25,
        failureCount: 1,
      },
      changes: {
        passRateChange: 50,
        totalRunsChange: 100,
        averageDurationChange: -50,
        failureCountChange: 100,
      },
    });
  });
});

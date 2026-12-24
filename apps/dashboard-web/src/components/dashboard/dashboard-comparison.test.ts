import { describe, expect, it } from 'vitest';

import {
  formatDashboardComparisonDuration,
  formatDashboardComparisonPercentage,
} from '@/components/dashboard/dashboard-comparison';

describe('dashboard comparison formatting', () => {
  it('formats numeric string durations without throwing', () => {
    expect(formatDashboardComparisonDuration('8.25')).toBe('8.3s');
    expect(formatDashboardComparisonDuration('90')).toBe('1m 30s');
  });

  it('formats numeric string percentages without throwing', () => {
    expect(formatDashboardComparisonPercentage('72.34')).toBe('72.3%');
  });
});

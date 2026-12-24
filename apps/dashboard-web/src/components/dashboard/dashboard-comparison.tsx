'use client';

import { useEffect, useState } from 'react';

import {
  ChartIcon,
  ClockIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '@/components/common/icons';
import type { PeriodComparison } from '@/features/dashboard/services/dashboard-enhancements';

interface PeriodComparisonWidgetProps {
  workspaceCode: string;
  periodDays?: number;
}

function toFiniteComparisonNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

export function formatDashboardComparisonDuration(value: unknown): string {
  const seconds = toFiniteComparisonNumber(value);
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainingSeconds}s`;
}

export function formatDashboardComparisonPercentage(value: unknown): string {
  return `${toFiniteComparisonNumber(value).toFixed(1)}%`;
}

function TrendIndicator({ change, inverse = false }: { change: number; inverse?: boolean }) {
  const normalizedChange = toFiniteComparisonNumber(change);
  if (Math.abs(normalizedChange) < 0.1) {
    return <span className="text-[var(--qa-text-sub)] text-xs">No change</span>;
  }

  const isPositive = normalizedChange > 0;
  const isGood = inverse ? !isPositive : isPositive;

  return (
    <div
      className={`flex items-center gap-1 text-xs font-medium ${
        isGood ? 'text-[var(--qa-sage-600)]' : 'text-[var(--qa-rose-600)]'
      }`}
    >
      {isPositive ? (
        <TrendingUpIcon className="h-3.5 w-3.5" />
      ) : (
        <TrendingDownIcon className="h-3.5 w-3.5" />
      )}
      <span>{Math.abs(normalizedChange).toFixed(1)}%</span>
    </div>
  );
}

export function PeriodComparisonWidget({
  workspaceCode,
  periodDays = 7,
}: PeriodComparisonWidgetProps) {
  const [comparison, setComparison] = useState<PeriodComparison | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function fetchComparison() {
      try {
        const response = await fetch(
          `/api/dashboard/comparison?workspaceCode=${encodeURIComponent(
            workspaceCode
          )}&periodDays=${periodDays}`
        );
        const data = await response.json();
        if (data.success) {
          setComparison(data.comparison);
        }
      } catch (error) {
        console.error('Failed to fetch comparison:', error);
      } finally {
        setIsLoading(false);
      }
    }

    fetchComparison();
  }, [workspaceCode, periodDays]);

  if (isLoading) {
    return (
      <div className="qa-period-comparison qa-panel qa-fade-up p-5">
        <div className="animate-pulse space-y-4">
          <div className="h-5 w-40 rounded bg-[var(--qa-border)]" />
          <div className="grid grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2">
                <div className="h-3 w-20 rounded bg-[var(--qa-border)]" />
                <div className="h-6 w-16 rounded bg-[var(--qa-border)]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!comparison) {
    return null;
  }

  const metrics = [
    {
      label: 'Pass Rate',
      current: formatDashboardComparisonPercentage(comparison.currentPeriod.passRate),
      previous: formatDashboardComparisonPercentage(comparison.previousPeriod.passRate),
      change: comparison.changes.passRateChange,
      icon: <ChartIcon className="h-5 w-5" />,
      tone: 'is-pass',
    },
    {
      label: 'Total Runs',
      current: toFiniteComparisonNumber(comparison.currentPeriod.totalRuns).toString(),
      previous: toFiniteComparisonNumber(comparison.previousPeriod.totalRuns).toString(),
      change: comparison.changes.totalRunsChange,
      icon: <ChartIcon className="h-5 w-5" />,
      tone: 'is-info',
    },
    {
      label: 'Avg Duration',
      current: formatDashboardComparisonDuration(comparison.currentPeriod.averageDuration),
      previous: formatDashboardComparisonDuration(comparison.previousPeriod.averageDuration),
      change: comparison.changes.averageDurationChange,
      inverse: true,
      icon: <ClockIcon className="h-5 w-5" />,
      tone: 'is-duration',
    },
    {
      label: 'Failures',
      current: toFiniteComparisonNumber(comparison.currentPeriod.failureCount).toString(),
      previous: toFiniteComparisonNumber(comparison.previousPeriod.failureCount).toString(),
      change: comparison.changes.failureCountChange,
      inverse: true,
      icon: <ChartIcon className="h-5 w-5" />,
      tone: 'is-fail',
    },
  ];

  return (
    <div className="qa-period-comparison qa-panel qa-fade-up p-5">
      <div className="mb-6">
        <h3 className="text-[15px] font-semibold text-[var(--qa-text-main)] mb-1">
          Perbandingan periode
        </h3>
        <div className="qa-section-subtitle text-xs">
          Current {periodDays} days vs Previous {periodDays} days
        </div>
      </div>

      <div className="grid grid-cols-2 gap-5">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="qa-dashboard-mini-metric rounded-[14px] border border-[var(--qa-border)] bg-[var(--qa-surface)] p-4"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className={`qa-dashboard-mini-icon ${metric.tone}`}>
                {metric.icon}
              </div>
              <span className="text-sm font-semibold text-[var(--qa-text-sub)]">{metric.label}</span>
            </div>
            <div className="text-2xl font-bold text-[var(--qa-text-main)] mb-2">
              {metric.current}
            </div>
            <div className="pt-2 border-t border-[var(--qa-border)]">
              <TrendIndicator change={metric.change} inverse={metric.inverse} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

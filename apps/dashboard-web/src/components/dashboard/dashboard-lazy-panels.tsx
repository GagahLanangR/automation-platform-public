'use client';

import Link from 'next/link';

import {
  AlertIcon,
  BellIcon,
  ChartIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  HistoryIcon,
  PlayIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '@/components/common/icons';
import type {
  DashboardDailyExecutionSummary,
  DashboardOverview,
  DashboardTimeRange,
  RecentRun,
} from '@/features/dashboard/types';

export type DashboardActivityItem = {
  id: string;
  tone: 'sage' | 'mist' | 'rose' | 'amber';
  icon:
    | 'latest-run'
    | 'empty-run'
    | 'failure-alert'
    | 'healthy-check'
    | 'pending-work'
    | 'idle-day'
    | 'trend-up'
    | 'trend-down'
    | 'active-day'
    | 'next-action';
  title: string;
  detail: string;
  time: string;
};

export type DashboardMonthCalendarCell =
  | { id: string; type: 'empty' }
  | { id: string; type: 'day'; dayNumber: string; summary: DashboardDailyExecutionSummary };

export type DashboardWeeklyChartItem = DashboardDailyExecutionSummary & {
  statusBadgeClass: string;
  passHeight: number;
  failHeight: number;
  pendingHeight: number;
};

export type DashboardLazyPanelsProps = {
  selectedRange: DashboardTimeRange;
  rangeLabel: string;
  rangeWindowDays: number;
  chartShellClassName: string;
  weeklyChart: DashboardWeeklyChartItem[];
  monthCalendarCells: DashboardMonthCalendarCell[];
  hoveredMonthDateKey: string | null;
  hoveredMonthSummary: DashboardDailyExecutionSummary | null;
  onHoverMonthDateKey: (dateKey: string) => void;
  dashboardStats: DashboardOverview;
  qualityScore: number;
  circleRadius: number;
  circumference: number;
  passStroke: number;
  failStroke: number;
  pendingStroke: number;
  executions: RecentRun[];
  activityItems: DashboardActivityItem[];
};

function normalizeStatus(status: string): 'pass' | 'fail' | 'pending' | 'running' {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'pass' || normalized === 'passed' || normalized === 'completed') {
    return 'pass';
  }
  if (normalized === 'fail' || normalized === 'failed' || normalized === 'error') {
    return 'fail';
  }
  if (normalized === 'running' || normalized === 'in_progress') {
    return 'running';
  }
  return 'pending';
}

function getStatusBadgeClass(status: string): string {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'qa-badge qa-badge-green';
  if (normalized === 'fail') return 'qa-badge qa-badge-rose';
  if (normalized === 'running') return 'qa-badge qa-badge-blue';
  return 'qa-badge qa-badge-amber';
}

function getEnvironmentTone(environment: string): 'blue' | 'green' | 'amber' {
  const normalized = environment.trim().toLowerCase();
  if (normalized.includes('prod')) return 'green';
  if (normalized.includes('uat') || normalized.includes('demo')) return 'amber';
  return 'blue';
}

function getChartAxisLabel(
  item: DashboardDailyExecutionSummary,
  range: DashboardTimeRange
): string {
  if (range === 'month') {
    return item.fullDateLabel.split(' ')[0] || item.label;
  }

  return item.label;
}

function getCalendarDayTone(summary: DashboardDailyExecutionSummary): string {
  if (summary.fail > 0) return 'is-fail';
  if (summary.pending > 0) return 'is-pending';
  if (summary.pass > 0) return 'is-pass';
  return 'is-idle';
}

function getActivityIcon(icon: DashboardActivityItem['icon']) {
  const className = 'h-4 w-4';

  switch (icon) {
    case 'latest-run':
      return <PlayIcon className={className} />;
    case 'empty-run':
      return <HistoryIcon className={className} />;
    case 'failure-alert':
      return <AlertIcon className={className} />;
    case 'healthy-check':
      return <CheckIcon className={className} />;
    case 'pending-work':
    case 'idle-day':
      return <ClockIcon className={className} />;
    case 'trend-up':
      return <TrendingUpIcon className={className} />;
    case 'trend-down':
      return <TrendingDownIcon className={className} />;
    case 'active-day':
      return <ChartIcon className={className} />;
    case 'next-action':
      return <BellIcon className={className} />;
  }
}

export function DashboardLazyPanels({
  selectedRange,
  rangeLabel,
  rangeWindowDays,
  chartShellClassName,
  weeklyChart,
  monthCalendarCells,
  hoveredMonthDateKey,
  hoveredMonthSummary,
  onHoverMonthDateKey,
  dashboardStats,
  qualityScore,
  circleRadius,
  circumference,
  passStroke,
  failStroke,
  pendingStroke,
  executions,
  activityItems,
}: DashboardLazyPanelsProps) {
  return (
    <>
      <div className="qa-dashboard-grid-2">
        <section className="qa-panel qa-panel-chart qa-fade-up p-6" style={{ animationDelay: '220ms' }}>
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
                Eksekusi Test - {rangeWindowDays} Hari
              </h2>
              <p className="qa-section-subtitle mt-1 text-xs">
                Ringkasan asli per tanggal untuk {rangeLabel}
              </p>
            </div>
            <span className="qa-badge qa-badge-green inline-flex items-center gap-1.5">
              <span className="qa-live-dot h-2 w-2 rounded-full bg-[var(--qa-sage-400)]" />
              Aktif
            </span>
          </div>

          {selectedRange === 'month' ? (
            <div className="qa-month-calendar-shell">
              <div className="qa-month-hover-card">
                {hoveredMonthSummary ? (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="qa-bar-tooltip-day">{hoveredMonthSummary.label}</p>
                        <p className="qa-bar-tooltip-run">{hoveredMonthSummary.fullDateLabel}</p>
                      </div>
                      <span
                        className={
                          hoveredMonthSummary.runCount > 0
                            ? getStatusBadgeClass(
                                hoveredMonthSummary.fail > 0
                                  ? 'fail'
                                  : hoveredMonthSummary.pending > 0
                                    ? 'pending'
                                    : hoveredMonthSummary.pass > 0
                                      ? 'pass'
                                      : 'pending'
                              )
                            : 'qa-badge qa-badge-amber'
                        }
                      >
                        {hoveredMonthSummary.runCount} eksekusi
                      </span>
                    </div>
                    <div className="qa-bar-tooltip-grid mt-3">
                      <div className="qa-bar-tooltip-stat">
                        <span>Total</span>
                        <strong>{hoveredMonthSummary.total}</strong>
                      </div>
                      <div className="qa-bar-tooltip-stat">
                        <span>Lulus</span>
                        <strong>{hoveredMonthSummary.pass}</strong>
                      </div>
                      <div className="qa-bar-tooltip-stat">
                        <span>Gagal</span>
                        <strong>{hoveredMonthSummary.fail}</strong>
                      </div>
                      <div className="qa-bar-tooltip-stat">
                        <span>Menunggu</span>
                        <strong>{hoveredMonthSummary.pending}</strong>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="qa-month-hover-empty">
                    Arahkan ke tanggal pada kalender untuk melihat ringkasan harian.
                  </div>
                )}
              </div>

              <div className="qa-month-weekdays" role="presentation">
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>

              <div className="qa-month-calendar-grid">
                {monthCalendarCells.map((cell) =>
                  cell.type === 'empty' ? (
                    <div key={cell.id} className="qa-month-day is-empty" aria-hidden="true" />
                  ) : (
                    <button
                      key={cell.id}
                      type="button"
                      className={`qa-month-day ${getCalendarDayTone(cell.summary)} ${
                        hoveredMonthDateKey === cell.summary.dateKey ? 'is-active' : ''
                      }`}
                      onMouseEnter={() => onHoverMonthDateKey(cell.summary.dateKey)}
                      onFocus={() => onHoverMonthDateKey(cell.summary.dateKey)}
                    >
                      <span className="qa-month-day-number">{cell.dayNumber}</span>
                      <span className="qa-month-day-meta">
                        <span className="qa-month-dot pass" />
                        <span className="qa-month-dot fail" />
                        <span className="qa-month-dot pending" />
                      </span>
                    </button>
                  )
                )}
              </div>
            </div>
          ) : (
            <div className={chartShellClassName}>
              <div className="qa-bar-chart">
                {weeklyChart.map((item) => (
                  <div className="qa-bar-column" key={item.dateKey}>
                    <div className="qa-bar-stack">
                      {item.passHeight > 0 ? (
                        <div className="qa-bar qa-bar-pass" style={{ height: `${item.passHeight}%` }} />
                      ) : null}
                      {item.failHeight > 0 ? (
                        <div className="qa-bar qa-bar-fail" style={{ height: `${item.failHeight}%` }} />
                      ) : null}
                      {item.pendingHeight > 0 ? (
                        <div className="qa-bar qa-bar-pending" style={{ height: `${item.pendingHeight}%` }} />
                      ) : null}
                    </div>
                    <div className="qa-bar-tooltip" role="presentation">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="qa-bar-tooltip-day">{getChartAxisLabel(item, selectedRange)}</p>
                          <p className="qa-bar-tooltip-run">{item.fullDateLabel}</p>
                        </div>
                        <span className={item.statusBadgeClass}>
                          {item.runCount} {item.runCount === 1 ? 'eksekusi' : 'eksekusi'}
                        </span>
                      </div>
                      <div className="qa-bar-tooltip-grid mt-3">
                        <div className="qa-bar-tooltip-stat">
                          <span>Total</span>
                          <strong>{item.total}</strong>
                        </div>
                        <div className="qa-bar-tooltip-stat">
                          <span>Lulus</span>
                          <strong>{item.pass}</strong>
                        </div>
                        <div className="qa-bar-tooltip-stat">
                          <span>Gagal</span>
                          <strong>{item.fail}</strong>
                        </div>
                        <div className="qa-bar-tooltip-stat">
                          <span>Menunggu</span>
                          <strong>{item.pending}</strong>
                        </div>
                      </div>
                    </div>
                    <span className="qa-bar-label">{getChartAxisLabel(item, selectedRange)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-4 text-xs">
            <div className="qa-bar-legend flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--qa-sage-300)]" />
              Lulus
            </div>
            <div className="qa-bar-legend flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--qa-rose-mid)]" />
              Gagal
            </div>
            <div className="qa-bar-legend flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#b7c0bc]" />
              Menunggu
            </div>
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '280ms' }}>
          <div className="mb-5">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Skor kualitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Distribusi status test saat ini
            </p>
          </div>

          <div className="qa-ring-shell">
            <div className="relative">
              <svg className="h-[130px] w-[130px] -rotate-90" viewBox="0 0 42 42">
                <circle
                  cx="21"
                  cy="21"
                  r={circleRadius}
                  fill="none"
                  stroke="var(--qa-sage-100)"
                  strokeWidth="5"
                />
                <circle
                  cx="21"
                  cy="21"
                  r={circleRadius}
                  fill="none"
                  stroke="var(--qa-sage-400)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={`${passStroke} ${circumference - passStroke}`}
                  strokeDashoffset="0"
                />
                <circle
                  cx="21"
                  cy="21"
                  r={circleRadius}
                  fill="none"
                  stroke="var(--qa-rose-mid)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={`${failStroke} ${circumference - failStroke}`}
                  strokeDashoffset={-passStroke}
                />
                <circle
                  cx="21"
                  cy="21"
                  r={circleRadius}
                  fill="none"
                  stroke="var(--qa-amber-mid)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={`${pendingStroke} ${circumference - pendingStroke}`}
                  strokeDashoffset={-(passStroke + failStroke)}
                />
                <text
                  x="21"
                  y="22.5"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="qa-ring-value"
                  fontSize="8"
                  transform="rotate(90 21 21)"
                >
                  {`${qualityScore.toFixed(0)}%`}
                </text>
              </svg>
            </div>
            <div className="text-sm text-[var(--qa-text-sub)]">Rasio lulus keseluruhan</div>
          </div>

          <div className="qa-divider my-4 border-t" />

          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--qa-sage-400)]" />
              <span className="flex-1 text-[var(--qa-text-sub)]">Lulus</span>
              <span className="font-semibold text-[var(--qa-text-main)]">
                {dashboardStats.quality.pass.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--qa-rose-mid)]" />
              <span className="flex-1 text-[var(--qa-text-sub)]">Gagal</span>
              <span className="font-semibold text-[var(--qa-text-main)]">
                {dashboardStats.quality.fail.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--qa-amber-mid)]" />
              <span className="flex-1 text-[var(--qa-text-sub)]">Menunggu</span>
              <span className="font-semibold text-[var(--qa-text-main)]">
                {dashboardStats.quality.pending.toLocaleString('id-ID')}
              </span>
            </div>
          </div>
        </section>
      </div>

      <div className="qa-dashboard-grid-3">
        <section className="qa-panel qa-fade-up overflow-hidden p-6" style={{ animationDelay: '340ms' }}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
                Eksekusi Terbaru
              </h2>
              <p className="qa-section-subtitle mt-1 text-xs">
                Ringkasan test run terbaru yang masuk ke dashboard
              </p>
            </div>
            <Link
              href="/execution-history"
              className="qa-panel-link inline-flex items-center gap-1 text-xs font-medium"
            >
              Lihat semua <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="qa-table w-full border-collapse">
              <thead>
                <tr>
                  <th className="px-3 pb-3 text-left text-[11px] font-medium uppercase tracking-[0.06em]">
                    Nama scenario
                  </th>
                  <th className="px-3 pb-3 text-left text-[11px] font-medium uppercase tracking-[0.06em]">
                    Environment
                  </th>
                  <th className="px-3 pb-3 text-left text-[11px] font-medium uppercase tracking-[0.06em]">
                    Durasi
                  </th>
                  <th className="px-3 pb-3 text-left text-[11px] font-medium uppercase tracking-[0.06em]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {executions.map((run) => {
                  const status = normalizeStatus(run.status);
                  const environmentTone = getEnvironmentTone(run.environment);

                  return (
                    <tr key={run.id}>
                      <td className="qa-table-main px-3 py-3 text-sm font-medium">
                        {run.runName}
                      </td>
                      <td className="px-3 py-3 text-sm">
                        <span className={`qa-env-pill ${environmentTone} inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                          {run.environment}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-sm">{run.duration || '-'}</td>
                      <td className="px-3 py-3 text-sm">
                        <span className="qa-inline-status inline-flex items-center gap-2">
                          <span className={`qa-status-dot ${status}`} />
                          {status === 'pass'
                            ? 'Lulus'
                            : status === 'fail'
                              ? 'Gagal'
                              : status === 'running'
                                ? 'Berjalan'
                                : 'Menunggu'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '390ms' }}>
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Ringkasan aktivitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Catatan kecil yang membantu orientasi tim
            </p>
          </div>

          <div className="space-y-0">
            {activityItems.map((item) => (
              <div key={item.id} className="qa-activity-item flex gap-3 py-3">
                <div
                  className={`qa-activity-avatar ${item.tone} flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold`}
                  aria-hidden="true"
                >
                  {getActivityIcon(item.icon)}
                </div>
                <div className="min-w-0">
                  <div className="qa-activity-text text-sm leading-6">
                    <strong>{item.title}</strong> {item.detail}
                  </div>
                  <div className="qa-activity-time mt-1 text-[11px]">{item.time}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

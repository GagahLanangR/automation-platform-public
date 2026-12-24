'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { AlertIcon, CheckIcon, ChartIcon, ClockIcon, RefreshIcon } from '@/components/common/icons';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getDashboardData } from '@/features/dashboard/services/dashboard-service';
import {
  DashboardDailyExecutionSummary,
  DashboardTimeRange,
  RecentRun,
  DashboardOverview,
} from '@/features/dashboard/types';
import { formatJakartaTime } from '@/lib/datetime-jakarta';
import { getStoredSession } from '@/lib/session/storage';
import type { ExecutionHistoryScope } from '@/features/execution-history/services/execution-history-service';
import { UserDashboardView } from './dashboard-view-user';
import { AdminDashboardView } from './dashboard-view-admin';
import { SuperAdminDashboardView } from './dashboard-view-superadmin';

type ActivityItem = {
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

type DashboardMonthCalendarCell =
  | { id: string; type: 'empty' }
  | { id: string; type: 'day'; dayNumber: string; summary: DashboardDailyExecutionSummary };

const REFRESH_MIN_FEEDBACK_MS = 650;
const DASHBOARD_SKELETON_STATS = ['passed', 'failed', 'pending', 'duration'] as const;
const DASHBOARD_SKELETON_BARS = [30, 48, 36, 64, 44, 76, 52] as const;
const DASHBOARD_SKELETON_ROWS = ['row-1', 'row-2', 'row-3', 'row-4'] as const;
const DASHBOARD_SKELETON_ACTIVITY = ['activity-1', 'activity-2', 'activity-3', 'activity-4'] as const;
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toTitleWords(value: string): string {
  return value
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildDisplayIdentity() {
  const session = getStoredSession();
  const rawName = session?.loginId || session?.userId || session?.authId || 'QA Team';
  const displayName = toTitleWords(rawName) || 'QA Team';
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'QA';

  return {
    displayName,
    initials,
    workspaceCode: (session?.workspaceCode || '-').toUpperCase(),
    role: session?.role || '',
  };
}

type DashboardIdentity = ReturnType<typeof buildDisplayIdentity>;

type DashboardMetricTone = 'pass' | 'fail' | 'pending' | 'duration';

function DashboardMetricCard({
  tone,
  icon,
  label,
  value,
  description,
  meta,
}: {
  tone: DashboardMetricTone;
  icon: ReactNode;
  label: string;
  value: string;
  description: string;
  meta: string;
}) {
  return (
    <article className={`qa-stat-card qa-dashboard-metric is-${tone}`}>
      <div className="flex items-start justify-between gap-4">
        <div className={`qa-dashboard-metric-icon is-${tone}`}>{icon}</div>
        <span className="qa-dashboard-metric-meta">{meta}</span>
      </div>
      <div className="mt-5">
        <div className="qa-dashboard-metric-value">{value}</div>
        <div className="qa-dashboard-metric-label">{label}</div>
        <p className="qa-dashboard-metric-copy">{description}</p>
      </div>
    </article>
  );
}

function parseDurationToSeconds(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized || normalized.includes('running')) return null;

  const minuteMatch = normalized.match(/(\d+(?:\.\d+)?)m/);
  const secondMatch = normalized.match(/(\d+(?:\.\d+)?)s/);
  const minuteSeconds = minuteMatch ? Number.parseFloat(minuteMatch[1]) * 60 : 0;
  const seconds = secondMatch ? Number.parseFloat(secondMatch[1]) : 0;
  const total = minuteSeconds + seconds;
  return Number.isFinite(total) && total > 0 ? total : null;
}

function toFiniteDashboardNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function formatAverageDuration(value: unknown): string {
  const seconds = toFiniteDashboardNumber(value);
  if (seconds <= 0) {
    return '--';
  }

  if (seconds < 10) {
    return `${seconds.toFixed(1)}s`;
  }

  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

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

function formatStatusLabel(status: string): 'Lulus' | 'Gagal' | 'Menunggu' | 'Berjalan' {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'Lulus';
  if (normalized === 'fail') return 'Gagal';
  if (normalized === 'running') return 'Berjalan';
  return 'Menunggu';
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

function resolveActivityFeedScope(role: string): ExecutionHistoryScope {
  if (isSuperAdminRole(role)) return 'global';
  if (isAdminRole(role)) return 'workspace';
  return 'self';
}

function getRangeWindowDays(range: DashboardTimeRange): number {
  return range === 'month' ? 30 : 7;
}

function getRangeLabel(range: DashboardTimeRange): string {
  return range === 'month' ? '30 hari terakhir' : '7 hari terakhir';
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

function getWeekdayIndex(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

function getDateNumberLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  return parts[2] ?? '';
}

function buildMonthCalendarCells(
  dailySummaries: DashboardDailyExecutionSummary[]
): DashboardMonthCalendarCell[] {
  if (dailySummaries.length === 0) {
    return [];
  }

  const leadingEmptyCells = getWeekdayIndex(dailySummaries[0].dateKey);
  const cells: DashboardMonthCalendarCell[] = Array.from({ length: leadingEmptyCells }, (_, index) => ({
    id: `empty-leading-${index + 1}`,
    type: 'empty',
  }));

  for (const summary of dailySummaries) {
    cells.push({
      id: summary.dateKey,
      type: 'day',
      dayNumber: getDateNumberLabel(summary.dateKey),
      summary,
    });
  }

  const trailingEmptyCells = (7 - (cells.length % 7)) % 7;
  for (let index = 0; index < trailingEmptyCells; index += 1) {
    cells.push({
      id: `empty-trailing-${index + 1}`,
      type: 'empty',
    });
  }

  return cells;
}

function getCalendarDayTone(summary: DashboardDailyExecutionSummary): string {
  if (summary.fail > 0) return 'is-fail';
  if (summary.pending > 0) return 'is-pending';
  if (summary.pass > 0) return 'is-pass';
  return 'is-idle';
}

function buildWeeklyChartData(dailySummaries: DashboardDailyExecutionSummary[]) {
  const maxTotal = Math.max(
    1,
    ...dailySummaries.map((item) => toFiniteDashboardNumber(item.total))
  );
  const scale = 92 / maxTotal;

  return dailySummaries.map((item) => {
    const runCount = toFiniteDashboardNumber(item.runCount);
    const pass = toFiniteDashboardNumber(item.pass);
    const fail = toFiniteDashboardNumber(item.fail);
    const pending = toFiniteDashboardNumber(item.pending);
    const statusValue =
      fail > 0 ? 'fail' : pending > 0 ? 'pending' : pass > 0 ? 'pass' : 'pending';

    return {
      ...item,
      runCount,
      total: toFiniteDashboardNumber(item.total),
      pass,
      fail,
      pending,
      statusLabel: runCount > 0 ? formatStatusLabel(statusValue) : 'Menunggu',
      statusBadgeClass: runCount > 0 ? getStatusBadgeClass(statusValue) : 'qa-badge qa-badge-amber',
      passHeight: Number((pass * scale).toFixed(2)),
      failHeight: Number((fail * scale).toFixed(2)),
      pendingHeight: Number((pending * scale).toFixed(2)),
    };
  });
}

function buildActivityItems(input: {
  lastUpdatedLabel: string;
  executions: RecentRun[];
  weeklySummaries: DashboardDailyExecutionSummary[];
  averageDuration: string;
  range: DashboardTimeRange;
}): ActivityItem[] {
  const rangeLabel = getRangeLabel(input.range);
  const latestExecutionItems: ActivityItem[] = input.executions.slice(0, 4).map((run, index) => {
    const status = normalizeStatus(run.status);
    return {
      id: `latest-${run.id}-${index}`,
      tone:
        status === 'fail'
          ? 'rose'
          : status === 'pending' || status === 'running'
            ? 'amber'
            : 'sage',
      icon: 'latest-run',
      title: `Eksekusi terbaru: ${run.runName}`,
      detail: `${run.environment} mencatat ${run.pass} lulus, ${run.fail} gagal, ${run.pending} menunggu dengan durasi ${run.duration || '-'}.`,
      time: run.startTime || input.lastUpdatedLabel,
    };
  });

  while (latestExecutionItems.length < 4) {
    latestExecutionItems.push({
      id: `latest-empty-${latestExecutionItems.length + 1}`,
      tone: 'mist',
      icon: 'empty-run',
      title: 'Eksekusi terbaru belum tersedia',
      detail: 'Belum ada run tambahan untuk mengisi slot feed eksekusi terbaru.',
      time: 'Menunggu data baru',
    });
  }

  const summariesWithRuns = input.weeklySummaries.filter((item) => item.runCount > 0);
  const highestFailDay = [...summariesWithRuns].sort((left, right) => {
    if (right.fail !== left.fail) return right.fail - left.fail;
    if (right.total !== left.total) return right.total - left.total;
    return right.dateKey.localeCompare(left.dateKey);
  })[0];
  const mostActiveDay = [...summariesWithRuns].sort((left, right) => {
    if (right.runCount !== left.runCount) return right.runCount - left.runCount;
    if (right.total !== left.total) return right.total - left.total;
    return right.dateKey.localeCompare(left.dateKey);
  })[0];
  const zeroRunDays = input.weeklySummaries.filter((item) => item.runCount === 0);
  const chronologicalSummaries = [...input.weeklySummaries].sort((left, right) =>
    left.dateKey.localeCompare(right.dateKey)
  );
  const earlierWindow = chronologicalSummaries.slice(0, 3);
  const laterWindow = chronologicalSummaries.slice(-4);
  const sumWindow = (items: DashboardDailyExecutionSummary[]) =>
    items.reduce(
      (acc, item) => ({
        total: acc.total + item.total,
        pass: acc.pass + item.pass,
      }),
      { total: 0, pass: 0 }
    );
  const earlierTotals = sumWindow(earlierWindow);
  const laterTotals = sumWindow(laterWindow);
  const earlierPassRate = earlierTotals.total > 0 ? (earlierTotals.pass / earlierTotals.total) * 100 : 0;
  const laterPassRate = laterTotals.total > 0 ? (laterTotals.pass / laterTotals.total) * 100 : 0;
  const passRateDelta = laterPassRate - earlierPassRate;
  const scopedFailTotal = input.weeklySummaries.reduce((sum, item) => sum + item.fail, 0);
  const scopedPendingTotal = input.weeklySummaries.reduce((sum, item) => sum + item.pending, 0);

  const warningItems: ActivityItem[] = [
    scopedFailTotal > 0
      ? {
          id: 'warning-failures',
          tone: 'rose',
          icon: 'failure-alert',
          title: 'Hasil gagal perlu review',
          detail: highestFailDay
            ? `${scopedFailTotal} hasil gagal tercatat dalam ${rangeLabel}. Puncaknya pada ${highestFailDay.label}, ${highestFailDay.fullDateLabel} dengan ${highestFailDay.fail} gagal.`
            : `${scopedFailTotal} hasil gagal tercatat dalam ${rangeLabel} dan perlu review batch terkait.`,
          time: 'Peringatan mingguan',
        }
      : {
          id: 'warning-failures-empty',
          tone: 'sage',
          icon: 'healthy-check',
          title: 'Tidak ada kegagalan besar',
          detail: `Tidak ada hasil gagal yang tercatat dalam ${rangeLabel}.`,
          time: 'Peringatan mingguan',
        },
    scopedPendingTotal > 0
      ? {
          id: 'warning-pending',
          tone: 'amber',
          icon: 'pending-work',
          title: 'Aktivitas menunggu masih terbuka',
          detail: `${scopedPendingTotal} hasil masih menunggu dalam aktivitas ${rangeLabel} dan belum masuk status final.`,
          time: 'Status skenario',
        }
      : {
          id: 'warning-pending-empty',
          tone: 'sage',
          icon: 'healthy-check',
          title: 'Tidak ada aktivitas menunggu',
          detail: 'Seluruh aktivitas eksekusi pada periode ini sudah berada pada status final.',
          time: 'Status skenario',
        },
    zeroRunDays.length > 0
      ? {
          id: 'warning-zero-run-days',
          tone: 'amber',
          icon: 'idle-day',
          title: 'Ada hari tanpa eksekusi',
          detail: `${zeroRunDays.length} hari dalam ${rangeLabel} tidak mencatat eksekusi apa pun.`,
          time: 'Anomali aktivitas',
        }
      : {
          id: 'warning-zero-run-days-empty',
          tone: 'mist',
          icon: 'healthy-check',
          title: 'Aktivitas harian terisi penuh',
          detail: `Semua slot hari pada ${rangeLabel} memiliki minimal satu eksekusi.`,
          time: 'Anomali aktivitas',
        },
  ];

  const trendItems: ActivityItem[] = [
    {
      id: 'trend-pass-rate',
      tone: passRateDelta >= 0 ? 'sage' : 'rose',
      icon: passRateDelta >= 0 ? 'trend-up' : 'trend-down',
      title: passRateDelta >= 0 ? 'Tren rasio lulus membaik' : 'Tren rasio lulus menurun',
      detail:
        laterTotals.total > 0 || earlierTotals.total > 0
          ? `Rasio lulus bergerak ${passRateDelta >= 0 ? 'naik' : 'turun'} ${Math.abs(passRateDelta).toFixed(1)} poin antara awal dan akhir periode ${rangeLabel}.`
          : `Belum ada cukup data untuk membaca perubahan rasio lulus pada ${rangeLabel}.`,
      time: 'Tren singkat',
    },
    {
      id: 'trend-most-active-day',
      tone: 'mist',
      icon: 'active-day',
      title: mostActiveDay ? `Hari paling aktif: ${mostActiveDay.label}` : 'Aktivitas masih tipis',
      detail: mostActiveDay
        ? `${mostActiveDay.fullDateLabel} mencatat ${mostActiveDay.runCount} eksekusi dengan total ${mostActiveDay.total} scenario. Rata-rata durasi run terbaru sekitar ${input.averageDuration}.`
        : `Belum ada hari yang cukup aktif untuk dibaca sebagai tren. Rata-rata durasi run terbaru sekitar ${input.averageDuration}.`,
      time: 'Tren singkat',
    },
  ];

  const reminderItem: ActivityItem = scopedPendingTotal > 0
    ? {
        id: 'reminder-pending',
        tone: 'amber',
        icon: 'next-action',
        title: 'Reminder aksi berikutnya',
        detail: `Prioritaskan validasi atau jalankan ulang untuk ${scopedPendingTotal} hasil menunggu sebelum batch berikutnya dijalankan.`,
        time: 'Pengingat aksi',
      }
    : scopedFailTotal > 0
      ? {
          id: 'reminder-failures',
          tone: 'rose',
          icon: 'next-action',
          title: 'Reminder aksi berikutnya',
          detail: `Review batch gagal dan jalankan ulang scenario yang error agar metrik ${rangeLabel} kembali stabil.`,
          time: 'Pengingat aksi',
        }
      : {
          id: 'reminder-stable',
          tone: 'sage',
          icon: 'next-action',
          title: 'Reminder aksi berikutnya',
          detail: 'Pipeline relatif stabil. Lanjutkan pemantauan atau jalankan batch berikutnya saat dibutuhkan.',
          time: 'Pengingat aksi',
        };

  return [
    ...latestExecutionItems,
    ...warningItems,
    ...trendItems,
    reminderItem,
  ];
}

function DashboardInitialSkeleton({
  identity,
  selectedRange,
}: {
  identity: DashboardIdentity;
  selectedRange: DashboardTimeRange;
}) {
  return (
    <div
      className="qa-dashboard qa-dashboard-loading qa-fade-up relative min-h-[calc(100vh-3rem)] rounded-[30px] bg-[var(--qa-sage-50)] px-5 py-6 md:px-7 md:py-7 xl:px-8 xl:py-8 2xl:px-10"
      aria-busy="true"
    >
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan data dashboard...
      </div>

      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Dashboard</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">
            Ringkasan kualitas
          </h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Selamat datang, {identity.displayName} - data sedang disiapkan.
          </p>
        </div>

        <div className="qa-topbar-right">
          <select
            className="qa-range-select rounded-[10px] px-4 py-2 text-[13px] outline-none"
            defaultValue={selectedRange}
            disabled
            aria-label="Pilihan rentang data sedang disiapkan"
          >
            <option value="week">Minggu ini</option>
            <option value="month">Bulan ini</option>
          </select>
          <button
            type="button"
            className="qa-notification relative flex h-11 w-11 items-center justify-center rounded-xl"
            aria-label="Dashboard sedang memuat data"
            disabled
          >
            <RefreshIcon className="h-[18px] w-[18px]" />
          </button>
          <Link
            href="/run-test"
            className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            Jalankan test baru
          </Link>
        </div>
      </div>

      <div className="qa-stats-grid">
        {DASHBOARD_SKELETON_STATS.map((item, index) => (
          <article
            key={item}
            className="qa-stat-card qa-skeleton-card qa-fade-up p-5"
            style={{ animationDelay: `${40 + index * 50}ms` }}
          >
            <span className="qa-skeleton-pill h-10 w-10 rounded-[10px]" />
            <span className="qa-skeleton-line mt-5 h-7 w-24" />
            <span className="qa-skeleton-line mt-3 h-3 w-32" />
            <span className="qa-skeleton-line mt-6 h-2.5 w-full" />
            <span className="qa-skeleton-line mt-2 h-2.5 w-4/5" />
          </article>
        ))}
      </div>

      <div className="qa-dashboard-grid-2">
        <section className="qa-panel qa-panel-chart qa-fade-up p-6" style={{ animationDelay: '220ms' }}>
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
                Eksekusi Test
              </h2>
              <p className="qa-section-subtitle mt-1 text-xs">
                Menyiapkan ringkasan eksekusi terbaru
              </p>
            </div>
            <span className="qa-skeleton-pill h-6 w-16" />
          </div>

          <div className="qa-skeleton-chart" aria-hidden="true">
            {DASHBOARD_SKELETON_BARS.map((height, index) => (
              <span
                key={`${height}-${index}`}
                className="qa-skeleton-bar"
                style={{ height: `${height}%`, animationDelay: `${index * 80}ms` }}
              />
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-4">
            <span className="qa-skeleton-line h-3 w-20" />
            <span className="qa-skeleton-line h-3 w-20" />
            <span className="qa-skeleton-line h-3 w-24" />
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '280ms' }}>
          <div className="mb-5">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Skor kualitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Menyiapkan distribusi status test
            </p>
          </div>

          <div className="qa-ring-shell">
            <span className="qa-skeleton-ring" aria-hidden="true" />
            <span className="qa-skeleton-line h-3 w-36" />
          </div>

          <div className="qa-divider my-4 border-t" />

          <div className="space-y-3">
            {DASHBOARD_SKELETON_ROWS.slice(0, 3).map((row) => (
              <div key={row} className="flex items-center gap-2">
                <span className="qa-skeleton-pill h-2.5 w-2.5 rounded-full" />
                <span className="qa-skeleton-line h-3 flex-1" />
                <span className="qa-skeleton-line h-3 w-8" />
              </div>
            ))}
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
                Menyiapkan snapshot run terbaru
              </p>
            </div>
            <span className="qa-skeleton-line h-4 w-20" />
          </div>

          <div className="space-y-4">
            {DASHBOARD_SKELETON_ROWS.map((row) => (
              <div key={row} className="qa-skeleton-table-row">
                <span className="qa-skeleton-line h-4 w-2/5" />
                <span className="qa-skeleton-pill h-6 w-24" />
                <span className="qa-skeleton-line h-3 w-14" />
                <span className="qa-skeleton-line h-3 w-20" />
              </div>
            ))}
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '390ms' }}>
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Ringkasan aktivitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Menyiapkan catatan aktivitas
            </p>
          </div>

          <div className="space-y-0">
            {DASHBOARD_SKELETON_ACTIVITY.map((item) => (
              <div key={item} className="qa-activity-item flex gap-3 py-3">
                <span className="qa-skeleton-avatar" />
                <div className="min-w-0 flex-1">
                  <span className="qa-skeleton-line h-3 w-11/12" />
                  <span className="qa-skeleton-line mt-2 h-2.5 w-28" />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [selectedRange, setSelectedRange] = useState<DashboardTimeRange>('week');
  const [hoveredMonthDateKey, setHoveredMonthDateKey] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [dashboardStats, setDashboardStats] = useState<DashboardOverview>({
    cards: {
      pass: 0,
      fail: 0,
      pending: 0,
      windowDays: 7,
    },
    quality: {
      total: 0,
      pass: 0,
      fail: 0,
      pending: 0,
    },
  });
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('--:--:-- WIB');
  const [executions, setExecutions] = useState<RecentRun[]>([]);
  const [weeklySummaries, setWeeklySummaries] = useState<DashboardDailyExecutionSummary[]>([]);
  const [activityFeedExecutions, setActivityFeedExecutions] = useState<RecentRun[]>([]);
  const [activityFeedWeeklySummaries, setActivityFeedWeeklySummaries] = useState<DashboardDailyExecutionSummary[]>([]);
  const [identity, setIdentity] = useState(() => buildDisplayIdentity());

  const isSuperAdmin = isSuperAdminRole(identity.role);

  useEffect(() => {
    let cancelled = false;

    async function loadDashboardContext() {
      const startedAt = Date.now();
      if (refreshNonce > 0) {
        setIsRefreshing(true);
      }

      const session = getStoredSession();
      const savedRole = session?.role || '';
      const authId = session?.authId || '';
      const activityFeedScope = resolveActivityFeedScope(savedRole);

      setLastUpdatedLabel(formatJakartaTime());
      setIdentity(buildDisplayIdentity());

      try {
        const dashboardData = await getDashboardData(
          authId,
          selectedRange,
          activityFeedScope
        );

        if (cancelled) return;
        setDashboardStats(dashboardData.overview);
        setExecutions(dashboardData.recentRuns);
        setWeeklySummaries(dashboardData.weeklySummary);
        setActivityFeedExecutions(dashboardData.activityFeedRecentRuns);
        setActivityFeedWeeklySummaries(dashboardData.activityFeedWeeklySummary);
      } finally {
        if (!cancelled) {
          if (refreshNonce > 0) {
            const elapsed = Date.now() - startedAt;
            const remaining = Math.max(0, REFRESH_MIN_FEEDBACK_MS - elapsed);
            if (remaining > 0) {
              await wait(remaining);
            }
          }
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    }

    loadDashboardContext();

    return () => {
      cancelled = true;
    };
  }, [selectedRange, refreshNonce]);

  const rangeLabel = getRangeLabel(selectedRange);
  const rangeWindowDays = getRangeWindowDays(selectedRange);
  const qualityTotal = toFiniteDashboardNumber(dashboardStats.quality.total);
  const qualityPass = toFiniteDashboardNumber(dashboardStats.quality.pass);
  const qualityFail = toFiniteDashboardNumber(dashboardStats.quality.fail);
  const qualityPending = toFiniteDashboardNumber(dashboardStats.quality.pending);
  const qualityScore =
    qualityTotal > 0
      ? (qualityPass / qualityTotal) * 100
      : 0;
  const averageDurationSeconds = executions.reduce<number[]>((acc, run) => {
    const parsed = parseDurationToSeconds(run.duration);
    if (parsed !== null) acc.push(parsed);
    return acc;
  }, []);
  const activityFeedAverageDurationSeconds = activityFeedExecutions.reduce<number[]>((acc, run) => {
    const parsed = parseDurationToSeconds(run.duration);
    if (parsed !== null) acc.push(parsed);
    return acc;
  }, []);
  const averageDuration =
    averageDurationSeconds.length > 0
      ? formatAverageDuration(
          averageDurationSeconds.reduce((sum, value) => sum + value, 0) /
            averageDurationSeconds.length
        )
      : '--';
  const activityFeedAverageDuration =
    activityFeedAverageDurationSeconds.length > 0
      ? formatAverageDuration(
          activityFeedAverageDurationSeconds.reduce((sum, value) => sum + value, 0) /
            activityFeedAverageDurationSeconds.length
        )
      : '--';
  const weeklyChart = buildWeeklyChartData(weeklySummaries);
  const monthCalendarCells =
    selectedRange === 'month' ? buildMonthCalendarCells(weeklySummaries) : [];
  const hoveredMonthSummary =
    selectedRange === 'month'
      ? weeklySummaries.find((item) => item.dateKey === hoveredMonthDateKey) ??
        [...weeklySummaries].reverse().find((item) => item.runCount > 0) ??
        weeklySummaries[weeklySummaries.length - 1] ??
        null
      : null;
  const chartShellClassName =
    selectedRange === 'month' ? 'qa-bar-chart-scroll' : 'qa-bar-chart-shell';
  const activityItems = buildActivityItems({
    lastUpdatedLabel,
    executions: activityFeedExecutions,
    weeklySummaries: activityFeedWeeklySummaries,
    averageDuration: activityFeedAverageDuration,
    range: selectedRange,
  });

  useEffect(() => {
    if (selectedRange !== 'month') {
      setHoveredMonthDateKey(null);
      return;
    }

    const preferredSummary =
      [...weeklySummaries].reverse().find((item) => item.runCount > 0) ??
      weeklySummaries[weeklySummaries.length - 1] ??
      null;

    setHoveredMonthDateKey(preferredSummary?.dateKey ?? null);
  }, [selectedRange, weeklySummaries]);

  const circleRadius = 15.9155;
  const circumference = 2 * Math.PI * circleRadius;
  const passStroke = (qualityScore / 100) * circumference;
  const failStroke =
    qualityTotal > 0
      ? (qualityFail / qualityTotal) * circumference
      : 0;
  const pendingStroke =
    qualityTotal > 0
      ? (qualityPending / qualityTotal) * circumference
      : 0;

  if (isInitialLoading) {
    return <DashboardInitialSkeleton identity={identity} selectedRange={selectedRange} />;
  }

  const sharedProps = {
    identity,
    selectedRange,
    rangeLabel,
    dashboardStats,
    executions,
    weeklyChart,
    averageDuration,
    lastUpdatedLabel,
    qualityScore,
    isRefreshing,
    onRefresh: () => setRefreshNonce((current) => current + 1),
    onRangeChange: (range: DashboardTimeRange) => setSelectedRange(range),
  };

  if (isSuperAdmin) return <SuperAdminDashboardView {...sharedProps} />;
  if (isAdminRole(identity.role)) return <AdminDashboardView {...sharedProps} />;
  return <UserDashboardView {...sharedProps} />;
}

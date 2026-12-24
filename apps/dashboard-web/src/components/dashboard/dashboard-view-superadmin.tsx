'use client';

import Link from 'next/link';
import { CheckIcon, AlertIcon, ClockIcon, RefreshIcon } from '@/components/common/icons';
import type { DashboardOverview, DashboardTimeRange, RecentRun } from '@/features/dashboard/types';

type WeeklyChartItem = {
  label: string;
  passHeight: number;
  failHeight: number;
  pendingHeight: number;
  runCount: number;
  pass: number;
  fail: number;
};

export type SuperAdminDashboardViewProps = {
  identity: {
    displayName: string;
    initials: string;
    workspaceCode: string;
    role: string;
  };
  selectedRange: DashboardTimeRange;
  rangeLabel: string;
  dashboardStats: DashboardOverview;
  executions: RecentRun[];
  weeklyChart: WeeklyChartItem[];
  averageDuration: string;
  lastUpdatedLabel: string;
  qualityScore: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onRangeChange: (range: DashboardTimeRange) => void;
};

function toFinite(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const INFRA_SERVICES = [
  { name: 'PostgreSQL', detail: 'Database utama', status: 'online' as const },
  { name: 'Worker & Queue', detail: 'Eksekusi otomatis', status: 'online' as const },
  { name: 'AI Engine', detail: 'Generate scenario', status: 'online' as const },
  { name: 'Rate Limiter', detail: 'Perlindungan API', status: 'online' as const },
] as const;

const PARAM_LINKS = [
  { href: '/super-admin-control-center', label: 'Control Center', sub: 'Monitoring penuh semua operasi platform' },
  { href: '/workspace-management', label: 'Kelola Workspace', sub: 'Buat, edit, dan atur workspace aktif' },
  { href: '/user-management', label: 'Kelola User', sub: 'Manajemen akun dan hak akses pengguna' },
  { href: '/system-parameters', label: 'Parameter Sistem', sub: 'Threshold, timeout, dan konfigurasi global' },
];

function normalizeStatus(status: string): 'pass' | 'fail' | 'pending' | 'running' {
  const s = status.trim().toLowerCase();
  if (s === 'pass' || s === 'passed' || s === 'completed') return 'pass';
  if (s === 'fail' || s === 'failed' || s === 'error') return 'fail';
  if (s === 'running' || s === 'in_progress') return 'running';
  return 'pending';
}

export function SuperAdminDashboardView({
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
  onRefresh,
  onRangeChange,
}: SuperAdminDashboardViewProps) {
  const pass = toFinite(dashboardStats.cards.pass);
  const fail = toFinite(dashboardStats.cards.fail);
  const pending = toFinite(dashboardStats.cards.pending);
  const qualityTotal = toFinite(dashboardStats.quality.total);
  const passRate = Math.round(qualityScore);

  const barsToShow = selectedRange === 'month' ? weeklyChart : weeklyChart.slice(-7);
  const totalRuns = pass + fail + pending;
  const passSlice  = totalRuns > 0 ? (pass  / totalRuns) * 100 : 0;
  const failSlice  = totalRuns > 0 ? (fail  / totalRuns) * 100 : 0;
  const pendSlice  = totalRuns > 0 ? (pending / totalRuns) * 100 : 0;
  const donutGradient = totalRuns > 0
    ? `conic-gradient(var(--qa-sage-400) 0% ${passSlice}%, var(--qa-rose-deep) ${passSlice}% ${passSlice + failSlice}%, var(--qa-amber-deep) ${passSlice + failSlice}% 100%)`
    : `conic-gradient(var(--qa-sage-100) 0% 100%)`;

  return (
    <div className="qa-dashboard qa-fade-up min-h-[calc(100vh-3rem)] rounded-[18px] bg-[var(--qa-sage-50)] px-5 py-6 md:px-7 xl:px-8">

      {/* Topbar */}
      <div className="qa-topbar mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--qa-text-light)] mb-1.5">
            <span>Home</span><span>›</span><span className="text-[var(--qa-text-sub)] font-medium">Dashboard</span>
          </div>
          <h1 className="qa-page-title text-[26px] leading-tight">Control Center</h1>
          <p className="qa-section-subtitle mt-1 text-sm">
            Super Admin · <span className="font-semibold text-[var(--qa-text-main)]">{identity.displayName}</span>
            {' · '}Diperbarui: <span className="text-[var(--qa-text-light)]">{lastUpdatedLabel}</span>
          </p>
        </div>
        <div className="qa-topbar-right">
          <select
            className="rounded-[10px] border border-[var(--qa-sage-100)] bg-white px-3 py-2 text-[13px] text-[var(--qa-text-sub)] outline-none cursor-pointer"
            value={selectedRange}
            onChange={(e) => onRangeChange(e.target.value as DashboardTimeRange)}
          >
            <option value="week">Minggu ini</option>
            <option value="month">Bulan ini</option>
          </select>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--qa-sage-100)] bg-white text-[var(--qa-text-light)] hover:border-[var(--qa-sage-300)] hover:text-[var(--qa-sage-500)] transition-colors"
            aria-label="Refresh"
          >
            <RefreshIcon className="h-4 w-4" />
          </button>
          <Link href="/super-admin-control-center" className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold">
            ⚡ Control Center
          </Link>
        </div>
      </div>

      {/* Infra status */}
      <h2 className="qa-dashboard-section-title mb-3">Status Infrastruktur</h2>
      <div className="qa-panel overflow-hidden mb-6">
        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--qa-sage-100)] sm:grid-cols-4 sm:divide-y-0">
          {INFRA_SERVICES.map((svc) => (
            <div key={svc.name} className="flex items-center gap-3 px-4 py-3">
              <span className="h-2 w-2 flex-shrink-0 rounded-full bg-[var(--qa-sage-400)]" />
              <div>
                <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">{svc.name}</div>
                <div className="text-[10.5px] text-[var(--qa-text-light)]">{svc.detail}</div>
              </div>
              <span className="ml-auto flex-shrink-0 qa-badge qa-badge-green text-[9px]">Online</span>
            </div>
          ))}
        </div>
      </div>

      {/* Platform stat cards */}
      <div className="mb-2">
        <h2 className="qa-dashboard-section-title">Statistik Platform — {rangeLabel}</h2>
      </div>
      <div className="qa-stats-grid mb-6">
        <article className="qa-stat-card qa-dashboard-metric is-pass">
          <div className="qa-dashboard-metric-icon is-pass"><CheckIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pass.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Total Lulus</div>
            <p className="qa-dashboard-metric-copy">Akumulasi pass seluruh workspace global.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-fail">
          <div className="qa-dashboard-metric-icon is-fail"><AlertIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{fail.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Total Gagal</div>
            <p className="qa-dashboard-metric-copy">
              {fail > 0 ? 'Perlu eskalasi ke admin workspace terkait.' : 'Platform bersih, tidak ada kegagalan.'}
            </p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-pending">
          <div className="qa-dashboard-metric-icon is-pending"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pending.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Total Menunggu</div>
            <p className="qa-dashboard-metric-copy">Antrian eksekusi di seluruh workspace.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-duration">
          <div className="qa-dashboard-metric-icon is-duration"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value" style={{ fontSize: averageDuration.length > 4 ? '20px' : undefined }}>{averageDuration}</div>
            <div className="qa-dashboard-metric-label">Rata-rata Durasi</div>
            <p className="qa-dashboard-metric-copy">Global average duration per run.</p>
          </div>
        </article>
      </div>

      {/* ── Analytics: Bar chart + Donut + Recent runs ── */}
      <h2 className="qa-dashboard-section-title mb-4">Grafik &amp; Analitik Platform</h2>
      <div className="grid grid-cols-1 gap-4 mb-6 lg:grid-cols-[3fr_2fr]">

        {/* Left: stacked bar chart + recent runs */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div>
              <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Tren Eksekusi</div>
              <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{rangeLabel}</div>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[var(--qa-text-light)]">
              <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full" style={{ background: 'var(--qa-sage-400)' }} />Pass</span>
              <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full" style={{ background: 'var(--qa-rose-mid)' }} />Fail</span>
            </div>
          </div>
          <div className="px-4 pt-4 pb-2">
            {/* Summary row */}
            <div className="mb-3 flex gap-4 text-[11px]">
              <span style={{ color: 'var(--qa-text-sub)' }}>Total: <strong className="text-[var(--qa-text-main)]">{totalRuns.toLocaleString('id-ID')}</strong></span>
              <span style={{ color: 'var(--qa-sage-500)' }}>✔ {pass.toLocaleString('id-ID')} pass</span>
              <span style={{ color: 'var(--qa-rose-deep)' }}>✖ {fail.toLocaleString('id-ID')} fail</span>
              <span style={{ color: 'var(--qa-text-light)' }}>Pass rate: <strong style={{ color: passRate >= 90 ? 'var(--qa-sage-500)' : passRate >= 60 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)' }}>{passRate}%</strong></span>
            </div>

            {/* Bar chart */}
            <div className="relative" style={{ height: '104px' }}>
              {/* Grid lines */}
              {[23, 46, 69].map((px) => (
                <div
                  key={px}
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed"
                  style={{ bottom: `${px + 12}px`, borderColor: 'var(--qa-sage-100)' }}
                />
              ))}
              {/* Bars */}
              <div className="absolute inset-x-0 top-0 flex gap-[3px]" style={{ bottom: '12px' }}>
                {barsToShow.map((item, i) => (
                  <div key={i} className="relative flex-1 h-full">
                    {item.runCount > 0 && (
                      <div className="absolute top-0 w-full text-center text-[8px] text-[var(--qa-text-light)]">{item.runCount}</div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 flex flex-col-reverse overflow-hidden rounded-t-[3px]">
                      {item.pass > 0 && (
                        <div style={{ height: `${Math.max(item.passHeight, 5)}px`, background: 'var(--qa-sage-400)', opacity: 0.82 }} />
                      )}
                      {item.fail > 0 && (
                        <div style={{ height: `${Math.max(item.failHeight, 5)}px`, background: 'var(--qa-rose-mid)', opacity: 0.82 }} />
                      )}
                      {item.pass === 0 && item.fail === 0 && (
                        <div style={{ height: '4px', background: 'var(--qa-sage-100)' }} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {/* X labels */}
              <div className="absolute inset-x-0 bottom-0 flex gap-[3px]" style={{ height: '12px' }}>
                {barsToShow.map((item, i) => (
                  <div key={i} className="flex-1 text-center text-[8.5px]" style={{ color: 'var(--qa-text-light)' }}>{item.label}</div>
                ))}
              </div>
            </div>
          </div>

          {/* Recent executions list */}
          <div className="border-t border-[var(--qa-sage-100)] px-4 pb-3 pt-3">
            <div className="text-[11px] font-semibold text-[var(--qa-text-sub)] mb-2">Eksekusi Terbaru</div>
            {executions.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-[var(--qa-text-light)]">Belum ada eksekusi</div>
            ) : (
              <div className="space-y-1.5">
                {executions.slice(0, 4).map((run) => {
                  const st = normalizeStatus(run.status);
                  const dot = st === 'pass' ? 'var(--qa-sage-400)' : st === 'fail' ? 'var(--qa-rose-deep)' : st === 'running' ? 'var(--qa-mist-400)' : 'var(--qa-amber-deep)';
                  return (
                    <div key={run.id} className="flex items-center gap-2 rounded-[6px] bg-[var(--qa-sage-50)] px-2.5 py-2">
                      <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: dot }} />
                      <span className="flex-1 truncate text-[11.5px] text-[var(--qa-text-main)]">{run.runName}</span>
                      <span className="flex-shrink-0 text-[10.5px] text-[var(--qa-text-light)]">{run.duration}</span>
                      <span className="flex-shrink-0 text-[10px]" style={{ color: dot }}>{run.pass}✔ {run.fail}✖</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: CSS donut + breakdown + scenario count */}
        <div className="flex flex-col gap-4">

          {/* Donut ring */}
          <div className="qa-panel overflow-hidden">
            <div className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
              <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Distribusi Status</div>
              <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{rangeLabel}</div>
            </div>
            <div className="flex items-center gap-5 px-4 py-4">
              {/* Donut */}
              <div className="relative flex-shrink-0" style={{ width: 80, height: 80 }}>
                <div
                  className="absolute inset-0 rounded-full"
                  style={{ background: donutGradient }}
                />
                {/* Inner hole */}
                <div
                  className="absolute rounded-full bg-white flex flex-col items-center justify-center"
                  style={{ inset: '14px' }}
                >
                  <span className="text-[13px] font-bold" style={{ color: passRate >= 90 ? 'var(--qa-sage-500)' : passRate >= 60 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)' }}>
                    {passRate}%
                  </span>
                  <span className="text-[8px] text-[var(--qa-text-light)]">pass</span>
                </div>
              </div>
              {/* Legend */}
              <div className="flex-1 space-y-2">
                {[
                  { label: 'Pass', value: pass, color: 'var(--qa-sage-400)', pct: passSlice },
                  { label: 'Fail', value: fail, color: 'var(--qa-rose-deep)', pct: failSlice },
                  { label: 'Pending', value: pending, color: 'var(--qa-amber-deep)', pct: pendSlice },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="flex items-center gap-1.5 text-[11px] text-[var(--qa-text-sub)]">
                        <span className="inline-block h-2 w-2 rounded-full flex-shrink-0" style={{ background: item.color }} />
                        {item.label}
                      </span>
                      <span className="text-[11px] font-semibold text-[var(--qa-text-main)]">{item.value.toLocaleString('id-ID')}</span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'var(--qa-sage-100)' }}>
                      <div className="h-full rounded-full" style={{ width: `${item.pct}%`, background: item.color }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Scenario count panel */}
          <div className="qa-panel overflow-hidden">
            <div className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
              <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Skenario Platform</div>
            </div>
            <div className="px-4 py-3 space-y-3">
              {[
                { label: 'Total scenario', value: qualityTotal.toLocaleString('id-ID'), icon: '📄' },
                { label: 'Total run periode ini', value: totalRuns.toLocaleString('id-ID'), icon: '▶' },
                { label: 'Rata-rata durasi', value: averageDuration, icon: '⏱' },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between rounded-[6px] bg-[var(--qa-sage-50)] px-3 py-2">
                  <span className="flex items-center gap-2 text-[11.5px] text-[var(--qa-text-sub)]">
                    <span>{item.icon}</span>{item.label}
                  </span>
                  <span className="text-[12px] font-bold text-[var(--qa-text-main)]">{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Quality overview + Activity */}
      <h2 className="qa-dashboard-section-title mb-4">Kualitas Platform</h2>
      <div className="grid grid-cols-1 gap-4 mb-6 xl:grid-cols-[3fr_2fr]">
        {/* Real quality overview */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Kesehatan Eksekusi</div>
            <Link href="/super-admin-control-center" className="text-[11px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-2.5 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Control Center →
            </Link>
          </div>
          <div className="px-4 py-4">
            {/* Pass rate bar */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11.5px] font-medium text-[var(--qa-text-sub)]">Pass Rate Global</span>
                <span
                  className={`text-[13px] font-bold ${passRate >= 90 ? 'text-[var(--qa-sage-500)]' : passRate >= 60 ? 'text-[var(--qa-amber-deep)]' : 'text-[var(--qa-rose-deep)]'}`}
                >
                  {passRate}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden bg-[var(--qa-sage-100)]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${passRate}%`,
                    background: passRate >= 90 ? 'var(--qa-sage-400)' : passRate >= 60 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)',
                  }}
                />
              </div>
            </div>

            {/* Pass / Fail / Pending breakdown */}
            <div className="grid grid-cols-3 gap-3 mb-4">
              {[
                { label: 'Pass', value: pass, color: 'var(--qa-sage-500)', bg: 'var(--qa-sage-50)', icon: '✔' },
                { label: 'Fail', value: fail, color: 'var(--qa-rose-deep)', bg: '#fff5f5', icon: '✖' },
                { label: 'Pending', value: pending, color: 'var(--qa-amber-deep)', bg: '#fffbeb', icon: '⏳' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex flex-col items-center rounded-[8px] px-3 py-2.5"
                  style={{ background: item.bg }}
                >
                  <span className="text-[10px]" style={{ color: item.color }}>{item.icon}</span>
                  <span className="text-[15px] font-bold mt-0.5" style={{ color: item.color }}>
                    {item.value.toLocaleString('id-ID')}
                  </span>
                  <span className="text-[10px] text-[var(--qa-text-light)]">{item.label}</span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="flex items-center justify-between rounded-[8px] bg-[var(--qa-sage-50)] px-3 py-2">
              <span className="text-[11.5px] text-[var(--qa-text-sub)]">Total run</span>
              <span className="text-[12px] font-semibold text-[var(--qa-text-main)]">
                {(pass + fail + pending).toLocaleString('id-ID')}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between rounded-[8px] bg-[var(--qa-sage-50)] px-3 py-2">
              <span className="text-[11.5px] text-[var(--qa-text-sub)]">Scenario terdaftar</span>
              <span className="text-[12px] font-semibold text-[var(--qa-text-main)]">
                {qualityTotal.toLocaleString('id-ID')}
              </span>
            </div>
          </div>
        </div>

        {/* Platform activity summary */}
        <div className="qa-panel overflow-hidden">
          <div className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Ringkasan Platform</div>
            <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{rangeLabel}</div>
          </div>
          <div className="px-4 py-1">
            {[
              { label: 'Total run', value: (pass + fail + pending).toLocaleString('id-ID') },
              { label: 'Total scenario', value: qualityTotal.toLocaleString('id-ID') },
              { label: 'Pass rate', value: `${passRate}%` },
              { label: 'Rata-rata durasi', value: averageDuration },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)] last:border-0">
                <span className="text-[12px] text-[var(--qa-text-sub)]">{item.label}</span>
                <span className="text-[12.5px] font-semibold text-[var(--qa-text-main)]">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Config + Alerts */}
      <h2 className="qa-dashboard-section-title mb-4">Konfigurasi &amp; Monitoring</h2>
      <div className="qa-dashboard-grid-2 mb-6">
        {/* Param links */}
        <div className="qa-panel overflow-hidden">
          <div className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Parameter &amp; Konfigurasi</div>
          </div>
          <div className="p-3 space-y-2">
            {PARAM_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-start gap-3 rounded-[8px] border border-[var(--qa-sage-100)] p-3 hover:border-[var(--qa-sage-400)] hover:shadow-[var(--qa-shadow-soft)] transition-all"
              >
                <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-[6px] bg-[var(--qa-sage-100)] text-[11px] font-bold text-[var(--qa-sage-600)]">
                  {item.label.charAt(0)}
                </div>
                <div>
                  <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">{item.label}</div>
                  <div className="text-[10.5px] text-[var(--qa-text-light)]">{item.sub}</div>
                </div>
                <span className="ml-auto flex-shrink-0 text-[var(--qa-text-light)]">›</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Admin Tools panel */}
        <div className="qa-panel overflow-hidden">
          <div className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Monitoring &amp; Operasi</div>
            <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">Akses cepat ke tools admin</div>
          </div>
          <div className="p-3 space-y-2">
            {[
              {
                href: '/admin-sessions',
                icon: '🔐',
                label: 'Admin Sessions',
                sub: 'Monitor sesi aktif & riwayat login',
                badge: null,
              },
              {
                href: '/worker-queue-monitor',
                icon: '⚙️',
                label: 'Worker Queue',
                sub: 'Status antrian dan eksekusi worker',
                badge: null,
              },
              {
                href: '/admin-reliability',
                icon: '📋',
                label: 'Reliability',
                sub: 'Laporan keandalan dan stabilitas sistem',
                badge: null,
              },
              {
                href: '/admin-operability',
                icon: '🔧',
                label: 'Operability',
                sub: 'Status operasional dan kesehatan platform',
                badge: null,
              },
              {
                href: '/super-admin-ai-settings',
                icon: '🤖',
                label: 'AI Settings',
                sub: 'Konfigurasi model AI dan prompt template',
                badge: 'SA',
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-3 rounded-[8px] border border-[var(--qa-sage-100)] px-3 py-2.5 hover:border-[var(--qa-sage-400)] hover:shadow-[var(--qa-shadow-soft)] transition-all"
              >
                <span className="text-base">{item.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-semibold text-[var(--qa-text-main)]">{item.label}</span>
                    {item.badge && (
                      <span className="rounded px-1 py-0.5 text-[9px] font-bold bg-[var(--qa-sage-100)] text-[var(--qa-sage-600)]">{item.badge}</span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-[var(--qa-text-light)] truncate">{item.sub}</div>
                </div>
                <span className="flex-shrink-0 text-[var(--qa-text-light)] text-[12px]">›</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Quick actions */}
      <h2 className="qa-dashboard-section-title mb-4">Aksi Cepat</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: '/super-admin-control-center', name: 'Control Center', sub: 'Monitoring penuh operasi platform', icon: '📊' },
          { href: '/workspace-management', name: 'Workspace', sub: 'Kelola workspace aktif', icon: '🏢' },
          { href: '/user-management', name: 'User', sub: 'Manajemen akun dan hak akses', icon: '👥' },
          { href: '/worker-queue-monitor', name: 'Worker Queue', sub: 'Pantau antrian eksekusi', icon: '⚙️' },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--qa-sage-100)] bg-white p-4 transition-all hover:border-[var(--qa-sage-400)] hover:shadow-[var(--qa-shadow-soft)] hover:-translate-y-0.5"
          >
            <div className="text-xl">{item.icon}</div>
            <div>
              <div className="text-[12.5px] font-semibold text-[var(--qa-text-main)]">{item.name}</div>
              <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{item.sub}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

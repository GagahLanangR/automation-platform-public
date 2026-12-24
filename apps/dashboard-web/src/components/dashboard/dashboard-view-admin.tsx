'use client';

import Link from 'next/link';
import { CheckIcon, AlertIcon, ClockIcon, RefreshIcon } from '@/components/common/icons';
import { TopFailingTestsWidget } from '@/components/dashboard/dashboard-failing-tests';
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

export type AdminDashboardViewProps = {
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
  isRefreshing: boolean;
  onRefresh: () => void;
  onRangeChange: (range: DashboardTimeRange) => void;
};

function toFinite(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeStatus(status: string): 'pass' | 'fail' | 'pending' | 'running' {
  const s = status.trim().toLowerCase();
  if (s === 'pass' || s === 'passed' || s === 'completed') return 'pass';
  if (s === 'fail' || s === 'failed' || s === 'error') return 'fail';
  if (s === 'running' || s === 'in_progress') return 'running';
  return 'pending';
}

export function AdminDashboardView({
  identity,
  selectedRange,
  rangeLabel,
  dashboardStats,
  executions,
  weeklyChart,
  averageDuration,
  isRefreshing,
  onRefresh,
  onRangeChange,
}: AdminDashboardViewProps) {
  const pass = toFinite(dashboardStats.cards.pass);
  const fail = toFinite(dashboardStats.cards.fail);
  const pending = toFinite(dashboardStats.cards.pending);
  const qualityTotal = toFinite(dashboardStats.quality.total);
  const qualityPass = toFinite(dashboardStats.quality.pass);
  const qualityFail = toFinite(dashboardStats.quality.fail);
  const passRate = qualityTotal > 0 ? Math.round((qualityPass / qualityTotal) * 100) : 0;

  const barsToShow = selectedRange === 'month' ? weeklyChart : weeklyChart.slice(-7);

  return (
    <div className="qa-dashboard qa-fade-up min-h-[calc(100vh-3rem)] rounded-[18px] bg-[var(--qa-sage-50)] px-5 py-6 md:px-7 xl:px-8">

      {/* Topbar */}
      <div className="qa-topbar mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--qa-text-light)] mb-1.5">
            <span>Home</span><span>›</span><span className="text-[var(--qa-text-sub)] font-medium">Dashboard</span>
          </div>
          <h1 className="qa-page-title text-[26px] leading-tight">Dashboard Admin</h1>
          <p className="qa-section-subtitle mt-1 text-sm">
            Workspace <span className="font-semibold text-[var(--qa-text-main)]">{identity.workspaceCode}</span>
            {' · '}Halo, <span className="font-semibold text-[var(--qa-text-main)]">{identity.displayName}</span>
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
          <Link href="/create-scenarios-v2" className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold">
            + Buat Scenario
          </Link>
        </div>
      </div>

      {/* Workspace status pills */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] font-medium text-[var(--qa-text-light)]">Status workspace:</span>
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--qa-sage-100)] bg-white px-3 py-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--qa-sage-400)]" />
          <span className="text-[11.5px] font-medium text-[var(--qa-text-sub)]">URL Project aktif</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--qa-sage-100)] bg-white px-3 py-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--qa-sage-400)]" />
          <span className="text-[11.5px] font-medium text-[var(--qa-text-sub)]">Worker & Queue OK</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--qa-sage-100)] bg-white px-3 py-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--qa-mist-400)]" />
          <span className="text-[11.5px] font-medium text-[var(--qa-text-sub)]">
            {qualityTotal} scenario
          </span>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--qa-sage-100)] bg-white px-3 py-1">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: passRate >= 80 ? 'var(--qa-sage-400)' : passRate >= 50 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)' }}
          />
          <span className="text-[11.5px] font-medium text-[var(--qa-text-sub)]">Pass rate {passRate}%</span>
        </div>
      </div>

      {/* Stat cards */}
      <div className="mb-2">
        <h2 className="qa-dashboard-section-title">Statistik Workspace — {rangeLabel}</h2>
      </div>
      <div className="qa-stats-grid mb-6">
        <article className="qa-stat-card qa-dashboard-metric is-pass">
          <div className="qa-dashboard-metric-icon is-pass"><CheckIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pass.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Test Lulus</div>
            <p className="qa-dashboard-metric-copy">Total hasil lulus workspace dalam {rangeLabel}.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-fail">
          <div className="qa-dashboard-metric-icon is-fail"><AlertIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{fail.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Test Gagal</div>
            <p className="qa-dashboard-metric-copy">
              {fail > 0 ? 'Perlu review segera oleh tim QA.' : 'Tidak ada kegagalan.'}
            </p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-pending">
          <div className="qa-dashboard-metric-icon is-pending"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pending.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Menunggu</div>
            <p className="qa-dashboard-metric-copy">Scenario belum dieksekusi dalam antrian.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-duration">
          <div className="qa-dashboard-metric-icon is-duration"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value" style={{ fontSize: averageDuration.length > 4 ? '20px' : undefined }}>{averageDuration}</div>
            <div className="qa-dashboard-metric-label">Rata-rata Durasi</div>
            <p className="qa-dashboard-metric-copy">Waktu eksekusi rata-rata per run workspace.</p>
          </div>
        </article>
      </div>

      {/* Chart + Failing Tests */}
      <h2 className="qa-dashboard-section-title mb-4">Analisis Eksekusi</h2>
      <div className="qa-dashboard-grid-2 mb-6">
        {/* Bar chart panel */}
        <div className="qa-panel overflow-hidden flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3 flex-shrink-0">
            <div>
              <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Tren Eksekusi</div>
              <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{rangeLabel}</div>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] text-[var(--qa-text-light)]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: 'var(--qa-sage-400)' }} />Lulus
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: 'var(--qa-rose-mid)' }} />Gagal
              </span>
            </div>
          </div>

          {/* Summary stat row */}
          {(() => {
            const totalPass = barsToShow.reduce((s, b) => s + b.pass, 0);
            const totalFail = barsToShow.reduce((s, b) => s + b.fail, 0);
            const total = totalPass + totalFail;
            const pr = total > 0 ? Math.round((totalPass / total) * 100) : 0;
            return (
              <div className="flex items-center gap-3 border-b border-[var(--qa-sand-100)] bg-white px-4 py-2 flex-shrink-0">
                <span className="text-[11px] text-[var(--qa-text-light)]">Total: <span className="font-semibold text-[var(--qa-text-main)]">{total}</span></span>
                <span className="text-[var(--qa-sage-100)]">|</span>
                <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--qa-sage-500)' }}>
                  <span>✔</span> <span className="font-semibold">{totalPass}</span>
                </span>
                <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--qa-rose-deep)' }}>
                  <span>✖</span> <span className="font-semibold">{totalFail}</span>
                </span>
                {total > 0 && (
                  <span className="ml-auto text-[11px] font-semibold" style={{ color: pr >= 80 ? 'var(--qa-sage-500)' : pr >= 50 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)' }}>
                    {pr}% pass
                  </span>
                )}
              </div>
            );
          })()}

          {/* Chart */}
          <div className="px-4 pt-3 pb-3 flex-shrink-0">
            {barsToShow.length === 0 ? (
              <div className="flex items-center justify-center text-[12px] text-[var(--qa-text-light)]" style={{ height: '104px' }}>Belum ada data</div>
            ) : (
              /* Total height = 92px bars + 12px labels = 104px */
              <div className="relative" style={{ height: '104px' }}>
                {/* Horizontal grid lines (at 25%, 50%, 75% of the 92px bar zone) */}
                {[23, 46, 69].map((px) => (
                  <div
                    key={px}
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed"
                    style={{ bottom: `${px + 12}px`, borderColor: 'var(--qa-sage-100)' }}
                  />
                ))}

                {/* Bar columns (top 92px, leaving 12px for labels at bottom) */}
                <div className="absolute inset-x-0 top-0 flex gap-[3px]" style={{ bottom: '12px' }}>
                  {barsToShow.map((item, i) => (
                    <div key={`bar-${i}`} className="relative flex-1 h-full">
                      {/* Run count label */}
                      {item.runCount > 0 && (
                        <div className="absolute top-0 w-full text-center text-[8px] font-medium" style={{ color: 'var(--qa-text-light)' }}>
                          {item.runCount}
                        </div>
                      )}
                      {/* Bar stack from bottom */}
                      <div className="absolute inset-x-0 bottom-0 flex flex-col-reverse overflow-hidden rounded-t-[3px]">
                        {/* pass = first child = sits at bottom */}
                        {item.pass > 0 && (
                          <div
                            style={{
                              height: `${Math.max(item.passHeight, 5)}px`,
                              background: 'var(--qa-sage-400)',
                              opacity: 0.82,
                            }}
                          />
                        )}
                        {/* fail = second child = stacks above pass */}
                        {item.fail > 0 && (
                          <div
                            style={{
                              height: `${Math.max(item.failHeight, 5)}px`,
                              background: 'var(--qa-rose-mid)',
                              opacity: 0.82,
                            }}
                          />
                        )}
                        {/* empty day */}
                        {item.pass === 0 && item.fail === 0 && (
                          <div style={{ height: '4px', background: 'var(--qa-sage-100)' }} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* X-axis labels (bottom 12px) */}
                <div className="absolute inset-x-0 bottom-0 flex gap-[3px]" style={{ height: '12px' }}>
                  {barsToShow.map((item, i) => (
                    <div key={`lbl-${i}`} className="flex-1 text-center text-[8.5px]" style={{ color: 'var(--qa-text-light)' }}>
                      {item.label}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Recent runs list */}
          <div className="flex-1 border-t border-[var(--qa-sage-100)]">
            <div className="flex items-center justify-between px-4 py-2 bg-[var(--qa-sand-50)]">
              <span className="text-[11px] font-semibold text-[var(--qa-text-main)]">Eksekusi Terbaru</span>
              <Link href="/execution-history" className="text-[10.5px] font-medium text-[var(--qa-sage-500)] hover:underline">
                Lihat semua →
              </Link>
            </div>
            {executions.length === 0 ? (
              <div className="px-4 py-3 text-[11.5px] text-[var(--qa-text-light)]">Belum ada run.</div>
            ) : (
              executions.slice(0, 4).map((run) => {
                const s = normalizeStatus(run.status);
                const statusColor = s === 'pass' ? 'var(--qa-sage-500)' : s === 'fail' ? 'var(--qa-rose-deep)' : 'var(--qa-amber-deep)';
                const statusLabel = s === 'pass' ? 'Lulus' : s === 'fail' ? 'Gagal' : s === 'running' ? 'Berjalan' : 'Menunggu';
                return (
                  <div key={run.id} className="flex items-center justify-between border-b border-[var(--qa-sand-100)] px-4 py-2.5 last:border-0">
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium text-[var(--qa-text-main)] max-w-[180px]">{run.runName}</div>
                      <div className="text-[10px] text-[var(--qa-text-light)]">{run.environment} · {run.duration || '—'}</div>
                    </div>
                    <div className="flex items-center gap-1.5 ml-2 flex-shrink-0">
                      <span className="text-[11px] font-semibold" style={{ color: statusColor }}>{statusLabel}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Top failing tests */}
        <TopFailingTestsWidget workspaceCode={identity.workspaceCode} />
      </div>

      {/* Content + User management */}
      <h2 className="qa-dashboard-section-title mb-4">Manajemen Workspace</h2>
      <div className="qa-dashboard-grid-2 mb-6">
        {/* Content management */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Kelola Konten</div>
            <Link href="/create-scenarios-v2" className="text-[11px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-2.5 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Buat Scenario →
            </Link>
          </div>
          <div className="px-4 py-1">
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Total scenario</span>
              <span className="text-[13px] font-semibold text-[var(--qa-text-main)]">{qualityTotal.toLocaleString('id-ID')}</span>
            </div>
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Scenario lulus</span>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--qa-sage-500)' }}>{qualityPass.toLocaleString('id-ID')}</span>
            </div>
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Scenario gagal</span>
              <span className="text-[13px] font-semibold" style={{ color: qualityFail > 0 ? 'var(--qa-rose-deep)' : 'var(--qa-text-light)' }}>
                {qualityFail.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Pass rate keseluruhan</span>
              <span className="text-[13px] font-semibold" style={{ color: passRate >= 80 ? 'var(--qa-sage-500)' : passRate >= 50 ? 'var(--qa-amber-deep)' : 'var(--qa-rose-deep)' }}>
                {passRate}%
              </span>
            </div>
          </div>
          <div className="flex gap-2 border-t border-[var(--qa-sage-100)] px-4 py-3">
            <Link href="/test-cases" className="text-[11.5px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-3 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Daftar Scenario
            </Link>
            <Link href="/test-suites" className="text-[11.5px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-3 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Test Suites
            </Link>
          </div>
        </div>

        {/* User management */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">Kelola Pengguna</div>
            <Link href="/user-management" className="text-[11px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-2.5 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Kelola User →
            </Link>
          </div>
          <div className="px-4 py-3 space-y-3">
            {[
              { label: 'Kelola User', sub: 'Tambah, edit, atau nonaktifkan akun user', href: '/user-management', color: 'var(--qa-sage-500)', bg: 'rgba(119,160,119,.1)' },
              { label: 'Worker & Queue', sub: 'Monitor status worker dan antrian eksekusi', href: '/worker-queue-monitor', color: 'var(--qa-mist-400)', bg: 'rgba(91,143,175,.1)' },
              { label: 'Onboarding', sub: 'Konfigurasi onboarding dan setup workspace', href: '/admin-onboarding', color: 'var(--qa-amber-deep)', bg: 'rgba(201,154,48,.1)' },
              // Sessions = fitur superadmin-only — untuk admin diganti Monitor Sistem (adminOnly).
              { label: 'Monitor Sistem', sub: 'Kesehatan operasional workspace', href: '/admin-operability', color: 'var(--qa-text-light)', bg: 'rgba(155,173,164,.1)' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-3 rounded-[8px] border border-[var(--qa-sage-100)] p-3 hover:border-[var(--qa-sage-400)] hover:shadow-[var(--qa-shadow-soft)] transition-all"
              >
                <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-[6px] text-[11px] font-bold" style={{ background: item.bg, color: item.color }}>
                  {item.label.charAt(0)}
                </div>
                <div>
                  <div className="text-[12px] font-semibold text-[var(--qa-text-main)]">{item.label}</div>
                  <div className="text-[10.5px] text-[var(--qa-text-light)]">{item.sub}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Quick actions */}
      <h2 className="qa-dashboard-section-title mb-4">Aksi Cepat</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: '/create-scenarios-v2', name: 'Buat Scenario', sub: 'Tambah test scenario baru', icon: '✏️' },
          { href: '/create-scenarios/project-runtime-url', name: 'URL Project', sub: 'Kelola URL environment', icon: '🔗' },
          { href: '/user-management', name: 'Kelola User', sub: 'Manajemen akun pengguna', icon: '👥' },
          { href: '/worker-queue-monitor', name: 'Worker Queue', sub: 'Monitor antrian eksekusi', icon: '⚙️' },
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

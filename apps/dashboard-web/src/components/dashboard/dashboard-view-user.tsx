'use client';

import Link from 'next/link';
import { CheckIcon, AlertIcon, ClockIcon, PlayIcon, FileTextIcon, HistoryIcon, RefreshIcon } from '@/components/common/icons';
import type { DashboardOverview, DashboardTimeRange, RecentRun } from '@/features/dashboard/types';
import { DashboardHealEvents } from './dashboard-heal-events';
import { DashboardRecentFailed } from './dashboard-recent-failed';
import { DashboardWorkerStatus } from './dashboard-worker-status';

type DashboardIdentity = {
  displayName: string;
  initials: string;
  workspaceCode: string;
  role: string;
};

export type UserDashboardViewProps = {
  identity: DashboardIdentity;
  selectedRange: DashboardTimeRange;
  rangeLabel: string;
  dashboardStats: DashboardOverview;
  executions: RecentRun[];
  averageDuration: string;
  isRefreshing: boolean;
  onRefresh: () => void;
  onRangeChange: (range: DashboardTimeRange) => void;
};

function toFinite(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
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

function StatusIcon({ status }: { status: string }) {
  const s = normalizeStatus(status);
  if (s === 'pass') return <span style={{ color: 'var(--qa-sage-500)' }}>✔</span>;
  if (s === 'fail') return <span style={{ color: 'var(--qa-rose-deep)' }}>✖</span>;
  if (s === 'running') return <span style={{ color: 'var(--qa-mist-400)' }}>⟳</span>;
  return <span style={{ color: 'var(--qa-amber-deep)' }}>⏳</span>;
}

function StatusLabel({ status }: { status: string }) {
  const s = normalizeStatus(status);
  if (s === 'pass') return <span style={{ color: 'var(--qa-sage-500)', fontWeight: 600 }}>Lulus</span>;
  if (s === 'fail') return <span style={{ color: 'var(--qa-rose-deep)', fontWeight: 600 }}>Gagal</span>;
  if (s === 'running') return <span style={{ color: 'var(--qa-mist-400)', fontWeight: 600 }}>Berjalan</span>;
  return <span style={{ color: 'var(--qa-amber-deep)', fontWeight: 600 }}>Menunggu</span>;
}

export function UserDashboardView({
  identity,
  selectedRange,
  rangeLabel,
  dashboardStats,
  executions,
  averageDuration,
  isRefreshing,
  onRefresh,
  onRangeChange,
}: UserDashboardViewProps) {
  const pass = toFinite(dashboardStats.cards.pass);
  const fail = toFinite(dashboardStats.cards.fail);
  const pending = toFinite(dashboardStats.cards.pending);
  const qualityTotal = toFinite(dashboardStats.quality.total);
  const qualityPass = toFinite(dashboardStats.quality.pass);
  const qualityFail = toFinite(dashboardStats.quality.fail);

  const recentRuns = executions.slice(0, 4);

  return (
    <div className="qa-dashboard qa-fade-up min-h-[calc(100vh-3rem)] rounded-[18px] bg-[var(--qa-sage-50)] px-5 py-6 md:px-7 xl:px-8">

      {/* Topbar */}
      <div className="qa-topbar mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--qa-text-light)] mb-1.5">
            <span>Home</span><span>›</span><span className="text-[var(--qa-text-sub)] font-medium">Dashboard</span>
          </div>
          <h1 className="qa-page-title text-[26px] leading-tight">Ringkasan Saya</h1>
          <p className="qa-section-subtitle mt-1 text-sm">
            Selamat datang, <span className="font-semibold text-[var(--qa-text-main)]">{identity.displayName}</span>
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
          <Link href="/run-test" className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold">
            <PlayIcon className="h-3.5 w-3.5" /> Jalankan Test
          </Link>
        </div>
      </div>

      {/* Banner */}
      {(fail > 0 || pending > 0) ? (
        <div
          className="mb-6 flex items-start gap-3 rounded-[10px] px-4 py-3.5 text-[13px]"
          style={{
            background: fail > 0
              ? 'linear-gradient(135deg, rgba(196,122,98,.07), rgba(196,122,98,.03))'
              : 'linear-gradient(135deg, rgba(201,154,48,.07), rgba(201,154,48,.03))',
            border: fail > 0
              ? '1px solid rgba(196,122,98,.22)'
              : '1px solid rgba(201,154,48,.22)',
          }}
        >
          <span className="mt-0.5 text-base flex-shrink-0">{fail > 0 ? '⚠️' : '💡'}</span>
          <div>
            <div className="font-semibold mb-0.5" style={{ color: fail > 0 ? 'var(--qa-rose-deep)' : 'var(--qa-amber-deep)' }}>
              {fail > 0
                ? `${fail} scenario gagal perlu direview.`
                : `${pending} scenario masih menunggu eksekusi.`}
            </div>
            <div style={{ color: 'var(--qa-text-sub)' }}>
              {fail > 0
                ? 'Jalankan ulang atau periksa scenario yang gagal sebelum batch berikutnya.'
                : 'Pipeline relatif berjalan. Cek antrian dan pastikan tidak ada yang terlewat.'}
            </div>
          </div>
          <Link href="/run-test" className="ml-auto flex-shrink-0 qa-primary-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-2 text-[12px] font-semibold">
            ▸ Jalankan Sekarang
          </Link>
        </div>
      ) : (
        <div
          className="mb-6 flex items-start gap-3 rounded-[10px] px-4 py-3.5 text-[13px]"
          style={{ background: 'linear-gradient(135deg, rgba(119,160,119,.07), rgba(91,143,175,.04))', border: '1px solid rgba(119,160,119,.18)' }}
        >
          <span className="mt-0.5 text-base flex-shrink-0">✅</span>
          <div>
            <div className="font-semibold mb-0.5" style={{ color: 'var(--qa-sage-500)' }}>Pipeline berjalan lancar</div>
            <div style={{ color: 'var(--qa-text-sub)' }}>
              Tidak ada kegagalan atau antrian dalam {rangeLabel}. Siap menjalankan batch berikutnya.
            </div>
          </div>
          <Link href="/run-test" className="ml-auto flex-shrink-0 qa-primary-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-2 text-[12px] font-semibold">
            ▸ Jalankan Test
          </Link>
        </div>
      )}

      {/* Worker / queue health indicator */}
      <DashboardWorkerStatus />

      {/* Stat cards */}
      <div className="mb-2">
        <h2 className="qa-dashboard-section-title">Ringkasan Saya — {rangeLabel}</h2>
      </div>
      <div className="qa-stats-grid mb-6">
        <article className="qa-stat-card qa-dashboard-metric is-pass">
          <div className="qa-dashboard-metric-icon is-pass"><CheckIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pass.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Test Lulus</div>
            <p className="qa-dashboard-metric-copy">Hasil test yang berhasil dalam {rangeLabel}.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-fail">
          <div className="qa-dashboard-metric-icon is-fail"><AlertIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{fail.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Test Gagal</div>
            <p className="qa-dashboard-metric-copy">
              {fail > 0 ? 'Perlu direview dan dijalankan ulang.' : 'Tidak ada kegagalan. Bagus!'}
            </p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-pending">
          <div className="qa-dashboard-metric-icon is-pending"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value">{pending.toLocaleString('id-ID')}</div>
            <div className="qa-dashboard-metric-label">Menunggu</div>
            <p className="qa-dashboard-metric-copy">Scenario dalam antrian eksekusi.</p>
          </div>
        </article>
        <article className="qa-stat-card qa-dashboard-metric is-duration">
          <div className="qa-dashboard-metric-icon is-duration"><ClockIcon className="h-4 w-4" /></div>
          <div className="mt-5">
            <div className="qa-dashboard-metric-value" style={{ fontSize: averageDuration.length > 4 ? '20px' : undefined }}>{averageDuration}</div>
            <div className="qa-dashboard-metric-label">Rata-rata Durasi</div>
            <p className="qa-dashboard-metric-copy">Waktu eksekusi rata-rata per run.</p>
          </div>
        </article>
      </div>

      {/* Two panels */}
      <div className="qa-dashboard-grid-2 mb-6">
        {/* Recent runs */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div>
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--qa-text-main)]">
                <HistoryIcon className="h-3.5 w-3.5 text-[var(--qa-sage-400)]" /> Run Terakhir Saya
              </div>
              <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">4 eksekusi terbaru</div>
            </div>
            <Link href="/execution-history" className="text-[11px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-2.5 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Lihat Riwayat →
            </Link>
          </div>
          <div className="px-4">
            {recentRuns.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-[var(--qa-text-light)]">Belum ada eksekusi. Mulai jalankan test!</div>
            ) : (
              recentRuns.map((run) => (
                <div key={run.id} className="flex items-center justify-between py-3 border-b border-[var(--qa-sand-100)] last:border-0">
                  <div>
                    <div className="text-[12.5px] font-medium text-[var(--qa-text-main)] truncate max-w-[180px]">{run.runName}</div>
                    <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">{run.environment} · {run.duration || '—'}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px]">
                    <StatusIcon status={run.status} />
                    <StatusLabel status={run.status} />
                  </div>
                </div>
              ))
            )}
          </div>
          {recentRuns.length > 0 && (
            <div className="px-4 py-3 border-t border-[var(--qa-sage-100)] flex gap-2">
              <Link href="/run-test" className="qa-primary-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-2 text-[11.5px] font-semibold">
                ▸ Jalankan Ulang
              </Link>
            </div>
          )}
        </div>

        {/* Scenario info */}
        <div className="qa-panel overflow-hidden">
          <div className="flex items-center border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--qa-text-main)]">
              <FileTextIcon className="h-3.5 w-3.5 text-[var(--qa-sage-400)]" /> Scenario Tersedia
            </div>
          </div>
          <div className="px-4 py-1">
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Total scenario</span>
              <span className="text-[13px] font-semibold text-[var(--qa-text-main)]">{qualityTotal.toLocaleString('id-ID')}</span>
            </div>
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Lulus terakhir</span>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--qa-sage-500)' }}>{qualityPass.toLocaleString('id-ID')}</span>
            </div>
            <div className="flex items-center justify-between py-2.5 border-b border-[var(--qa-sand-100)]">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Gagal terakhir</span>
              <span className="text-[13px] font-semibold" style={{ color: qualityFail > 0 ? 'var(--qa-rose-deep)' : 'var(--qa-text-light)' }}>
                {qualityFail.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[12px] text-[var(--qa-text-sub)]">Pass rate</span>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--qa-sage-500)' }}>
                {qualityTotal > 0 ? `${Math.round((qualityPass / qualityTotal) * 100)}%` : '—'}
              </span>
            </div>
          </div>
          <div className="px-4 py-3 border-t border-[var(--qa-sage-100)] flex gap-2">
            <Link href="/test-cases" className="text-[11.5px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-3 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors">
              Daftar Scenario
            </Link>
            {qualityFail > 0 && (
              <Link href="/run-test" className="qa-primary-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[11.5px] font-semibold">
                ↺ Jalankan Ulang Gagal
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Recent failed scenarios with direct links */}
      {fail > 0 ? (
        <div className="mb-6">
          <DashboardRecentFailed limit={5} />
        </div>
      ) : null}

      {/* Auto-heal events (self-hides when there are none) */}
      <div className="mb-6">
        <DashboardHealEvents limit={8} />
      </div>

      {/* Quick actions */}
      <h2 className="qa-dashboard-section-title mb-4">Aksi Cepat</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: '/run-test', icon: <PlayIcon className="h-4 w-4" />, name: 'Jalankan Test Baru', sub: 'Pilih scenario dan eksekusi sekarang', color: 'var(--qa-sage-500)', bg: 'rgba(119,160,119,.1)' },
          { href: '/test-cases', icon: <FileTextIcon className="h-4 w-4" />, name: 'Daftar Scenario', sub: 'Lihat dan filter semua scenario', color: 'var(--qa-mist-400)', bg: 'rgba(91,143,175,.1)' },
          { href: '/test-suites', icon: <CheckIcon className="h-4 w-4" />, name: 'Test Suites', sub: 'Jalankan & jadwalkan suite', color: 'var(--qa-sage-500)', bg: 'rgba(119,160,119,.1)' },
          { href: '/execution-history', icon: <HistoryIcon className="h-4 w-4" />, name: 'Riwayat Eksekusi', sub: 'Lihat hasil run sebelumnya', color: 'var(--qa-amber-deep)', bg: 'rgba(201,154,48,.1)' },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex flex-col gap-3 rounded-[10px] border border-[var(--qa-sage-100)] bg-white p-4 transition-all hover:border-[var(--qa-sage-400)] hover:shadow-[var(--qa-shadow-soft)] hover:-translate-y-0.5"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px]" style={{ background: item.bg, color: item.color }}>
              {item.icon}
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--qa-text-main)]">{item.name}</div>
              <div className="text-[11px] text-[var(--qa-text-light)] mt-0.5">{item.sub}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

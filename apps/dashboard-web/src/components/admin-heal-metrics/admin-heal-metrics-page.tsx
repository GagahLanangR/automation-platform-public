'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { RefreshIcon } from '@/components/common/icons';
import { isAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

type ByCategory = {
  unexpected_overlay: number;
  selector_drift: number;
  transient: number;
  real_failure: number;
  unknown: number;
};

type Summary = {
  total: number;
  healed: number;
  healRatePct: number;
  pendingSuggestions: number;
  approved: number;
  byCategory: ByCategory;
};

type FlakyScenario = {
  scenarioId: string;
  scenarioName: string;
  module: string;
  healCount: number;
  healedCount: number;
  overlayCount: number;
  driftCount: number;
  lastAt: string | null;
};

type TrendPoint = { day: string; total: number; healed: number };

type Metrics = {
  windowDays: number;
  summary: Summary;
  flaky: FlakyScenario[];
  trend: TrendPoint[];
};

const CATEGORY_META: { key: keyof ByCategory; label: string; cls: string }[] = [
  { key: 'unexpected_overlay', label: 'Pop-up/Alert', cls: 'is-amber' },
  { key: 'selector_drift', label: 'Elemen berubah', cls: 'is-violet' },
  { key: 'transient', label: 'Transient', cls: 'is-sky' },
  { key: 'real_failure', label: 'Gagal asli', cls: 'is-rose' },
  { key: 'unknown', label: 'Tak diketahui', cls: 'is-neutral' },
];

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function formatDate(value: string | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminHealMetricsPage() {
  const [role, setRole] = useState('');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [windowDays, setWindowDays] = useState(30);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const isAdmin = isAdminRole(role);

  useEffect(() => {
    setRole(getStoredSession()?.role || '');
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError('');
      try {
        const res = await fetch(`/api/admin/heal-metrics?windowDays=${windowDays}`, {
          headers: sessionHeaders(),
        });
        const payload = await res.json();
        if (cancelled) return;
        if (!res.ok || payload?.success !== true) {
          setLoadError(payload?.error || 'Gagal memuat metrik');
          setMetrics(null);
        } else {
          setMetrics(payload.metrics ?? null);
        }
      } catch {
        if (!cancelled) setLoadError('Gagal memuat metrik');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, windowDays, refreshNonce]);

  const maxTrend = useMemo(
    () => Math.max(1, ...(metrics?.trend || []).map((p) => p.total)),
    [metrics]
  );

  if (role && !isAdmin) {
    return (
      <div className="qa-scenarios-page">
        <div className="qa-admin-inline-alert is-error mx-auto mt-20 max-w-md">
          Akses ditolak. Halaman ini hanya untuk admin dan super admin.
        </div>
      </div>
    );
  }

  const summary = metrics?.summary;
  const categoryTotal = summary
    ? Object.values(summary.byCategory).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="qa-scenarios-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Metrik Auto-heal</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Metrik Auto-heal</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Seberapa sering self-healing bekerja, jenis kegagalannya, dan scenario yang berulang
            kali disembuhkan (kandidat flaky yang butuh perbaikan asli).
          </p>
        </div>
        <div className="qa-topbar-right">
          <select
            value={String(windowDays)}
            onChange={(e) => setWindowDays(Number(e.target.value))}
            className="qa-history-select"
          >
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {d} hari terakhir
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setRefreshNonce((x) => x + 1)}
            disabled={loading}
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium disabled:opacity-55"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {loadError ? <div className="qa-admin-inline-alert is-error mt-4">{loadError}</div> : null}

      <div className="qa-scenarios-summary-grid">
        <article className="qa-scenarios-summary-card">
          <div className="qa-scenarios-summary-value">{loading ? '-' : summary?.total ?? 0}</div>
          <div className="qa-scenarios-summary-label">Total kejadian heal</div>
        </article>
        <article className="qa-scenarios-summary-card is-sage">
          <div className="qa-scenarios-summary-value">
            {loading ? '-' : `${summary?.healRatePct ?? 0}%`}
          </div>
          <div className="qa-scenarios-summary-label">Heal-rate ({summary?.healed ?? 0} pulih)</div>
        </article>
        <article className="qa-scenarios-summary-card is-amber">
          <div className="qa-scenarios-summary-value">{loading ? '-' : summary?.pendingSuggestions ?? 0}</div>
          <div className="qa-scenarios-summary-label">Usulan menunggu</div>
        </article>
        <article className="qa-scenarios-summary-card is-mist">
          <div className="qa-scenarios-summary-value">{loading ? '-' : metrics?.flaky.length ?? 0}</div>
          <div className="qa-scenarios-summary-label">Scenario flaky</div>
        </article>
      </div>

      {/* Category breakdown */}
      <div className="qa-history-list-shell mt-4 p-5">
        <h2 className="text-sm font-semibold text-[var(--qa-text-main)]">Rincian per kategori</h2>
        {loading ? (
          <div className="mt-3 text-xs text-[var(--qa-text-light)]">Memuat...</div>
        ) : categoryTotal === 0 ? (
          <div className="mt-3 text-xs text-[var(--qa-text-light)]">Belum ada data heal.</div>
        ) : (
          <div className="mt-3 space-y-2">
            {CATEGORY_META.map((c) => {
              const value = summary?.byCategory[c.key] ?? 0;
              const pct = categoryTotal > 0 ? Math.round((value / categoryTotal) * 100) : 0;
              return (
                <div key={c.key} className="flex items-center gap-3">
                  <span className={`qa-admin-pill ${c.cls} w-32 flex-shrink-0 px-1.5 py-0.5 text-[10px]`}>
                    {c.label}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
                    <div
                      className="h-full rounded-full bg-[var(--qa-sage-400)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-16 flex-shrink-0 text-right text-xs text-[var(--qa-text-sub)]">
                    {value} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Trend */}
      {!loading && (metrics?.trend.length ?? 0) > 0 ? (
        <div className="qa-history-list-shell mt-4 p-5">
          <h2 className="text-sm font-semibold text-[var(--qa-text-main)]">
            Tren ({metrics?.windowDays} hari)
          </h2>
          <div className="mt-4 flex items-end gap-1" style={{ height: 96 }}>
            {metrics!.trend.map((p) => {
              const h = Math.max(4, Math.round((p.total / maxTrend) * 80));
              return (
                <div
                  key={p.day}
                  className="flex-1 rounded-t bg-[var(--qa-sage-400)]"
                  style={{ height: h }}
                  title={`${p.day}: ${p.total} kejadian, ${p.healed} pulih`}
                />
              );
            })}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-[var(--qa-text-light)]">
            <span>{metrics!.trend[0]?.day}</span>
            <span>{metrics!.trend[metrics!.trend.length - 1]?.day}</span>
          </div>
        </div>
      ) : null}

      {/* Flaky scenarios */}
      <div className="qa-history-list-shell mt-4">
        <div className="border-b border-[var(--qa-sage-100)] px-5 py-3">
          <h2 className="text-sm font-semibold text-[var(--qa-text-main)]">
            Scenario flaky (≥ 2 kali disembuhkan)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--qa-text-light)]">
            Sering disembuhkan = kemungkinan tidak stabil. Pertimbangkan perbaikan asli, bukan
            mengandalkan auto-heal.
          </p>
        </div>
        <div className="qa-scenarios-table-wrap">
          <table className="qa-scenarios-table w-full">
            <thead>
              <tr className="qa-scenarios-row-header">
                <th className="px-5 py-3 text-left">Scenario</th>
                <th className="px-5 py-3 text-left">Module</th>
                <th className="px-5 py-3 text-left">Total heal</th>
                <th className="px-5 py-3 text-left">Pulih</th>
                <th className="px-5 py-3 text-left">Pop-up / Drift</th>
                <th className="px-5 py-3 text-left">Terakhir</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="qa-scenarios-empty-row">Memuat...</td></tr>
              ) : (metrics?.flaky.length ?? 0) === 0 ? (
                <tr><td colSpan={6} className="qa-scenarios-empty-row">Tidak ada scenario flaky. 🎉</td></tr>
              ) : (
                metrics!.flaky.map((f) => (
                  <tr key={f.scenarioId} className="qa-scenarios-row">
                    <td className="px-5 py-3">
                      <div className="qa-scenarios-name">{f.scenarioName}</div>
                    </td>
                    <td className="px-5 py-3">
                      <span className="qa-env-pill blue inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium">
                        {f.module || '-'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className="qa-badge qa-badge-amber">{f.healCount}×</span>
                    </td>
                    <td className="px-5 py-3 text-sm text-[var(--qa-text-sub)]">{f.healedCount}</td>
                    <td className="px-5 py-3 text-sm text-[var(--qa-text-sub)]">
                      {f.overlayCount} / {f.driftCount}
                    </td>
                    <td className="px-5 py-3 text-sm text-[var(--qa-text-light)]">{formatDate(f.lastAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-[var(--qa-sage-100)] px-5 py-3">
          <Link
            href="/admin-heal-suggestions"
            className="text-xs font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)]"
          >
            → Tinjau usulan perbaikan AI
          </Link>
        </div>
      </div>
    </div>
  );
}

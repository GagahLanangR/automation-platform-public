'use client';

import { useEffect, useMemo, useState } from 'react';

import { RefreshIcon, TrashIcon } from '@/components/common/icons';
import { isAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type DeletedScenario = {
  id: string;
  scenarioCode: string;
  name: string;
  module: string;
  moduleName: string;
  priority: string;
  deletedAt: string | null;
  daysSinceDeletion: number | null;
};

type Pagination = {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
};

function formatDate(value: string | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function stalenessClass(days: number | null): string {
  if (days === null) return 'qa-badge';
  if (days <= 7) return 'qa-badge qa-badge-green';
  if (days <= 30) return 'qa-badge qa-badge-amber';
  return 'qa-badge qa-badge-rose';
}

function stalenessLabel(days: number | null): string {
  if (days === null) return '-';
  if (days === 0) return 'Hari ini';
  if (days === 1) return '1 hari lalu';
  if (days < 30) return `${days} hari lalu`;
  const months = Math.floor(days / 30);
  return `${months} bulan lalu`;
}

function priorityClass(priority: string): string {
  const p = priority.toLowerCase();
  if (p === 'critical') return 'qa-admin-pill is-rose';
  if (p === 'high') return 'qa-admin-pill is-amber';
  if (p === 'medium') return 'qa-admin-pill is-sky';
  return 'qa-admin-pill is-neutral';
}

export default function AdminDeletedScenariosPage() {
  const [role, setRole] = useState('');
  const [scenarios, setScenarios] = useState<DeletedScenario[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 25, totalCount: 0, totalPages: 0 });
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmHardDelete, setConfirmHardDelete] = useState<DeletedScenario | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const isAdmin = isAdminRole(role);

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError('');
      const session = getStoredSession();
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        ...(moduleFilter ? { module: moduleFilter } : {}),
      });
      const res = await fetch(`/api/admin/deleted-scenarios?${params.toString()}`, {
        headers: {
          'x-user-role': session?.role || '',
          'x-user-auth-id': session?.authId || '',
          'x-user-workspace-code': session?.workspaceCode || '',
        },
      });
      const payload = await res.json();
      if (cancelled) return;

      if (!res.ok || payload?.success === false) {
        setLoadError(payload?.error || 'Gagal memuat data');
        setLoading(false);
        return;
      }

      setScenarios(Array.isArray(payload.scenarios) ? payload.scenarios : []);
      setModules(Array.isArray(payload.modules) ? payload.modules : []);
      setPagination(payload.pagination ?? { page, pageSize: 25, totalCount: 0, totalPages: 0 });
      setLoading(false);
    }

    load();
    return () => { cancelled = true; };
  }, [isAdmin, page, moduleFilter, refreshNonce]);

  useEffect(() => { setPage(1); }, [moduleFilter]);

  const deletedThisWeek = useMemo(
    () => scenarios.filter((s) => (s.daysSinceDeletion ?? 99) <= 7).length,
    [scenarios]
  );

  async function handleRestore(scenario: DeletedScenario) {
    setActionError('');
    setActionSuccess('');
    setProcessingId(scenario.id);
    try {
      const session = getStoredSession();
      const res = await fetch(`/api/admin/deleted-scenarios/${encodeURIComponent(scenario.id)}`, {
        method: 'POST',
        headers: {
          ...buildMutationHeaders({ idempotencyPrefix: 'scenario-restore' }),
          'x-user-role': session?.role || '',
          'x-user-auth-id': session?.authId || '',
          'x-user-workspace-code': session?.workspaceCode || '',
        },
      });
      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal memulihkan');
      }
      setActionSuccess(`Scenario "${scenario.name}" berhasil dipulihkan ke status inactive.`);
      setScenarios((prev) => prev.filter((s) => s.id !== scenario.id));
      setPagination((prev) => ({ ...prev, totalCount: Math.max(0, prev.totalCount - 1) }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal memulihkan scenario');
    } finally {
      setProcessingId(null);
    }
  }

  async function handleHardDelete(scenario: DeletedScenario) {
    setActionError('');
    setActionSuccess('');
    setProcessingId(scenario.id);
    setConfirmHardDelete(null);
    try {
      const session = getStoredSession();
      const res = await fetch(`/api/admin/deleted-scenarios/${encodeURIComponent(scenario.id)}`, {
        method: 'DELETE',
        headers: {
          ...buildMutationHeaders({ idempotencyPrefix: 'scenario-hard-delete' }),
          'x-user-role': session?.role || '',
          'x-user-auth-id': session?.authId || '',
          'x-user-workspace-code': session?.workspaceCode || '',
        },
      });
      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal menghapus permanen');
      }
      setActionSuccess(`Scenario "${scenario.name}" berhasil dihapus permanen dari database.`);
      setScenarios((prev) => prev.filter((s) => s.id !== scenario.id));
      setPagination((prev) => ({ ...prev, totalCount: Math.max(0, prev.totalCount - 1) }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal menghapus permanen scenario');
    } finally {
      setProcessingId(null);
    }
  }

  if (role && !isAdmin) {
    return (
      <div className="qa-scenarios-page">
        <div className="qa-admin-inline-alert is-error mx-auto mt-20 max-w-md">
          Akses ditolak. Halaman ini hanya untuk admin dan super admin.
        </div>
      </div>
    );
  }

  return (
    <div className="qa-scenarios-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Kelola Scenario Terhapus</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Kelola Scenario Terhapus</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Pantau scenario yang telah dihapus (soft delete), pulihkan, atau hapus permanen dari database.
          </p>
        </div>
        <div className="qa-topbar-right">
          <button
            type="button"
            onClick={() => { setActionError(''); setActionSuccess(''); setRefreshNonce((n) => n + 1); }}
            disabled={loading}
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium disabled:opacity-55"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="qa-scenarios-summary-grid">
        <article className="qa-scenarios-summary-card">
          <div className="qa-scenarios-summary-value">
            {loading ? '-' : pagination.totalCount.toLocaleString('id-ID')}
          </div>
          <div className="qa-scenarios-summary-label">Total diarsipkan</div>
        </article>
        <article className="qa-scenarios-summary-card is-sage">
          <div className="qa-scenarios-summary-value">{loading ? '-' : deletedThisWeek}</div>
          <div className="qa-scenarios-summary-label">Dihapus minggu ini</div>
        </article>
        <article className="qa-scenarios-summary-card is-amber">
          <div className="qa-scenarios-summary-value">
            {loading ? '-' : scenarios.filter((s) => (s.daysSinceDeletion ?? 0) > 30).length}
          </div>
          <div className="qa-scenarios-summary-label">&gt; 30 hari (perlu review)</div>
        </article>
        <article className="qa-scenarios-summary-card is-mist">
          <div className="qa-scenarios-summary-value">{loading ? '-' : modules.length}</div>
          <div className="qa-scenarios-summary-label">Module terdampak</div>
        </article>
      </div>

      <div className="qa-history-filter-bar qa-scenarios-filter-bar">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[var(--qa-text-sub)]">Filter module:</span>
          <button
            type="button"
            onClick={() => setModuleFilter('')}
            className={`qa-scenarios-filter-chip${!moduleFilter ? ' is-active' : ''}`}
          >
            Semua
          </button>
          {modules.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModuleFilter(m)}
              className={`qa-scenarios-filter-chip${moduleFilter === m ? ' is-active' : ''}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {actionError ? (
        <div className="qa-admin-inline-alert is-error mx-5 mt-4">{actionError}</div>
      ) : null}
      {actionSuccess ? (
        <div className="qa-admin-inline-alert is-success mx-5 mt-4">{actionSuccess}</div>
      ) : null}

      <div className="qa-history-list-shell mt-4">
        <div className="qa-scenarios-table-wrap">
          <table className="qa-scenarios-table w-full">
            <thead>
              <tr className="qa-scenarios-row-header">
                <th className="px-5 py-4 text-left">Nama scenario</th>
                <th className="px-5 py-4 text-left">Module</th>
                <th className="px-5 py-4 text-left">Prioritas</th>
                <th className="px-5 py-4 text-left">Dihapus pada</th>
                <th className="px-5 py-4 text-left">Sudah berapa lama</th>
                <th className="px-5 py-4 text-left">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="qa-scenarios-empty-row">Memuat data scenario terhapus...</td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={6} className="qa-scenarios-empty-row is-error">{loadError}</td>
                </tr>
              ) : scenarios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="qa-scenarios-empty-row">
                    Tidak ada scenario dalam arsip{moduleFilter ? ` untuk module ${moduleFilter}` : ''}.
                  </td>
                </tr>
              ) : (
                scenarios.map((scenario) => (
                  <tr key={scenario.id} className="qa-scenarios-row">
                    <td className="px-5 py-4">
                      <div className="qa-scenarios-name">{scenario.name}</div>
                      <div className="mt-1 font-mono text-xs text-[var(--qa-text-light)]">{scenario.scenarioCode}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="qa-env-pill blue inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium">
                        {scenario.module}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={priorityClass(scenario.priority)}>{scenario.priority}</span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="text-sm text-[var(--qa-text-sub)]">{formatDate(scenario.deletedAt)}</span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={stalenessClass(scenario.daysSinceDeletion)}>
                        {stalenessLabel(scenario.daysSinceDeletion)}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={processingId === scenario.id}
                          onClick={() => { void handleRestore(scenario); }}
                          className="qa-history-secondary-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
                        >
                          {processingId === scenario.id ? 'Memproses...' : 'Pulihkan'}
                        </button>
                        <button
                          type="button"
                          disabled={processingId === scenario.id}
                          onClick={() => setConfirmHardDelete(scenario)}
                          className="inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--qa-rose-soft)] bg-[var(--qa-white)] px-3.5 py-2 text-xs font-semibold text-[var(--qa-rose-deep)] transition-colors hover:bg-[var(--qa-rose-soft)] disabled:opacity-60"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                          Hapus permanen
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="qa-history-pagination">
          <div className="qa-history-pagination-text">
            {pagination.totalCount > 0
              ? `Halaman ${page} dari ${Math.max(pagination.totalPages, 1)} · ${pagination.totalCount} scenario diarsipkan`
              : 'Belum ada data.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
            >
              &larr; Sebelumnya
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={loading || page >= pagination.totalPages}
              className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
            >
              Berikutnya &rarr;
            </button>
          </div>
        </div>
      </div>

      {confirmHardDelete ? (
        <div className="qa-admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="qa-admin-modal-card max-w-md">
            <div className="qa-admin-modal-header">
              <h2 className="qa-admin-modal-title">Hapus permanen?</h2>
              <button type="button" onClick={() => setConfirmHardDelete(null)} className="qa-admin-modal-close">✕</button>
            </div>
            <div className="qa-admin-modal-body space-y-3">
              <p className="text-sm text-[var(--qa-text)]">
                Tindakan ini akan menghapus scenario secara permanen dari database dan{' '}
                <span className="font-semibold text-[var(--qa-rose-deep)]">tidak dapat dibatalkan</span>.
              </p>
              <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] px-4 py-3">
                <p className="text-sm font-semibold text-[var(--qa-rose-deep)]">{confirmHardDelete.name}</p>
                <p className="mt-0.5 font-mono text-xs text-[var(--qa-rose-deep)]">{confirmHardDelete.scenarioCode}</p>
              </div>
              <p className="text-xs text-[var(--qa-text-light)]">
                Jika scenario ini memiliki riwayat eksekusi, penghapusan permanen akan ditolak secara otomatis
                untuk menjaga integritas data histori.
              </p>
            </div>
            <div className="qa-admin-modal-footer flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmHardDelete(null)}
                className="qa-history-secondary-btn flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void handleHardDelete(confirmHardDelete); }}
                className="flex-1 rounded-xl bg-[var(--qa-rose-deep)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
              >
                Ya, hapus permanen
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  AlertIcon,
  CheckIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { isSuperAdminRole, SUPER_ADMIN_ROLE } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type WorkspaceRow = {
  id: string;
  workspaceCode: string;
  workspaceName: string;
  description: string;
  isActive: boolean;
  userCount: number;
  moduleCount: number;
  batchCount: number;
  createdAt: string;
  updatedAt: string;
};

type CreateWorkspaceForm = {
  workspaceCode: string;
  workspaceName: string;
  description: string;
};

const DEFAULT_FORM: CreateWorkspaceForm = {
  workspaceCode: '',
  workspaceName: '',
  description: '',
};

function mapWorkspace(raw: Record<string, unknown>): WorkspaceRow | null {
  const workspaceCode = String(raw.workspaceCode ?? raw.workspace_code ?? '').trim().toLowerCase();
  if (!workspaceCode) return null;

  return {
    id: String(raw.id ?? workspaceCode),
    workspaceCode,
    workspaceName: String(raw.workspaceName ?? raw.workspace_name ?? workspaceCode).trim() || workspaceCode,
    description: String(raw.description ?? '').trim(),
    isActive: Boolean(raw.isActive ?? raw.is_active ?? true),
    userCount: Number(raw.userCount ?? raw.user_count ?? 0) || 0,
    moduleCount: Number(raw.moduleCount ?? raw.module_count ?? 0) || 0,
    batchCount: Number(raw.batchCount ?? raw.batch_count ?? 0) || 0,
    createdAt: String(raw.createdAt ?? raw.created_at ?? ''),
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? ''),
  };
}

type PendingRegistration = {
  id: string;
  workspaceCode: string;
  email: string;
  fullName: string;
  companyName: string;
  whatsappNumber: string;
  useCase: string;
  planCode: string;
  createdAt: string;
};

function mapPending(raw: Record<string, unknown>): PendingRegistration | null {
  const id = String(raw.id ?? '').trim();
  if (!id) return null;
  return {
    id,
    workspaceCode: String(raw.workspaceCode ?? raw.workspace_code ?? '').trim().toLowerCase(),
    email: String(raw.email ?? '').trim(),
    fullName: String(raw.fullName ?? raw.full_name ?? '').trim(),
    companyName: String(raw.companyName ?? raw.company_name ?? '').trim(),
    whatsappNumber: String(raw.whatsappNumber ?? raw.whatsapp_number ?? '').trim(),
    useCase: String(raw.useCase ?? raw.use_case ?? '').trim(),
    planCode: String(raw.planCode ?? raw.plan_code ?? 'free').trim() || 'free',
    createdAt: String(raw.createdAt ?? raw.created_at ?? '').trim(),
  };
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function statusBadgeClass(active: boolean) {
  return active ? 'qa-admin-pill is-sage' : 'qa-admin-pill is-neutral';
}

function buildWorkspaceMutationHeaders(input: {
  role: string;
  authId: string;
  workspaceCode: string;
  idempotencyPrefix: string;
}) {
  return {
    'Content-Type': 'application/json',
    ...buildMutationHeaders({ idempotencyPrefix: input.idempotencyPrefix }),
    'x-user-role': input.role,
    'x-user-auth-id': input.authId,
    'x-user-workspace-code': input.workspaceCode,
  };
}

export default function WorkspaceManagementPage() {
  const [role, setRole] = useState('');
  const [authId, setAuthId] = useState('');
  const [workspaceCode, setWorkspaceCode] = useState('');
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [form, setForm] = useState<CreateWorkspaceForm>(DEFAULT_FORM);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [savingByWorkspaceCode, setSavingByWorkspaceCode] = useState<Record<string, boolean>>({});
  const [deleteConfirmByWorkspaceCode, setDeleteConfirmByWorkspaceCode] = useState<Record<string, string>>({});
  const [deleteReasonByWorkspaceCode, setDeleteReasonByWorkspaceCode] = useState<Record<string, string>>({});
  const [deletingByWorkspaceCode, setDeletingByWorkspaceCode] = useState<Record<string, boolean>>({});
  const [draftNameByWorkspaceCode, setDraftNameByWorkspaceCode] = useState<Record<string, string>>({});
  const [draftDescriptionByWorkspaceCode, setDraftDescriptionByWorkspaceCode] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pendingRows, setPendingRows] = useState<PendingRegistration[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState('');
  const [pendingMessage, setPendingMessage] = useState('');
  const [pendingBusyById, setPendingBusyById] = useState<Record<string, boolean>>({});
  const [rejectOpenById, setRejectOpenById] = useState<Record<string, boolean>>({});
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});

  const isSuperAdmin = isSuperAdminRole(role);

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
    setAuthId(session?.authId || '');
    setWorkspaceCode(session?.workspaceCode || '');
  }, []);

  async function loadWorkspaces(currentRole: string, currentAuthId: string, currentWorkspaceCode: string) {
    setLoading(true);
    setLoadError('');

    try {
      const res = await fetch('/api/admin/workspaces', {
        method: 'GET',
        headers: {
          'x-user-role': currentRole,
          'x-user-auth-id': currentAuthId,
          'x-user-workspace-code': currentWorkspaceCode,
        },
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal memuat data workspace');
      }

      const items = (Array.isArray(payload.items) ? payload.items : [])
        .filter((item: unknown) => item && typeof item === 'object')
        .map((item: unknown) => mapWorkspace(item as Record<string, unknown>))
        .filter((item: WorkspaceRow | null): item is WorkspaceRow => item !== null);

      setRows(items);
      setDraftNameByWorkspaceCode(
        Object.fromEntries(
          items.map((item: WorkspaceRow) => [item.workspaceCode, item.workspaceName])
        )
      );
      setDraftDescriptionByWorkspaceCode(
        Object.fromEntries(
          items.map((item: WorkspaceRow) => [item.workspaceCode, item.description])
        )
      );
    } catch (error) {
      setRows([]);
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat data workspace');
    } finally {
      setLoading(false);
    }
  }

  async function loadPending(
    currentRole: string,
    currentAuthId: string,
    currentWorkspaceCode: string
  ) {
    setPendingLoading(true);
    setPendingError('');

    try {
      const res = await fetch('/api/admin/workspace-registrations', {
        method: 'GET',
        headers: {
          'x-user-role': currentRole,
          'x-user-auth-id': currentAuthId,
          'x-user-workspace-code': currentWorkspaceCode,
        },
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal memuat registrasi menunggu approval');
      }

      const items = (Array.isArray(payload.items) ? payload.items : [])
        .filter((item: unknown) => item && typeof item === 'object')
        .map((item: unknown) => mapPending(item as Record<string, unknown>))
        .filter((item: PendingRegistration | null): item is PendingRegistration => item !== null);

      setPendingRows(items);
    } catch (error) {
      setPendingRows([]);
      setPendingError(
        error instanceof Error ? error.message : 'Gagal memuat registrasi menunggu approval'
      );
    } finally {
      setPendingLoading(false);
    }
  }

  async function handleApproveRegistration(row: PendingRegistration) {
    setPendingError('');
    setPendingMessage('');
    setPendingBusyById((prev) => ({ ...prev, [row.id]: true }));

    try {
      const res = await fetch('/api/admin/workspace-registrations', {
        method: 'POST',
        headers: buildWorkspaceMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-registration-approve',
        }),
        body: JSON.stringify({ action: 'approve', requestId: row.id }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal menyetujui registrasi');
      }

      setPendingRows((prev) => prev.filter((entry) => entry.id !== row.id));
      setPendingMessage(
        payload?.message || `Registrasi ${row.workspaceCode} disetujui. Workspace & admin kini aktif.`
      );
      await loadWorkspaces(role, authId, workspaceCode);
    } catch (error) {
      setPendingError(error instanceof Error ? error.message : 'Gagal menyetujui registrasi');
    } finally {
      setPendingBusyById((prev) => ({ ...prev, [row.id]: false }));
    }
  }

  async function handleRejectRegistration(row: PendingRegistration) {
    const reason = (rejectReasonById[row.id] || '').trim();
    setPendingError('');
    setPendingMessage('');
    setPendingBusyById((prev) => ({ ...prev, [row.id]: true }));

    try {
      const res = await fetch('/api/admin/workspace-registrations', {
        method: 'POST',
        headers: buildWorkspaceMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-registration-reject',
        }),
        body: JSON.stringify({ action: 'reject', requestId: row.id, reason: reason || undefined }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal menolak registrasi');
      }

      setPendingRows((prev) => prev.filter((entry) => entry.id !== row.id));
      setRejectOpenById((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setPendingMessage(
        payload?.message ||
          `Registrasi ${row.workspaceCode} ditolak. Email & kode workspace kini bebas dipakai lagi.`
      );
      await loadWorkspaces(role, authId, workspaceCode);
    } catch (error) {
      setPendingError(error instanceof Error ? error.message : 'Gagal menolak registrasi');
    } finally {
      setPendingBusyById((prev) => ({ ...prev, [row.id]: false }));
    }
  }

  useEffect(() => {
    if (!isSuperAdmin || !role) return;
    void loadWorkspaces(role, authId, workspaceCode);
    void loadPending(role, authId, workspaceCode);
  }, [isSuperAdmin, role, authId, workspaceCode]);

  const filteredRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 'active' && !row.isActive) return false;
      if (statusFilter === 'inactive' && row.isActive) return false;
      if (!query) return true;
      return (
        row.workspaceCode.toLowerCase().includes(query) ||
        row.workspaceName.toLowerCase().includes(query) ||
        row.description.toLowerCase().includes(query)
      );
    });
  }, [rows, searchTerm, statusFilter]);

  const maxUserCount = Math.max(1, ...rows.map((r) => r.userCount));
  const maxModuleCount = Math.max(1, ...rows.map((r) => r.moduleCount));
  const maxBatchCount = Math.max(1, ...rows.map((r) => r.batchCount));

  async function handleCreateWorkspace(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    setFormSuccess('');
    setActionError('');
    setActionSuccess('');

    const normalizedCode = form.workspaceCode.trim().toLowerCase();
    if (!normalizedCode) {
      setFormError('workspaceCode wajib diisi');
      return;
    }

    if (!/^[a-z][a-z0-9_-]*$/.test(normalizedCode)) {
      setFormError(
        'workspaceCode hanya boleh huruf kecil/angka/underscore/dash dan harus diawali huruf'
      );
      return;
    }

    if (!form.workspaceName.trim()) {
      setFormError('workspaceName wajib diisi');
      return;
    }

    setIsCreating(true);

    try {
      const res = await fetch('/api/admin/workspaces', {
        method: 'POST',
        headers: buildWorkspaceMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-workspace-create',
        }),
        body: JSON.stringify({
          workspaceCode: normalizedCode,
          workspaceName: form.workspaceName.trim(),
          description: form.description.trim(),
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal membuat workspace');
      }

      setForm(DEFAULT_FORM);
      setFormSuccess(`Workspace ${normalizedCode} berhasil dibuat.`);
      await loadWorkspaces(role, authId, workspaceCode);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal membuat workspace');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleSaveWorkspace(row: WorkspaceRow, nextIsActive?: boolean) {
    setActionError('');
    setActionSuccess('');
    setSavingByWorkspaceCode((prev) => ({ ...prev, [row.workspaceCode]: true }));

    try {
      const res = await fetch('/api/admin/workspaces', {
        method: 'PUT',
        headers: buildWorkspaceMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-workspace-update',
        }),
        body: JSON.stringify({
          workspaceCode: row.workspaceCode,
          workspaceName: (draftNameByWorkspaceCode[row.workspaceCode] || row.workspaceName).trim(),
          description: (draftDescriptionByWorkspaceCode[row.workspaceCode] || '').trim(),
          ...(typeof nextIsActive === 'boolean' ? { isActive: nextIsActive } : {}),
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal memperbarui workspace');
      }

      const item = payload?.item && typeof payload.item === 'object'
        ? mapWorkspace(payload.item as Record<string, unknown>)
        : null;

      if (item) {
        setRows((prev) =>
          prev.map((entry) => (entry.workspaceCode === item.workspaceCode ? item : entry))
        );
        setDraftNameByWorkspaceCode((prev) => ({
          ...prev,
          [item.workspaceCode]: item.workspaceName,
        }));
        setDraftDescriptionByWorkspaceCode((prev) => ({
          ...prev,
          [item.workspaceCode]: item.description,
        }));
      } else {
        await loadWorkspaces(role, authId, workspaceCode);
      }

      setActionSuccess(`Workspace ${row.workspaceCode} berhasil diperbarui.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal memperbarui workspace');
    } finally {
      setSavingByWorkspaceCode((prev) => ({ ...prev, [row.workspaceCode]: false }));
    }
  }

  function beginSoftDeleteWorkspace(row: WorkspaceRow) {
    setDeleteConfirmByWorkspaceCode((prev) => ({
      ...prev,
      [row.workspaceCode]: '',
    }));
    setDeleteReasonByWorkspaceCode((prev) => ({
      ...prev,
      [row.workspaceCode]: '',
    }));
    setActionError('');
    setActionSuccess('');
  }

  function cancelSoftDeleteWorkspace(row: WorkspaceRow) {
    setDeleteConfirmByWorkspaceCode((prev) => {
      const next = { ...prev };
      delete next[row.workspaceCode];
      return next;
    });
    setDeleteReasonByWorkspaceCode((prev) => {
      const next = { ...prev };
      delete next[row.workspaceCode];
      return next;
    });
  }

  async function handleSoftDeleteWorkspace(row: WorkspaceRow) {
    const confirmation = (deleteConfirmByWorkspaceCode[row.workspaceCode] || '').trim().toLowerCase();
    const reason = (deleteReasonByWorkspaceCode[row.workspaceCode] || '').trim();

    if (confirmation !== row.workspaceCode) {
      setActionError('Konfirmasi hapus harus sama dengan kode workspace.');
      setActionSuccess('');
      return;
    }

    if (reason.length < 6) {
      setActionError('Alasan hapus workspace minimal 6 karakter.');
      setActionSuccess('');
      return;
    }

    setActionError('');
    setActionSuccess('');
    setDeletingByWorkspaceCode((prev) => ({ ...prev, [row.workspaceCode]: true }));

    try {
      const res = await fetch('/api/admin/workspaces', {
        method: 'DELETE',
        headers: buildWorkspaceMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-workspace-delete',
        }),
        body: JSON.stringify({
          workspaceCode: row.workspaceCode,
          confirmWorkspaceCode: confirmation,
          reason,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal menghapus workspace');
      }

      setRows((prev) => prev.filter((entry) => entry.workspaceCode !== row.workspaceCode));
      cancelSoftDeleteWorkspace(row);
      const revokedCount = Number(payload?.revokedSessionCount ?? 0) || 0;
      setActionSuccess(
        revokedCount > 0
          ? `Workspace ${row.workspaceCode} berhasil dihapus. ${revokedCount} sesi aktif direvoke.`
          : `Workspace ${row.workspaceCode} berhasil dihapus dari daftar aktif.`
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal menghapus workspace');
      setActionSuccess('');
    } finally {
      setDeletingByWorkspaceCode((prev) => ({ ...prev, [row.workspaceCode]: false }));
    }
  }

  return (
    <div className="qa-admin-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Kelola workspace</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="qa-admin-icon-shell">
              <ShieldIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="qa-page-title text-[28px] leading-tight">Kelola workspace</h1>
              <p className="qa-page-subtitle mt-1 text-sm">
                Buat workspace baru, aktif/nonaktifkan, dan kelola metadata tanpa SQL manual.
              </p>
            </div>
          </div>
        </div>

        <div className="qa-topbar-right">
          <span className="qa-admin-mode-pill">
            <ShieldIcon className="h-3.5 w-3.5" />
            Hanya {SUPER_ADMIN_ROLE}
          </span>
        </div>
      </div>

      {isSuperAdmin ? null : (
        <div className="qa-admin-inline-alert is-error">
          <div className="flex items-start gap-3">
            <AlertIcon className="mt-0.5 h-5 w-5" />
            <div>
              <h2 className="text-base font-semibold">Akses ditolak</h2>
              <p className="mt-1 text-sm">
                Hanya {SUPER_ADMIN_ROLE} yang dapat mengelola lifecycle workspace.
              </p>
            </div>
          </div>
        </div>
      )}

      {isSuperAdmin ? (
        <section className="qa-panel mb-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
                  Registrasi workspace baru
                </h2>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                    pendingRows.length > 0 ? 'qa-admin-pill is-amber' : 'qa-admin-pill is-neutral'
                  }`}
                >
                  {pendingRows.length} menunggu
                </span>
              </div>
              <p className="qa-section-subtitle mt-1 text-sm">
                Registrasi mandiri masuk dalam keadaan terkunci. Setujui untuk mengaktifkan
                workspace &amp; akun admin-nya, atau tolak untuk membebaskan email &amp; kode workspace.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingMessage('');
                void loadPending(role, authId, workspaceCode);
              }}
              className="qa-history-secondary-btn inline-flex items-center justify-center rounded-[10px] px-3 py-2"
              aria-label="Refresh registrasi menunggu approval"
              disabled={pendingLoading}
            >
              <RefreshIcon className="h-4 w-4" />
            </button>
          </div>

          {pendingError ? (
            <ActionableErrorBox
              compact
              className="mt-4"
              title="Registrasi gagal diproses"
              message={pendingError}
            />
          ) : null}
          {pendingMessage ? (
            <div className="qa-admin-inline-alert is-success mt-4">{pendingMessage}</div>
          ) : null}

          {pendingLoading ? (
            <div className="qa-scenarios-empty-row mt-4">Memuat registrasi menunggu approval...</div>
          ) : pendingRows.length === 0 ? (
            <div className="qa-scenarios-empty-row mt-4">
              Tidak ada registrasi baru yang menunggu persetujuan.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {pendingRows.map((row) => {
                const isBusy = pendingBusyById[row.id] === true;
                const isRejectOpen = rejectOpenById[row.id] === true;
                return (
                  <article
                    key={row.id}
                    className="rounded-[14px] border border-[var(--qa-sage-100)] bg-white p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-[var(--qa-text-main)]">
                          {row.companyName || row.workspaceCode}
                        </div>
                        <div className="text-xs text-[var(--qa-text-muted)]">
                          Kode workspace:{' '}
                          <span className="font-semibold text-[var(--qa-text-sub)]">
                            {row.workspaceCode}
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-xs text-[var(--qa-text-muted)]">
                        Didaftarkan
                        <div className="font-medium text-[var(--qa-text-sub)]">
                          {formatDateTime(row.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--qa-text-muted)]">
                          Admin (login)
                        </div>
                        <div className="text-[var(--qa-text-main)]">{row.fullName || '-'}</div>
                        <div className="text-[var(--qa-text-sub)]">{row.email}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--qa-text-muted)]">
                          Kontak &amp; tujuan
                        </div>
                        <div className="text-[var(--qa-text-sub)]">
                          {row.whatsappNumber || 'WhatsApp: -'}
                        </div>
                        <div className="text-[var(--qa-text-sub)]">{row.useCase || 'Use case: -'}</div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleApproveRegistration(row);
                        }}
                        disabled={isBusy}
                        className="qa-admin-action-btn is-sage"
                      >
                        {isBusy ? 'Memproses...' : 'Setujui & aktifkan'}
                      </button>
                      {isRejectOpen ? null : (
                        <button
                          type="button"
                          onClick={() =>
                            setRejectOpenById((prev) => ({ ...prev, [row.id]: true }))
                          }
                          disabled={isBusy}
                          className="qa-admin-action-btn is-rose"
                        >
                          Tolak
                        </button>
                      )}
                    </div>

                    {isRejectOpen ? (
                      <div className="mt-3 rounded-[12px] border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] p-3">
                        <div className="text-xs font-semibold text-[var(--qa-rose-deep)]">
                          Tolak registrasi — email &amp; kode workspace akan dibebaskan
                        </div>
                        <textarea
                          value={rejectReasonById[row.id] || ''}
                          onChange={(event) =>
                            setRejectReasonById((prev) => ({
                              ...prev,
                              [row.id]: event.target.value,
                            }))
                          }
                          placeholder="Alasan penolakan (opsional, min. 3 karakter jika diisi)"
                          rows={2}
                          className="qa-admin-field mt-2 py-2 text-xs"
                          disabled={isBusy}
                        />
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRejectOpenById((prev) => {
                                const next = { ...prev };
                                delete next[row.id];
                                return next;
                              })
                            }
                            className="qa-history-secondary-btn rounded-[10px] px-3 py-1.5 text-xs"
                            disabled={isBusy}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleRejectRegistration(row);
                            }}
                            className="qa-admin-action-btn is-rose"
                            disabled={isBusy}
                          >
                            {isBusy ? 'Memproses...' : 'Konfirmasi tolak'}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      <div className="qa-admin-summary-grid">
        <article className="qa-admin-summary-card">
          <div className="qa-admin-summary-value">{rows.length}</div>
          <div className="qa-admin-summary-label">Total workspace</div>
        </article>
        <article className="qa-admin-summary-card is-sage">
          <div className="qa-admin-summary-value">
            {rows.filter((row) => row.isActive).length}
          </div>
          <div className="qa-admin-summary-label">Aktif</div>
        </article>
        <article className="qa-admin-summary-card is-mist">
          <div className="qa-admin-summary-value">
            {rows.filter((row) => !row.isActive).length}
          </div>
          <div className="qa-admin-summary-label">Tidak aktif</div>
        </article>
        <article className="qa-admin-summary-card is-amber">
          <div className="qa-admin-workspace-line">
            <span>{workspaceCode}</span>
          </div>
          <div className="qa-admin-summary-label">Workspace operator</div>
        </article>
      </div>

      <div className="qa-admin-layout">
        <section className="qa-history-list-shell">
          <div className="qa-scenarios-list-topbar">
            <div>
              <h2 className="qa-scenarios-list-title">Daftar workspace</h2>
              <p className="qa-scenarios-list-copy">
                Daftar workspace resmi yang bisa dipakai.
              </p>
            </div>

            <div className="flex gap-1 rounded-[10px] border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] p-1">
              {(['all', 'active', 'inactive'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`rounded-[8px] px-3 py-1.5 text-[12px] font-medium transition-colors ${statusFilter === f ? 'bg-white text-[var(--qa-text-main)] shadow-sm' : 'text-[var(--qa-text-light)] hover:text-[var(--qa-text-sub)]'}`}
                >
                  {f === 'all' ? `Semua (${rows.length})` : f === 'active' ? `Aktif (${rows.filter((r) => r.isActive).length})` : `Nonaktif (${rows.filter((r) => !r.isActive).length})`}
                </button>
              ))}
            </div>

            <div className="qa-admin-filter-grid">
              <div className="qa-history-search-wrap">
                <SearchIcon className="qa-history-search-icon h-4 w-4" />
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Cari workspace"
                  className="qa-history-search-input"
                />
              </div>
              <button
                onClick={() => {
                  setSearchTerm('');
                  setActionError('');
                  setActionSuccess('');
                  void loadWorkspaces(role, authId, workspaceCode);
                }}
                className="qa-history-secondary-btn inline-flex items-center justify-center rounded-[10px] px-3 py-2"
                aria-label="Refresh daftar workspace"
              >
                <RefreshIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {actionError ? (
            <ActionableErrorBox
              compact
              className="mx-5 mt-5"
              title="Aksi workspace belum berhasil"
              message={actionError}
            />
          ) : null}
          {actionSuccess ? (
            <div className="qa-admin-inline-alert is-success mx-5 mt-5">{actionSuccess}</div>
          ) : null}

          {loading ? (
            <div className="qa-scenarios-empty-row">Memuat workspace...</div>
          ) : loadError ? (
            <ActionableErrorBox
              className="m-5"
              title="Data workspace gagal dimuat"
              message={loadError}
              actions={[
                {
                  label: 'Muat ulang workspace',
                  variant: 'primary',
                  onClick: () => {
                    void loadWorkspaces(role, authId, workspaceCode);
                  },
                },
              ]}
            />
          ) : (
            <div className="qa-admin-table-wrap">
              <table className="qa-workspace-table w-full">
                <thead>
                  <tr className="qa-scenarios-row-header">
                    <th className="px-4 py-4 text-left">Kode login / nama workspace</th>
                    <th className="px-4 py-4 text-left">Deskripsi</th>
                    <th className="px-4 py-4 text-left">Status</th>
                    <th className="px-4 py-4 text-left">User</th>
                    <th className="px-4 py-4 text-left">Module</th>
                    <th className="px-4 py-4 text-left">Eksekusi</th>
                    <th className="px-4 py-4 text-left">Terakhir diubah</th>
                    <th className="px-4 py-4 text-left">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="qa-scenarios-empty-row">
                        Tidak ada workspace yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const isDeleteOpen =
                        Object.prototype.hasOwnProperty.call(
                          deleteConfirmByWorkspaceCode,
                          row.workspaceCode
                        );
                      const isDeleting = deletingByWorkspaceCode[row.workspaceCode] === true;
                      const deleteConfirmValue = deleteConfirmByWorkspaceCode[row.workspaceCode] || '';
                      const deleteReasonValue = deleteReasonByWorkspaceCode[row.workspaceCode] || '';
                      const confirmMatches =
                        deleteConfirmValue.trim().toLowerCase() === row.workspaceCode;
                      const reasonValid = deleteReasonValue.trim().length >= 6;

                      return (
                      <tr key={row.workspaceCode} className="qa-admin-row">
                        <td className="px-4 py-4 text-sm">
                          <div className="space-y-2">
                            <div>
                              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--qa-text-muted)]">
                                Kode workspace untuk login
                              </div>
                              <div className="font-semibold text-[var(--qa-text-main)]">
                                {row.workspaceCode}
                              </div>
                            </div>
                            <label className="block space-y-1">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--qa-text-muted)]">
                                Nama workspace
                              </span>
                              <input
                                value={draftNameByWorkspaceCode[row.workspaceCode] || row.workspaceName}
                                onChange={(event) =>
                                  setDraftNameByWorkspaceCode((prev) => ({
                                    ...prev,
                                    [row.workspaceCode]: event.target.value,
                                  }))
                                }
                                aria-label={`Nama workspace untuk kode ${row.workspaceCode}`}
                                className="qa-admin-inline-select w-full"
                              />
                            </label>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <textarea
                            value={draftDescriptionByWorkspaceCode[row.workspaceCode] || ''}
                            onChange={(event) =>
                              setDraftDescriptionByWorkspaceCode((prev) => ({
                                ...prev,
                                [row.workspaceCode]: event.target.value,
                              }))
                            }
                            rows={2}
                            className="qa-admin-inline-select w-full py-2"
                          />
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadgeClass(row.isActive)}`}
                          >
                            {row.isActive ? 'Aktif' : 'Tidak aktif'}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-right text-[var(--qa-text-sub)]">{row.userCount}</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
                              <div className="h-full rounded-full bg-[var(--qa-mist-400)]" style={{ width: `${Math.round((row.userCount / maxUserCount) * 100)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-right text-[var(--qa-text-sub)]">{row.moduleCount}</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
                              <div className="h-full rounded-full bg-[var(--qa-sage-400)]" style={{ width: `${Math.round((row.moduleCount / maxModuleCount) * 100)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-right text-[var(--qa-text-sub)]">{row.batchCount}</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
                              <div className="h-full rounded-full bg-[var(--qa-amber-deep)]" style={{ width: `${Math.round((row.batchCount / maxBatchCount) * 100)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm text-[var(--qa-text-sub)]">
                          {formatDateTime(row.updatedAt)}
                        </td>
                        <td className="px-4 py-4 text-sm">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void handleSaveWorkspace(row);
                              }}
                              disabled={
                                savingByWorkspaceCode[row.workspaceCode] === true ||
                                isDeleting
                              }
                              className="qa-admin-action-btn is-mist"
                            >
                              {savingByWorkspaceCode[row.workspaceCode] === true
                                ? 'Menyimpan...'
                                : 'Simpan perubahan workspace'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void handleSaveWorkspace(row, !row.isActive);
                              }}
                              disabled={
                                savingByWorkspaceCode[row.workspaceCode] === true ||
                                isDeleting
                              }
                              className={`qa-admin-action-btn ${row.isActive ? 'is-rose' : 'is-sage'}`}
                            >
                              {row.isActive ? 'Nonaktifkan workspace' : 'Aktifkan workspace'}
                            </button>
                            {isDeleteOpen ? (
                              <div className="mt-2 w-full rounded-[12px] border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] p-3">
                                <div className="text-xs font-semibold text-[var(--qa-rose-deep)]">
                                  Soft delete workspace
                                </div>
                                <p className="mt-1 text-[11px] leading-snug text-[var(--qa-rose-deep)]">
                                  Ini akan menonaktifkan semua user &amp; me-revoke sesi aktif workspace ini.
                                </p>
                                <label className="mt-2 block text-[11px] font-medium text-[var(--qa-rose-deep)]">
                                  Ketik kode workspace{' '}
                                  <span
                                    className="rounded bg-white/70 px-1.5 py-0.5 font-mono font-semibold tracking-wide"
                                    onClick={() =>
                                      setDeleteConfirmByWorkspaceCode((prev) => ({
                                        ...prev,
                                        [row.workspaceCode]: row.workspaceCode,
                                      }))
                                    }
                                    role="button"
                                    tabIndex={0}
                                    title="Klik untuk mengisi otomatis"
                                  >
                                    {row.workspaceCode}
                                  </span>{' '}
                                  untuk konfirmasi
                                </label>
                                <input
                                  value={deleteConfirmValue}
                                  onChange={(event) =>
                                    setDeleteConfirmByWorkspaceCode((prev) => ({
                                      ...prev,
                                      [row.workspaceCode]: event.target.value,
                                    }))
                                  }
                                  placeholder={`Ketik ${row.workspaceCode}`}
                                  className="qa-admin-field mt-1 h-9 text-xs"
                                  disabled={isDeleting}
                                  autoComplete="off"
                                />
                                {deleteConfirmValue.trim() && !confirmMatches ? (
                                  <div className="mt-1 text-[11px] text-[var(--qa-rose-deep)]">
                                    Kode belum cocok dengan{' '}
                                    <span className="font-mono font-semibold">{row.workspaceCode}</span>.
                                  </div>
                                ) : null}
                                <textarea
                                  value={deleteReasonValue}
                                  onChange={(event) =>
                                    setDeleteReasonByWorkspaceCode((prev) => ({
                                      ...prev,
                                      [row.workspaceCode]: event.target.value,
                                    }))
                                  }
                                  placeholder="Alasan hapus workspace (min. 6 karakter)"
                                  rows={2}
                                  className="qa-admin-field mt-2 py-2 text-xs"
                                  disabled={isDeleting}
                                />
                                {deleteReasonValue.trim() && !reasonValid ? (
                                  <div className="mt-1 text-[11px] text-[var(--qa-rose-deep)]">
                                    Alasan minimal 6 karakter.
                                  </div>
                                ) : null}
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => cancelSoftDeleteWorkspace(row)}
                                    className="qa-history-secondary-btn rounded-[10px] px-3 py-1.5 text-xs"
                                    disabled={isDeleting}
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void handleSoftDeleteWorkspace(row);
                                    }}
                                    className="qa-admin-action-btn is-rose"
                                    disabled={isDeleting || !confirmMatches || !reasonValid}
                                    title={
                                      !confirmMatches
                                        ? 'Ketik kode workspace persis untuk konfirmasi'
                                        : !reasonValid
                                          ? 'Isi alasan minimal 6 karakter'
                                          : undefined
                                    }
                                  >
                                    {isDeleting ? 'Menghapus...' : 'Konfirmasi hapus workspace'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => beginSoftDeleteWorkspace(row)}
                                disabled={
                                  savingByWorkspaceCode[row.workspaceCode] === true ||
                                  isDeleting
                                }
                                className="qa-admin-action-btn is-rose"
                              >
                                Hapus workspace
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="qa-panel qa-admin-form-panel p-6">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
              Buat workspace baru
            </h2>
            <p className="qa-section-subtitle mt-1 text-sm">
              Workspace baru akan menjadi ruang kerja resmi untuk pengaman login, manajemen user,
              dan pemisahan data client.
            </p>
          </div>

          <form onSubmit={handleCreateWorkspace} className="mt-6 space-y-5">
            <div>
              <label className="qa-admin-field-label">Kode workspace</label>
              <input
                value={form.workspaceCode}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, workspaceCode: event.target.value.toLowerCase() }))
                }
                placeholder="contoh: newclient"
                className="qa-admin-field"
              />
              <div className="qa-admin-helper-text mt-1">
                Gunakan huruf kecil/angka/underscore/dash.
              </div>
            </div>

            <div>
              <label className="qa-admin-field-label">Nama workspace</label>
              <input
                value={form.workspaceName}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, workspaceName: event.target.value }))
                }
                placeholder="Nama workspace"
                className="qa-admin-field"
              />
            </div>

            <div>
              <label className="qa-admin-field-label">Deskripsi</label>
              <textarea
                value={form.description}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, description: event.target.value }))
                }
                rows={4}
                placeholder="Catatan singkat penggunaan workspace"
                className="qa-admin-field py-3"
              />
            </div>

            {formError ? (
              <div className="qa-admin-inline-alert is-error">
                <div className="font-semibold">Gagal membuat workspace</div>
                <div className="mt-1">{formError}</div>
              </div>
            ) : null}

            {formSuccess ? (
              <div className="qa-admin-inline-alert is-success">
                <div className="flex items-start gap-2">
                  <CheckIcon className="mt-0.5 h-4 w-4" />
                  <div>
                    <div className="font-semibold">Berhasil</div>
                    <div className="mt-1">{formSuccess}</div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setForm(DEFAULT_FORM);
                  setFormError('');
                  setFormSuccess('');
                }}
                className="qa-history-secondary-btn rounded-[12px] px-4 py-2.5 text-sm font-medium"
                disabled={isCreating}
              >
                Kosongkan form
              </button>
              <button
                type="submit"
                className="qa-primary-btn inline-flex items-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold"
                disabled={isCreating || !isSuperAdmin}
              >
                <PlusIcon className="h-4 w-4" />
                {isCreating ? 'Membuat workspace...' : 'Buat workspace baru'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
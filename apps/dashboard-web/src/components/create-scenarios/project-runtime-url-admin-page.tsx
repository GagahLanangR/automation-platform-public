'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import {
  AlertIcon,
  CheckIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
  XIcon,
} from '@/components/common/icons';
import {
  getProjectRuntimeUrl,
  listProjectRuntimeUrlAuditLogs,
  listProjectRuntimeUrls,
  saveProjectRuntimeUrl,
  updateProjectRuntimeUrlStatus,
  validateProjectRuntimeUrlOverride,
} from '@/features/create-scenarios/services/create-scenarios-project-runtime-url-service';
import { deleteWorkerProject } from '@/features/create-scenarios/services/create-scenarios-workspace-service';
import type {
  ProjectRuntimeUrlAuditLogItem,
  ProjectRuntimeUrlListItem,
  ProjectRuntimeUrlListPagination,
  ProjectRuntimeUrlValidationState,
} from '@/features/create-scenarios/services/create-scenarios-service.types';
import { PROJECT_RUNTIME_URL_PRODUCTION_PARAMETER_KEY } from '@/features/create-scenarios/services/create-scenarios-service.types';
import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';
import {
  filterProjectRuntimeUrlAdminItems,
  getProjectRuntimeUrlNextOffset,
  PROJECT_RUNTIME_URL_ADMIN_PAGE_SIZE,
  summarizeProjectRuntimeUrlAdmin,
  type ProjectRuntimeUrlSourceFilter,
  type ProjectRuntimeUrlStatusFilter,
} from '@/components/create-scenarios/project-runtime-url-admin-flow';
import { DeleteProjectConfirmationModal } from '@/components/create-scenarios/delete-project-confirmation-modal';

import styles from './project-runtime-url-admin-page.module.css';

type WorkspaceOption = {
  workspaceCode: string;
  workspaceName: string;
  isActive: boolean;
};

type ValidationFeedback = {
  ok: boolean;
  message: string;
  validation?: ProjectRuntimeUrlValidationState;
};

const LOADING_ROW_COUNT = 6;

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatDate(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function sourceLabel(source: ProjectRuntimeUrlListItem['source']) {
  if (source === 'workspace_project_runtime_configs') return 'Project URLs';
  if (source === 'system_parameters') return 'System Parameters';
  if (source === 'worker_yaml') return 'Worker YAML';
  return 'Belum diset';
}

function sourceClass(source: ProjectRuntimeUrlListItem['source']) {
  if (source === 'workspace_project_runtime_configs') return styles.stored;
  if (source === 'empty') return styles.unset;
  return styles.fallback;
}

function statusLabel(status: ProjectRuntimeUrlListItem['status']) {
  if (status === 'active') return 'Aktif';
  if (status === 'inactive') return 'Nonaktif';
  if (status === 'fallback') return 'Fallback';
  return 'Belum diset';
}

function statusClass(status: ProjectRuntimeUrlListItem['status']) {
  if (status === 'active') return styles.active;
  if (status === 'inactive') return styles.inactive;
  if (status === 'fallback') return styles.warning;
  return styles.unset;
}

function validationLabel(item: ProjectRuntimeUrlListItem) {
  if (item.validation?.ok) return 'Aman';
  if (item.found || item.baseUrl) return 'Perlu dicek';
  return 'Belum ada URL';
}

function validationClass(item: ProjectRuntimeUrlListItem) {
  if (item.validation?.ok) return styles.active;
  if (item.found || item.baseUrl) return styles.warning;
  return styles.unset;
}

function normalizeWorkspaceRow(value: unknown): WorkspaceOption | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const workspaceCode = asText(row.workspaceCode ?? row.workspace_code);
  if (!workspaceCode) return null;
  return {
    workspaceCode,
    workspaceName: asText(row.workspaceName ?? row.workspace_name) || workspaceCode,
    isActive: typeof row.isActive === 'boolean' ? row.isActive : true,
  };
}

export default function ProjectRuntimeUrlAdminPage() {
  const [role, setRole] = useState('');
  const [sessionWorkspaceCode, setSessionWorkspaceCode] = useState('');
  const [selectedWorkspaceCode, setSelectedWorkspaceCode] = useState('');
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceOption[]>([]);
  const [items, setItems] = useState<ProjectRuntimeUrlListItem[]>([]);
  const [selectedProjectCode, setSelectedProjectCode] = useState('');
  const [draftBaseUrl, setDraftBaseUrl] = useState('');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<ProjectRuntimeUrlSourceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<ProjectRuntimeUrlStatusFilter>('all');
  const [pagination, setPagination] = useState<ProjectRuntimeUrlListPagination | undefined>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [statusChanging, setStatusChanging] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [deleteProjectConfirmation, setDeleteProjectConfirmation] = useState<{
    projectCode: string;
    value: string;
    error: string;
  } | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [validationFeedback, setValidationFeedback] = useState<ValidationFeedback | null>(null);
  // Production URL (parameter_key project.base_url.production) — managed separately
  // from the Staging URL above so the two never overwrite each other.
  const [prodUrl, setProdUrl] = useState('');
  const [prodVersion, setProdVersion] = useState<number | null>(null);
  const [prodLoading, setProdLoading] = useState(false);
  const [prodSaving, setProdSaving] = useState(false);
  const [prodValidating, setProdValidating] = useState(false);
  const [prodValidationFeedback, setProdValidationFeedback] = useState<ValidationFeedback | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditItems, setAuditItems] = useState<ProjectRuntimeUrlAuditLogItem[]>([]);

  const isSuperAdmin = isSuperAdminRole(role);
  const isAdmin = isAdminRole(role);

  async function loadWorkspaces(nextWorkspaceCode?: string) {
    const session = getStoredSession();
    const workspaceCode = asText(session?.workspaceCode);
    setRole(asText(session?.role));
    setSessionWorkspaceCode(workspaceCode);

    if (!isSuperAdminRole(session?.role)) {
      setWorkspaceOptions([
        {
          workspaceCode,
          workspaceName: workspaceCode || 'Workspace',
          isActive: true,
        },
      ]);
      setSelectedWorkspaceCode(nextWorkspaceCode || workspaceCode);
      return nextWorkspaceCode || workspaceCode;
    }

    const response = await fetch('/api/admin/workspaces', {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminHeaders(),
    });
    const payload = (await response.json()) as { items?: unknown[] };
    const workspaces = (Array.isArray(payload.items) ? payload.items : [])
      .map(normalizeWorkspaceRow)
      .filter((item): item is WorkspaceOption => item !== null && item.isActive);
    setWorkspaceOptions(workspaces);
    const preferred = nextWorkspaceCode || workspaceCode || workspaces[0]?.workspaceCode || '';
    setSelectedWorkspaceCode(preferred);
    return preferred;
  }

  async function loadUrls(workspaceCode: string, offset = pagination?.offset ?? 0) {
    if (!workspaceCode) return;
    setLoading(true);
    setMessage(null);
    const result = await listProjectRuntimeUrls({
      workspaceCode,
      limit: PROJECT_RUNTIME_URL_ADMIN_PAGE_SIZE,
      offset,
    });
    setLoading(false);
    if (!result.success) {
      setItems([]);
      setPagination(undefined);
      setMessage({
        type: 'error',
        text: result.error || 'Gagal membaca daftar URL project.',
      });
      return;
    }

    setItems(result.items);
    setPagination(result.pagination);
    setSelectedProjectCode((current) => {
      if (current && result.items.some((item) => item.projectCode === current)) return current;
      return result.items[0]?.projectCode || '';
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      const workspaceCode = await loadWorkspaces();
      if (!cancelled && workspaceCode) {
        await loadUrls(workspaceCode);
      } else if (!cancelled) {
        setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedItem = useMemo(
    () => items.find((item) => item.projectCode === selectedProjectCode) || null,
    [items, selectedProjectCode]
  );

  useEffect(() => {
    setDraftBaseUrl(selectedItem?.baseUrl || '');
    setValidationFeedback(null);
  }, [selectedItem?.projectCode, selectedItem?.baseUrl]);

  // Load the Production URL for the selected project (separate runtime-config key).
  useEffect(() => {
    const projectCode = selectedItem?.projectCode;
    setProdValidationFeedback(null);
    if (!projectCode) {
      setProdUrl('');
      setProdVersion(null);
      return;
    }
    let cancelled = false;
    setProdLoading(true);
    void getProjectRuntimeUrl({
      projectCode,
      workspaceCode: selectedWorkspaceCode,
      parameterKey: PROJECT_RUNTIME_URL_PRODUCTION_PARAMETER_KEY,
    })
      .then((result) => {
        if (cancelled) return;
        setProdUrl(result.success ? result.baseUrl || '' : '');
        setProdVersion(result.success ? result.version ?? null : null);
      })
      .finally(() => {
        if (!cancelled) setProdLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.projectCode, selectedWorkspaceCode]);

  const filteredItems = useMemo(() => {
    return filterProjectRuntimeUrlAdminItems(items, {
      search,
      sourceFilter,
      statusFilter,
    });
  }, [items, search, sourceFilter, statusFilter]);

  const stats = useMemo(
    () => summarizeProjectRuntimeUrlAdmin(items, pagination),
    [items, pagination]
  );
  const hasActiveFilter = Boolean(search.trim()) || sourceFilter !== 'all' || statusFilter !== 'all';
  const emptyProjectMessage = items.length === 0
    ? 'Belum ada project pada workspace ini.'
    : hasActiveFilter
      ? 'Tidak ada project yang cocok dengan pencarian atau filter ini.'
      : 'Belum ada project yang cocok dengan filter ini.';

  async function handleWorkspaceChange(workspaceCode: string) {
    setSelectedWorkspaceCode(workspaceCode);
    setSelectedProjectCode('');
    setItems([]);
    setPagination(undefined);
    setAuditItems([]);
    await loadUrls(workspaceCode, 0);
  }

  async function handleRefresh() {
    await loadUrls(selectedWorkspaceCode, pagination?.offset ?? 0);
  }

  async function handlePageChange(direction: 'previous' | 'next') {
    if (!pagination) return;
    const nextOffset = getProjectRuntimeUrlNextOffset(pagination, direction);
    setSelectedProjectCode('');
    setItems([]);
    await loadUrls(selectedWorkspaceCode, nextOffset);
  }

  async function handleValidate() {
    if (!selectedItem) return;
    setValidating(true);
    setValidationFeedback(null);
    setMessage(null);
    const result = await validateProjectRuntimeUrlOverride({
      projectCode: selectedItem.projectCode,
      baseUrl: draftBaseUrl,
      workspaceCode: selectedWorkspaceCode,
    });
    setValidating(false);
    if (!result.success) {
      setValidationFeedback({
        ok: false,
        message: result.error || 'URL project belum valid.',
        validation: result.validation,
      });
      return;
    }

    setValidationFeedback({
      ok: true,
      message: 'URL aman digunakan untuk Auto Scenario dan Validation Run.',
      validation: result.validation,
    });
  }

  async function handleSave() {
    if (!selectedItem) return;
    setSaving(true);
    setMessage(null);
    const result = await saveProjectRuntimeUrl({
      projectCode: selectedItem.projectCode,
      baseUrl: draftBaseUrl,
      expectedVersion: selectedItem.version,
      workspaceCode: selectedWorkspaceCode,
    });
    setSaving(false);
    if (!result.success) {
      setMessage({
        type: 'error',
        text: result.error || 'Gagal menyimpan URL project.',
      });
      return;
    }

    setMessage({ type: 'ok', text: 'URL project berhasil disimpan.' });
    await loadUrls(selectedWorkspaceCode, pagination?.offset ?? 0);
  }

  async function handleValidateProd() {
    if (!selectedItem) return;
    setProdValidating(true);
    setProdValidationFeedback(null);
    setMessage(null);
    const result = await validateProjectRuntimeUrlOverride({
      projectCode: selectedItem.projectCode,
      baseUrl: prodUrl,
      workspaceCode: selectedWorkspaceCode,
    });
    setProdValidating(false);
    setProdValidationFeedback({
      ok: result.success,
      message: result.success
        ? 'URL Production aman digunakan untuk Run Test environment Production.'
        : result.error || 'URL Production belum valid.',
      validation: result.validation,
    });
  }

  async function handleSaveProd() {
    if (!selectedItem) return;
    setProdSaving(true);
    setMessage(null);
    const result = await saveProjectRuntimeUrl({
      projectCode: selectedItem.projectCode,
      baseUrl: prodUrl,
      expectedVersion: prodVersion,
      workspaceCode: selectedWorkspaceCode,
      parameterKey: PROJECT_RUNTIME_URL_PRODUCTION_PARAMETER_KEY,
    });
    setProdSaving(false);
    if (!result.success) {
      setMessage({ type: 'error', text: result.error || 'Gagal menyimpan URL Production.' });
      return;
    }
    setProdUrl(result.baseUrl || prodUrl);
    setProdVersion(result.version ?? null);
    setMessage({ type: 'ok', text: 'URL Production berhasil disimpan.' });
  }

  async function handleStatusChange(nextStatus: 'active' | 'inactive') {
    if (!selectedItem || !selectedItem.id) return;
    if (
      nextStatus === 'inactive' &&
      !window.confirm('URL project akan dinonaktifkan. Auto Scenario akan memakai fallback jika tersedia. Lanjutkan?')
    ) {
      return;
    }

    setStatusChanging(true);
    setMessage(null);
    const result = await updateProjectRuntimeUrlStatus({
      projectCode: selectedItem.projectCode,
      status: nextStatus,
      expectedVersion: selectedItem.version,
      workspaceCode: selectedWorkspaceCode,
    });
    setStatusChanging(false);
    if (!result.success) {
      setMessage({
        type: 'error',
        text: result.error || 'Gagal mengubah status URL project.',
      });
      return;
    }

    setMessage({
      type: 'ok',
      text: nextStatus === 'active' ? 'URL project berhasil diaktifkan.' : 'URL project berhasil dinonaktifkan.',
    });
    await loadUrls(selectedWorkspaceCode, pagination?.offset ?? 0);
  }

  async function handleOpenAudit() {
    if (!selectedItem) return;
    setAuditOpen(true);
    setAuditLoading(true);
    const result = await listProjectRuntimeUrlAuditLogs({
      projectCode: selectedItem.projectCode,
      workspaceCode: selectedWorkspaceCode,
      limit: 50,
    });
    setAuditLoading(false);
    if (!result.success) {
      setAuditItems([]);
      setMessage({
        type: 'error',
        text: result.error || 'Gagal membaca audit URL project.',
      });
      return;
    }
    setAuditItems(result.items);
  }

  function handleDeleteProject() {
    if (!selectedItem || deletingProject) return;

    setMessage(null);
    setDeleteProjectConfirmation({
      projectCode: selectedItem.projectCode,
      value: '',
      error: '',
    });
  }

  async function confirmDeleteProject() {
    if (!deleteProjectConfirmation || deletingProject) return;

    const projectCode = deleteProjectConfirmation.projectCode;
    const confirmation = deleteProjectConfirmation.value.trim();
    if (confirmation !== projectCode) {
      setDeleteProjectConfirmation((current) =>
        current
          ? {
              ...current,
              error: 'Kode project tidak cocok. Penghapusan dibatalkan.',
            }
          : current
      );
      return;
    }

    setDeletingProject(true);
    setMessage(null);
    setDeleteProjectConfirmation(null);
    const result = await deleteWorkerProject({
      projectCode,
      confirmProjectCode: confirmation,
    });
    setDeletingProject(false);
    if (!result.success) {
      setMessage({
        type: 'error',
        text: result.error || 'Gagal menghapus project.',
      });
      return;
    }

    setSelectedProjectCode('');
    setAuditItems([]);
    setMessage({
      type: 'ok',
      text: `Project ${projectCode} berhasil dihapus.`,
    });
    await loadUrls(selectedWorkspaceCode, pagination?.offset ?? 0);
  }

  if (!isAdmin && role) {
    return (
      <section className={styles.page}>
        <div className={`${styles.message} ${styles.messageError}`}>
          Halaman Project URLs hanya bisa diakses oleh Admin, QA, dan Super Admin.
        </div>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <div className={styles.topline}>
        <div className={styles.breadcrumb}>
          <strong>Admin</strong>
          <span>/</span>
          <span>Create Scenarios</span>
          <span>/</span>
          <strong>Project URLs</strong>
        </div>
        <span className={styles.modeBadge}>
          <span className={`${styles.dot} ${styles.dotAmber}`} />
          Workspace-aware
        </span>
      </div>

      <header className={styles.header}>
        <div className={styles.headerIcon}>
          <SettingsIcon className="h-6 w-6" />
        </div>
        <div>
          <h1 className={styles.title}>Project URLs</h1>
          <p className={styles.subtitle}>
            Kelola URL utama tiap project agar Auto Scenario, validasi, dan worker tidak gagal karena URL kosong.
          </p>
        </div>
      </header>

      <div className={styles.stats}>
        <div className={styles.statCard}>
          <div className={styles.statNumber}>{stats.total}</div>
          <div className={styles.statLabel}>Total project</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statNumber}>{stats.active}</div>
          <div className={styles.statLabel}>URL aktif halaman ini</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statNumber}>{stats.fallback}</div>
          <div className={styles.statLabel}>Masih fallback</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statNumber}>{stats.needsAction}</div>
          <div className={styles.statLabel}>Perlu dicek halaman ini</div>
        </div>
      </div>

      <section className={styles.observabilityPanel}>
        <div className={styles.observabilityHeader}>
          <div>
            <h2>Observability Runtime URL</h2>
            <p>
              Pantau sumber URL dan hash aman per workspace tanpa membuka raw URL di layar atau log.
            </p>
          </div>
          <span className={styles.modeBadge}>
            {stats.visibleFrom}-{stats.visibleTo} / {stats.total} project
          </span>
        </div>
        <div className={styles.alertGrid}>
          {stats.alerts.map((alert) => (
            <div
              key={alert}
              className={`${styles.observabilityAlert} ${
                alert.includes('Semua URL') ? styles.observabilityOk : styles.observabilityWarn
              }`}
            >
              {alert}
            </div>
          ))}
        </div>
        <div className={styles.trendGrid}>
          {stats.trends.length > 0 ? (
            stats.trends.map((trend) => (
              <div key={`${trend.projectCode}:${trend.hashPrefix}`} className={styles.trendCard}>
                <span className={styles.mono}>{trend.projectCode}</span>
                <strong>{trend.hashPrefix}</strong>
                <small>
                  {sourceLabel(trend.source)} / {statusLabel(trend.status)}
                </small>
              </div>
            ))
          ) : (
            <div className={styles.emptyState}>
              Belum ada hash URL aman pada halaman ini. Simpan URL project untuk mulai memantau.
            </div>
          )}
        </div>
      </section>

      {message ? (
        <div
          className={`${styles.message} ${
            message.type === 'ok' ? styles.messageOk : styles.messageError
          }`}
        >
          {message.text}
        </div>
      ) : null}

      <div className={styles.layout}>
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <div className={styles.cardTitle}>Daftar URL project</div>
              <div className={styles.cardSub}>
                Scope: <span className={styles.mono}>{selectedWorkspaceCode || '-'}</span>
              </div>
            </div>
            {loading ? <span className={`${styles.chip} ${styles.fallback}`}>Memuat...</span> : null}
          </div>

          <div className={styles.filterBar}>
            <label className={styles.searchWrap}>
              <SearchIcon className={styles.searchIcon} />
              <span className={styles.srOnly}>Cari project atau URL</span>
              <input
                className={styles.input}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari project, kode, atau URL..."
              />
            </label>
            <select
              className={styles.select}
              value={sourceFilter}
              onChange={(event) =>
                setSourceFilter(event.target.value as ProjectRuntimeUrlSourceFilter)
              }
              aria-label="Filter sumber URL"
            >
              <option value="all">Semua sumber</option>
              <option value="workspace_project_runtime_configs">Project URLs</option>
              <option value="system_parameters">System Parameters</option>
              <option value="worker_yaml">Worker YAML</option>
              <option value="empty">Belum diset</option>
            </select>
            <select
              className={styles.select}
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as ProjectRuntimeUrlStatusFilter)
              }
              aria-label="Filter status URL"
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
              <option value="fallback">Fallback</option>
              <option value="unset">Belum diset</option>
            </select>
            <button
              className={styles.iconButton}
              onClick={handleRefresh}
              disabled={loading || !selectedWorkspaceCode}
              title="Refresh daftar URL project"
              type="button"
            >
              <RefreshIcon className="h-4 w-4" />
            </button>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table} aria-busy={loading}>
              <thead>
                <tr>
                  <th>Workspace</th>
                  <th>Project</th>
                  <th>Code</th>
                  <th>URL</th>
                  <th>Sumber</th>
                  <th>Status</th>
                  <th>Validasi</th>
                  <th>Diupdate</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: LOADING_ROW_COUNT }, (_, index) => (
                    <tr key={`project-url-loading-${index}`} className={styles.loadingRow}>
                      <td>
                        <span className={styles.skeletonPill} />
                      </td>
                      <td>
                        <span className={styles.skeletonLine} />
                      </td>
                      <td>
                        <span className={styles.skeletonPill} />
                      </td>
                      <td>
                        <span className={styles.skeletonUrl} />
                      </td>
                      <td>
                        <span className={styles.skeletonChip} />
                      </td>
                      <td>
                        <span className={styles.skeletonChip} />
                      </td>
                      <td>
                        <span className={styles.skeletonChip} />
                      </td>
                      <td>
                        <span className={styles.skeletonLine} />
                      </td>
                    </tr>
                  ))
                ) : filteredItems.map((item) => (
                  <tr
                    key={`${item.workspaceCode}:${item.projectCode}`}
                    className={item.projectCode === selectedProjectCode ? styles.selectedRow : ''}
                    onClick={() => setSelectedProjectCode(item.projectCode)}
                  >
                    <td className={styles.mono}>{item.workspaceCode}</td>
                    <td className={styles.mainText}>{item.projectName}</td>
                    <td className={styles.mono}>{item.projectCode}</td>
                    <td>
                      <span className={`${styles.mono} ${styles.urlText}`}>
                        {item.safePreview || item.baseUrl || '-'}
                      </span>
                    </td>
                    <td>
                      <span className={`${styles.chip} ${sourceClass(item.source)}`}>
                        {sourceLabel(item.source)}
                      </span>
                    </td>
                    <td>
                      <span className={`${styles.status} ${statusClass(item.status)}`}>
                        {statusLabel(item.status)}
                      </span>
                    </td>
                    <td>
                      <span className={`${styles.status} ${validationClass(item)}`}>
                        {validationLabel(item)}
                      </span>
                    </td>
                    <td>{formatDate(item.updatedAt || item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading ? (
              <div className={styles.loadingNotice} role="status" aria-live="polite">
                <span className={styles.spinner} />
                <span>Sedang memuat daftar URL project...</span>
              </div>
            ) : null}
            {!loading && filteredItems.length === 0 ? (
              <div className={styles.emptyState}>
                {emptyProjectMessage}
              </div>
            ) : null}
          </div>

          <div className={styles.paginationBar}>
            <span>
              Menampilkan {stats.visibleFrom}-{stats.visibleTo} dari {stats.total} project.
              Filter berlaku untuk halaman yang sedang dimuat.
            </span>
            <div className={styles.paginationActions}>
              <button
                className={`${styles.button} ${styles.outline}`}
                type="button"
                disabled={loading || !pagination?.hasPreviousPage}
                onClick={() => void handlePageChange('previous')}
              >
                Sebelumnya
              </button>
              <button
                className={`${styles.button} ${styles.outline}`}
                type="button"
                disabled={loading || !pagination?.hasNextPage}
                onClick={() => void handlePageChange('next')}
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>

        <aside className={`${styles.card} ${styles.formPanel}`}>
          <div className={styles.cardHeader}>
            <div>
              <div className={styles.cardTitle}>Detail URL project</div>
              <div className={styles.cardSub}>
                {selectedItem ? selectedItem.projectName : 'Pilih project dari tabel'}
              </div>
            </div>
          </div>

          <div className={styles.formSection}>
            <div className={styles.sectionTitle}>Identifikasi</div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-url-workspace">
                Workspace
              </label>
              <select
                id="project-url-workspace"
                className={styles.select}
                value={selectedWorkspaceCode}
                onChange={(event) => void handleWorkspaceChange(event.target.value)}
                disabled={!isSuperAdmin || loading}
              >
                {workspaceOptions.map((workspace) => (
                  <option key={workspace.workspaceCode} value={workspace.workspaceCode}>
                    {workspace.workspaceName} ({workspace.workspaceCode})
                  </option>
                ))}
              </select>
              {!isSuperAdmin ? (
                <div className={styles.hint}>
                  Admin dan QA hanya bisa mengelola workspace sendiri: {sessionWorkspaceCode || '-'}.
                </div>
              ) : null}
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-url-project">
                Project
              </label>
              <select
                id="project-url-project"
                className={styles.select}
                value={selectedProjectCode}
                onChange={(event) => setSelectedProjectCode(event.target.value)}
                disabled={loading || items.length === 0}
              >
                {items.map((item) => (
                  <option key={item.projectCode} value={item.projectCode}>
                    {item.projectName} ({item.projectCode})
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.metaGrid}>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Project code</div>
                <div className={styles.metaValue}>{selectedItem?.projectCode || '-'}</div>
              </div>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Module ID</div>
                <div className={styles.metaValue}>{selectedItem?.moduleId || '-'}</div>
              </div>
            </div>
          </div>

          <div className={styles.formSection}>
            <div className={styles.sectionTitle}>URL Staging (default)</div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-url-base">
                URL login/base URL (Staging)
              </label>
              <div className={styles.urlLine}>
                <input
                  id="project-url-base"
                  className={styles.input}
                  value={draftBaseUrl}
                  onChange={(event) => setDraftBaseUrl(event.target.value)}
                  placeholder="https://example.com/login"
                  disabled={loading || !selectedItem || saving}
                />
                <button
                  className={`${styles.button} ${styles.mist}`}
                  onClick={handleValidate}
                  disabled={loading || !selectedItem || !draftBaseUrl || validating}
                  type="button"
                >
                  {validating ? 'Mengecek...' : 'Cek URL'}
                </button>
              </div>
              <div className={styles.hint}>
                Hanya URL http/https yang aman untuk runtime yang bisa disimpan.
              </div>
              {validationFeedback ? (
                <div
                  className={`${styles.validationBox} ${
                    validationFeedback.ok ? styles.validationOk : styles.validationError
                  }`}
                >
                  {validationFeedback.ok ? (
                    <CheckIcon className="h-4 w-4" />
                  ) : (
                    <AlertIcon className="h-4 w-4" />
                  )}
                  <span>
                    {validationFeedback.message}
                    {validationFeedback.validation?.warnings.length ? (
                      <>
                        <br />
                        {validationFeedback.validation.warnings.join(' ')}
                      </>
                    ) : null}
                  </span>
                </div>
              ) : selectedItem?.warning ? (
                <div className={`${styles.validationBox} ${styles.validationWarn}`}>
                  {selectedItem.warning}
                </div>
              ) : null}
            </div>
          </div>

          <div className={styles.formSection}>
            <div className={styles.sectionTitle}>URL Production</div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="project-url-production">
                URL Production {prodLoading ? '(memuat...)' : ''}
              </label>
              <div className={styles.urlLine}>
                <input
                  id="project-url-production"
                  className={styles.input}
                  value={prodUrl}
                  onChange={(event) => setProdUrl(event.target.value)}
                  placeholder="https://app.production.com/login"
                  disabled={loading || !selectedItem || prodSaving || prodLoading}
                />
                <button
                  className={`${styles.button} ${styles.mist}`}
                  onClick={handleValidateProd}
                  disabled={loading || !selectedItem || !prodUrl || prodValidating}
                  type="button"
                >
                  {prodValidating ? 'Mengecek...' : 'Cek URL'}
                </button>
              </div>
              <div className={styles.hint}>
                Dipakai saat Run Test memilih environment <strong>Production</strong>. Jika kosong, run Production akan ditolak.
              </div>
              {prodValidationFeedback ? (
                <div
                  className={`${styles.validationBox} ${
                    prodValidationFeedback.ok ? styles.validationOk : styles.validationError
                  }`}
                >
                  {prodValidationFeedback.ok ? (
                    <CheckIcon className="h-4 w-4" />
                  ) : (
                    <AlertIcon className="h-4 w-4" />
                  )}
                  <span>
                    {prodValidationFeedback.message}
                    {prodValidationFeedback.validation?.warnings.length ? (
                      <>
                        <br />
                        {prodValidationFeedback.validation.warnings.join(' ')}
                      </>
                    ) : null}
                  </span>
                </div>
              ) : null}
              <button
                className={`${styles.button} ${styles.primary} ${styles.full}`}
                style={{ marginTop: 10 }}
                onClick={handleSaveProd}
                disabled={loading || !selectedItem || !prodUrl || prodSaving || prodLoading}
                type="button"
              >
                {prodSaving ? 'Menyimpan URL Production...' : 'Simpan URL Production'}
              </button>
            </div>
          </div>

          <div className={styles.formSection}>
            <div className={styles.sectionTitle}>Sumber & status</div>
            <div className={styles.metaGrid}>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Sumber URL</div>
                <div className={styles.metaValue}>
                  {selectedItem ? sourceLabel(selectedItem.source) : '-'}
                </div>
              </div>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Versi</div>
                <div className={styles.metaValue}>{selectedItem?.version ?? '-'}</div>
              </div>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Updated by</div>
                <div className={styles.metaValue}>{selectedItem?.updatedBy || '-'}</div>
              </div>
              <div className={styles.metaCell}>
                <div className={styles.metaKey}>Updated at</div>
                <div className={styles.metaValue}>{formatDate(selectedItem?.updatedAt)}</div>
              </div>
            </div>

            <div className={styles.field} style={{ marginTop: 12 }}>
              <div className={styles.toggleRow}>
                <input
                  className={styles.switch}
                  type="checkbox"
                  checked={selectedItem?.status === 'active'}
                  disabled={loading || !selectedItem?.id || statusChanging}
                  onChange={(event) =>
                    void handleStatusChange(event.target.checked ? 'active' : 'inactive')
                  }
                  aria-label="Aktifkan atau nonaktifkan URL project"
                />
                <div>
                  <div className={styles.mainText}>
                    {selectedItem?.status === 'active' ? 'URL aktif' : 'URL tidak aktif'}
                  </div>
                  <div className={styles.hint}>
                    Status hanya tersedia setelah URL disimpan sebagai Project URLs.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className={styles.ctaGrid}>
            <button
              className={`${styles.button} ${styles.primary} ${styles.full}`}
              onClick={handleSave}
              disabled={loading || !selectedItem || !draftBaseUrl || saving}
              type="button"
            >
              {saving ? 'Menyimpan URL...' : 'Simpan URL project'}
            </button>
            <button
              className={`${styles.button} ${styles.outline}`}
              onClick={handleOpenAudit}
              disabled={loading || !selectedItem}
              type="button"
            >
              Lihat audit URL
            </button>
            <button
              className={`${styles.button} ${styles.danger}`}
              onClick={handleDeleteProject}
              disabled={loading || !selectedItem || deletingProject}
              type="button"
            >
              <TrashIcon className="h-4 w-4" />
              {deletingProject ? 'Menghapus...' : 'Hapus project'}
            </button>
            <Link
              className={`${styles.button} ${styles.mist}`}
              href="/create-scenarios/auto-generator"
            >
              Buka Auto Scenario
            </Link>
          </div>
        </aside>
      </div>

      <DeleteProjectConfirmationModal
        open={Boolean(deleteProjectConfirmation)}
        projectCode={deleteProjectConfirmation?.projectCode || ''}
        value={deleteProjectConfirmation?.value || ''}
        error={deleteProjectConfirmation?.error}
        isDeleting={deletingProject}
        onChange={(value) =>
          setDeleteProjectConfirmation((current) =>
            current
              ? {
                  ...current,
                  value,
                  error: '',
                }
              : current
          )
        }
        onCancel={() => {
          if (deletingProject) return;
          setDeleteProjectConfirmation(null);
        }}
        onConfirm={() => void confirmDeleteProject()}
      />

      {auditOpen ? (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true">
          <div className={styles.modal}>
            <div className={styles.modalHeader}>
              <div>
                <div className={styles.cardTitle}>Audit URL project</div>
                <div className={styles.cardSub}>
                  {selectedItem?.projectName} ({selectedItem?.projectCode})
                </div>
              </div>
              <button
                className={styles.iconButton}
                onClick={() => setAuditOpen(false)}
                type="button"
                aria-label="Tutup audit URL"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className={styles.modalBody}>
              {auditLoading ? (
                <div className={styles.auditLoadingState} role="status" aria-live="polite">
                  <span className={styles.spinner} />
                  <span>Memuat riwayat perubahan URL project...</span>
                </div>
              ) : auditItems.length === 0 ? (
                <div className={styles.emptyState}>Belum ada audit untuk URL project ini.</div>
              ) : (
                <table className={styles.auditTable}>
                  <thead>
                    <tr>
                      <th>Aksi</th>
                      <th>Nilai lama</th>
                      <th>Nilai baru</th>
                      <th>Aktor</th>
                      <th>Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditItems.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className={`${styles.chip} ${styles.fallback}`}>
                            {item.action || '-'}
                          </span>
                        </td>
                        <td className={styles.mono}>{item.oldValuePreview || '-'}</td>
                        <td className={styles.mono}>{item.newValuePreview || '-'}</td>
                        <td>
                          <div>{item.actorId || '-'}</div>
                          <div className={styles.hint}>{item.actorRole || '-'}</div>
                        </td>
                        <td>{formatDate(item.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

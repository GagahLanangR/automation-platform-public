'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  FilterIcon,
  LockIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { isSuperAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type ScopeType = 'global' | 'module' | 'project';
type DataType = 'boolean' | 'number' | 'string' | 'json' | 'enum';
type ApplyMode = 'immediate' | 'next_run';
type StatusType = 'active' | 'inactive';

type SystemParameterItem = {
  id: string;
  key: string;
  label: string;
  scope: ScopeType;
  moduleCode: string | null;
  projectKey: string | null;
  currentValue: unknown;
  type: DataType;
  status: StatusType;
  updatedBy: string;
  updatedAt: string;
  lastChangeReason: string | null;
  lastChangedAt: string | null;
  isSecret: boolean;
  applyMode: ApplyMode;
};

type EditFormState = {
  label: string;
  scope: ScopeType;
  moduleCode: string;
  projectKey: string;
  valueInput: string;
  status: StatusType;
  applyMode: ApplyMode;
  isSecret: boolean;
  changeReason: string;
};

const PAGE_SIZE = 8;
const PLAYWRIGHT_BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
const INPUT_MODES = ['auto', 'payload_native', 'excel_legacy'] as const;
const CAPTURE_STORAGE_BACKENDS = ['local_disk', 's3', 'r2', 'blob'] as const;
const CAPTURE_CLEANUP_SCHEDULES = ['daily', 'weekly', 'monthly'] as const;
const CAPTURE_CLEANUP_MODES = ['hybrid', 'event_only', 'schedule_only'] as const;
const CAPTURE_CLEANUP_HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`) as string[];
const LOCKED_SCOPE: ScopeType = 'global';

function getParamCategory(key: string): 'run' | 'capture' | 'ai' | 'other' {
  if (key.startsWith('run.')) return 'run';
  if (key.startsWith('capture.')) return 'capture';
  if (key.startsWith('ai.')) return 'ai';
  return 'other';
}

const CRITICAL_PARAM_KEYS = new Set([
  'run.timeout',
  'run.retry_limit',
  'run.failure_rate_threshold',
  'run.max_concurrent',
]);

const PARAM_VALUE_HINTS: Record<string, string> = {
  'run.timeout': 'Dalam milidetik (ms). Rekomendasi: 30000–120000. Terlalu kecil → test false-fail.',
  'run.retry_limit': 'Jumlah retry per langkah. Rekomendasi: 1–3. Terlalu tinggi → bisa false-pass.',
  'run.failure_rate_threshold': 'Persentase 0–100. Test dianggap fail jika error rate ≥ nilai ini.',
  'run.max_concurrent': 'Maks skenario berjalan bersamaan. Sesuaikan kapasitas worker agar tidak false-fail.',
};

const CATEGORY_LABELS: Record<string, string> = {
  all: 'Semua',
  run: 'Eksekusi',
  capture: 'Tangkapan',
  ai: 'AI',
  other: 'Lainnya',
};

function scopeBadgeClass(scope: ScopeType) {
  if (scope === 'global') return 'qa-admin-pill is-sky';
  if (scope === 'module') return 'qa-admin-pill is-violet';
  return 'qa-admin-pill is-amber';
}

function typeBadgeClass(type: DataType) {
  if (type === 'boolean') return 'qa-admin-pill is-sage';
  if (type === 'number') return 'qa-admin-pill is-amber';
  if (type === 'string') return 'qa-admin-pill is-mist';
  if (type === 'json') return 'qa-admin-pill is-sky';
  return 'qa-admin-pill is-fuchsia';
}

function statusBadgeClass(status: StatusType) {
  if (status === 'active') return 'qa-admin-pill is-sage';
  return 'qa-admin-pill is-neutral';
}

function formatDateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function normalizeScope(value: unknown): ScopeType {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === 'module' || text === 'project') return text;
  return 'global';
}

function normalizeType(value: unknown): DataType {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === 'boolean' || text === 'number' || text === 'string' || text === 'json' || text === 'enum') return text;
  return 'string';
}

function normalizeStatus(value: unknown): StatusType {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return text === 'inactive' ? 'inactive' : 'active';
}

function normalizeApplyMode(value: unknown): ApplyMode {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return text === 'next_run' ? 'next_run' : 'immediate';
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

function formatValueForDisplay(value: unknown, valueType: DataType, isSecret: boolean): string {
  if (isSecret) return '********';

  if (valueType === 'boolean') {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    const normalized = String(value ?? '').trim().toLowerCase();
    return ['true', '1', 'yes', 'on'].includes(normalized) ? 'true' : 'false';
  }

  if (valueType === 'json') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value ?? '');
    }
  }

  return String(value ?? '');
}

function parseValueInput(valueInput: string, valueType: DataType): unknown {
  if (valueType === 'boolean') {
    const text = valueInput.trim().toLowerCase();
    return ['true', '1', 'yes', 'on'].includes(text);
  }

  if (valueType === 'number') {
    const parsed = Number(valueInput);
    if (!Number.isFinite(parsed)) {
      throw new Error('Value number tidak valid');
    }
    return parsed;
  }

  if (valueType === 'json') {
    try {
      return JSON.parse(valueInput);
    } catch {
      throw new Error('Value JSON tidak valid');
    }
  }

  return valueInput;
}

function mapApiItem(raw: Record<string, unknown>): SystemParameterItem {
  return {
    id: String(raw.id ?? ''),
    key: String(raw.key ?? ''),
    label: String(raw.label ?? ''),
    scope: normalizeScope(raw.scope),
    moduleCode: textOrNull(raw.moduleCode),
    projectKey: textOrNull(raw.projectKey),
    currentValue: raw.value,
    type: normalizeType(raw.valueType),
    status: normalizeStatus(raw.status),
    updatedBy: String(raw.updatedBy ?? 'system'),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
    lastChangeReason: textOrNull(raw.lastChangeReason),
    lastChangedAt: textOrNull(raw.lastChangedAt),
    isSecret: Boolean(raw.isSecret),
    applyMode: normalizeApplyMode(raw.applyMode),
  };
}

function buildInitialForm(item: SystemParameterItem): EditFormState {
  return {
    label: item.label,
    scope: item.scope,
    moduleCode: item.moduleCode ?? '',
    projectKey: item.projectKey ?? '',
    valueInput: formatValueForDisplay(item.currentValue, item.type, false),
    status: item.status,
    applyMode: item.applyMode,
    isSecret: item.isSecret,
    changeReason: '',
  };
}

function buildAdminHeadersFromSession(options: { mutation?: boolean } = {}) {
  const session = getStoredSession();
  return {
    ...(options.mutation
      ? buildMutationHeaders({ idempotencyPrefix: 'system-parameter-save' })
      : {}),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

export default function SystemParametersPage() {
  const [role, setRole] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [rows, setRows] = useState<SystemParameterItem[]>([]);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<SystemParameterItem | null>(null);
  const [formState, setFormState] = useState<EditFormState | null>(null);
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | ScopeType>('all');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StatusType>('all');
  const [sortBy, setSortBy] = useState<'updated_desc' | 'key_asc'>('updated_desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'run' | 'capture' | 'ai' | 'other'>('all');

  const isSuperAdmin = isSuperAdminRole(role);
  const showPermissionState = !isSuperAdmin;

  async function loadSystemParameters() {
    setIsLoading(true);
    setLoadError('');

    try {
      const res = await fetch('/api/system-parameters', {
        method: 'GET',
        headers: buildAdminHeadersFromSession(),
      });
      const payload = await res.json();

      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal memuat parameter sistem');
      }

      const itemsRaw = Array.isArray(payload?.items) ? payload.items : [];
      const mapped = itemsRaw
        .filter((item: unknown) => item && typeof item === 'object')
        .map((item: unknown) => mapApiItem(item as Record<string, unknown>));

      setRows(mapped);
    } catch (error) {
      setRows([]);
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat parameter sistem');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    setRole(getStoredSession()?.role || '');
    if (isSuperAdminRole(getStoredSession()?.role || '')) {
      loadSystemParameters();
      return;
    }
    setRows([]);
    setLoadError('');
    setIsLoading(false);
  }, []);

  const moduleOptions = useMemo(() => {
    const values = Array.from(
      new Set(
        rows
          .map((item) => item.scope === 'module' ? item.moduleCode : null)
          .filter((value): value is string => Boolean(value))
      )
    );
    return ['all', ...values.sort((a, b) => a.localeCompare(b))];
  }, [rows]);

  const filteredRows = useMemo(() => {
    let result = rows.filter((item) => {
      const search = searchTerm.trim().toLowerCase();
      const moduleOrProject =
        item.scope === 'module'
          ? (item.moduleCode ?? '-')
          : item.scope === 'project'
            ? (item.projectKey ?? '-')
            : '-';

      const matchesSearch =
        !search ||
        item.key.toLowerCase().includes(search) ||
        item.label.toLowerCase().includes(search);
      const matchesScope = scopeFilter === 'all' || item.scope === scopeFilter;
      const matchesModule = moduleFilter === 'all' || moduleOrProject === moduleFilter;
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      const matchesCategory = categoryFilter === 'all' || getParamCategory(item.key) === categoryFilter;
      return matchesSearch && matchesScope && matchesModule && matchesStatus && matchesCategory;
    });

    result =
      sortBy === 'key_asc'
        ? [...result].sort((a, b) => a.key.localeCompare(b.key))
        : [...result].sort(
            (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );

    return result;
  }, [rows, searchTerm, scopeFilter, moduleFilter, statusFilter, sortBy, categoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pageRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const allChecked =
    pageRows.length > 0 && pageRows.every((item) => selectedRows.includes(item.id));

  useEffect(() => {
    setCurrentPage(1);
    setSelectedRows([]);
  }, [searchTerm, scopeFilter, moduleFilter, statusFilter, sortBy, categoryFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!isEditModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsEditModalOpen(false);
        setEditingRow(null);
        setFormState(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditModalOpen]);

  const totalCount = rows.length;
  const activeCount = rows.filter((item) => item.status === 'active').length;
  const inactiveCount = rows.filter((item) => item.status === 'inactive').length;
  const secretCount = rows.filter((item) => item.isSecret).length;

  function toggleAllCurrentPage() {
    if (allChecked) {
      setSelectedRows((prev) =>
        prev.filter((id) => !pageRows.some((item) => item.id === id))
      );
      return;
    }

    setSelectedRows(Array.from(new Set([...selectedRows, ...pageRows.map((item) => item.id)])));
  }

  function toggleRow(id: string) {
    setSelectedRows((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]
    );
  }

  function openEdit(row: SystemParameterItem) {
    if (row.scope !== LOCKED_SCOPE) {
      return;
    }
    setEditingRow(row);
    setFormState(buildInitialForm(row));
    setSaveError('');
    setIsEditModalOpen(true);
  }

  function closeEdit() {
    setIsEditModalOpen(false);
    setEditingRow(null);
    setFormState(null);
    setSaveError('');
    setIsSaving(false);
  }

  function updateForm<K extends keyof EditFormState>(key: K, value: EditFormState[K]) {
    setFormState((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function saveEdit() {
    if (!editingRow || !formState) return;

    if (editingRow.scope !== LOCKED_SCOPE) {
      setSaveError('Scope selain global dikunci. Gunakan script SQL jika memang perlu perubahan.');
      return;
    }

    let parsedValue: unknown;
    try {
      parsedValue = parseValueInput(formState.valueInput, editingRow.type);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Value tidak valid');
      return;
    }

    const session = getStoredSession();
    const updatedBy = session?.authId || session?.loginId || 'admin';

    setIsSaving(true);
    setSaveError('');

    try {
      const res = await fetch('/api/system-parameters', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...buildAdminHeadersFromSession({ mutation: true }),
        },
        body: JSON.stringify({
          key: editingRow.key,
          label: formState.label.trim() || editingRow.key,
          scope: LOCKED_SCOPE,
          moduleCode: null,
          projectKey: null,
          value: parsedValue,
          valueType: editingRow.type,
          status: formState.status,
          applyMode: formState.applyMode,
          isSecret: formState.isSecret,
          updatedBy,
          changeReason: formState.changeReason.trim() || null,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(payload?.error || 'Gagal menyimpan parameter sistem');
      }

      await loadSystemParameters();
      closeEdit();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Gagal menyimpan parameter sistem');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="qa-params-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Parameter sistem</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="qa-admin-icon-shell">
              <SettingsIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="qa-page-title text-[28px] leading-tight">Parameter sistem</h1>
              <p className="qa-page-subtitle mt-1 text-sm">
                Konfigurasi runtime global. Scope module dan project tetap terkunci dari UI.
              </p>
            </div>
          </div>
        </div>

        <div className="qa-topbar-right">
          <span className="qa-admin-mode-pill">
            <ShieldIcon className="h-3.5 w-3.5" />
            {isSuperAdmin ? 'Mode Super Admin' : 'Terkunci'}
          </span>
        </div>
      </div>

      <div className="qa-params-note-bar">
        <span className="qa-admin-pill is-neutral inline-flex px-2.5 py-1 text-xs font-semibold">
          Katalog key tetap
        </span>
        <span className="qa-admin-pill is-sky inline-flex px-2.5 py-1 text-xs font-semibold">
          Hanya edit
        </span>
      </div>

      <div className="qa-admin-summary-grid">
        <article className="qa-admin-summary-card">
          <div className="qa-admin-summary-value">{totalCount}</div>
          <div className="qa-admin-summary-label">Total parameter</div>
        </article>
        <article className="qa-admin-summary-card is-sage">
          <div className="qa-admin-summary-value">{activeCount}</div>
          <div className="qa-admin-summary-label">Aktif</div>
        </article>
        <article className="qa-admin-summary-card is-mist">
          <div className="qa-admin-summary-value">{inactiveCount}</div>
          <div className="qa-admin-summary-label">Tidak aktif</div>
        </article>
        <article className="qa-admin-summary-card is-amber">
          <div className="qa-admin-workspace-line">
            <span>{secretCount}</span>
            <LockIcon className="h-5 w-5" />
          </div>
          <div className="qa-admin-summary-label">Nilai rahasia</div>
        </article>
      </div>

      {showPermissionState ? (
        <ActionableErrorBox
          title="Akses ditolak"
          message="Akun ini tidak memiliki izin untuk mengakses halaman parameter sistem."
        />
      ) : null}

      <section className="qa-history-list-shell">
        <div className="qa-scenarios-list-topbar">
          <div>
            <h2 className="qa-scenarios-list-title">Katalog parameter</h2>
            <p className="qa-scenarios-list-copy">
              Pencarian, filter, dan edit parameter tetap mengikuti alur existing.
            </p>
          </div>

          <div className="qa-params-filter-grid">
            <div className="qa-history-search-wrap">
              <SearchIcon className="qa-history-search-icon h-4 w-4" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari key atau label..."
                className="qa-history-search-input"
              />
            </div>
            <div className="qa-params-filter-inline">
              <FilterIcon className="h-4 w-4 text-[var(--qa-text-light)]" />
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as 'all' | ScopeType)}
                className="qa-history-select"
              >
                <option value="all">Semua scope</option>
                <option value="global">Global</option>
              </select>
              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className="qa-history-select"
              >
                <option value="all">Semua module</option>
                {moduleOptions
                  .filter((v) => v !== 'all')
                  .map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | StatusType)}
                className="qa-history-select"
              >
                <option value="all">Semua status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Tidak aktif</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'updated_desc' | 'key_asc')}
                className="qa-history-select"
              >
                <option value="updated_desc">Urutkan: terakhir diubah</option>
                <option value="key_asc">Urutkan: key</option>
              </select>
              <button
                className="qa-history-secondary-btn inline-flex items-center justify-center rounded-[10px] px-3 py-2"
                onClick={loadSystemParameters}
                title="Refresh daftar parameter"
              >
                <RefreshIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--qa-sage-100)] px-5 py-3">
          {(['all', 'run', 'capture', 'ai', 'other'] as const).map((cat) => {
            const count =
              cat === 'all'
                ? rows.length
                : rows.filter((r) => getParamCategory(r.key) === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[var(--qa-text-main)] text-white'
                    : 'bg-[var(--qa-sage-soft)] text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-100)]'
                }`}
              >
                {CATEGORY_LABELS[cat]}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    categoryFilter === cat
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--qa-text-light)]/10 text-[var(--qa-text-light)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <div className="qa-scenarios-empty-row">Memuat parameter sistem...</div>
        ) : loadError ? (
          <ActionableErrorBox
            className="m-5"
            title="Parameter sistem gagal dimuat"
            message={loadError}
            actions={[
              {
                label: 'Muat ulang parameter',
                variant: 'primary',
                onClick: loadSystemParameters,
              },
            ]}
          />
        ) : (
          <>
            <div className="qa-admin-table-wrap">
              <table className="qa-params-table w-full">
                <thead>
                  <tr className="qa-scenarios-row-header">
                    <th className="w-10 px-4 py-4 text-left">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={toggleAllCurrentPage}
                        className="qa-scenarios-checkbox h-4 w-4"
                      />
                    </th>
                    <th className="px-4 py-4 text-left">Key</th>
                    <th className="px-4 py-4 text-left">Label</th>
                    <th className="px-4 py-4 text-left">Scope</th>
                    <th className="px-4 py-4 text-left">Module/Project</th>
                    <th className="px-4 py-4 text-left">Nilai saat ini</th>
                    <th className="px-4 py-4 text-left">Type</th>
                    <th className="px-4 py-4 text-left">Status</th>
                    <th className="px-4 py-4 text-left">Diubah oleh</th>
                    <th className="px-4 py-4 text-left">Terakhir diubah</th>
                    <th className="px-4 py-4 text-left">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="qa-scenarios-empty-row">
                        Tidak ada parameter yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((item) => {
                      const moduleOrProject =
                        item.scope === 'module'
                          ? item.moduleCode || '-'
                          : item.scope === 'project'
                            ? item.projectKey || '-'
                            : '-';

                      return (
                        <tr key={item.id} className="qa-admin-row">
                          <td className="px-4 py-4">
                            <input
                              type="checkbox"
                              checked={selectedRows.includes(item.id)}
                              onChange={() => toggleRow(item.id)}
                              className="qa-scenarios-checkbox h-4 w-4"
                            />
                          </td>
                          <td className="px-4 py-4 text-sm">
                            <div className="font-semibold text-[var(--qa-text-main)]">{item.key}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              <span
                                className={`qa-admin-pill inline-flex px-1.5 py-0.5 text-[10px] ${
                                  getParamCategory(item.key) === 'run'
                                    ? 'is-sky'
                                    : getParamCategory(item.key) === 'capture'
                                      ? 'is-violet'
                                      : getParamCategory(item.key) === 'ai'
                                        ? 'is-amber'
                                        : 'is-neutral'
                                }`}
                              >
                                {CATEGORY_LABELS[getParamCategory(item.key)]}
                              </span>
                              {CRITICAL_PARAM_KEYS.has(item.key) ? (
                                <span className="qa-admin-pill is-rose inline-flex px-1.5 py-0.5 text-[10px]">
                                  ⚠ Kritis
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--qa-text-main)]">
                            <div className="font-medium">{item.label}</div>
                            <div className="text-xs text-[var(--qa-text-light)]">
                              {item.applyMode === 'immediate' ? 'langsung aktif' : 'aktif di run berikutnya'}
                            </div>
                          </td>
                          <td className="px-4 py-4 text-sm">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${scopeBadgeClass(item.scope)}`}
                            >
                              {item.scope}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--qa-text-sub)]">
                            {moduleOrProject}
                          </td>
                          <td className="px-4 py-4 text-sm font-medium text-[var(--qa-text-main)]">
                            {formatValueForDisplay(item.currentValue, item.type, item.isSecret)}
                          </td>
                          <td className="px-4 py-4 text-sm">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${typeBadgeClass(item.type)}`}
                            >
                              {item.type}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-sm">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadgeClass(item.status)}`}
                            >
                              {item.status === 'active' ? 'Aktif' : 'Tidak aktif'}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--qa-text-sub)]">
                            {item.updatedBy}
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--qa-text-sub)]">
                            {formatDateLabel(item.updatedAt)}
                          </td>
                          <td className="px-4 py-4 text-sm">
                            <button
                              className="qa-admin-action-btn is-mist"
                              onClick={() => openEdit(item)}
                              disabled={showPermissionState || item.scope !== LOCKED_SCOPE}
                            >
                              {item.scope === LOCKED_SCOPE ? 'Edit parameter' : 'Hanya bisa diubah dari global'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="qa-history-pagination">
              <div className="qa-history-pagination-text">
                Halaman {currentPage} dari {totalPages} - {filteredRows.length} parameter
              </div>
              <div className="flex items-center gap-2">
                <button
                  className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:opacity-40"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage <= 1}
                >
                  Sebelumnya
                </button>
                <span className="qa-admin-page-pill">{currentPage}</span>
                <button
                  className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:opacity-40"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={currentPage >= totalPages}
                >
                  Berikutnya
                </button>
                <button
                  className="qa-history-secondary-btn rounded-[10px] px-3 py-2"
                  onClick={() => {
                    setSearchTerm('');
                    setScopeFilter('all');
                    setModuleFilter('all');
                    setStatusFilter('all');
                    setSortBy('updated_desc');
                    setCategoryFilter('all');
                    setCurrentPage(1);
                  }}
                  aria-label="Reset filter parameter"
                >
                  <RefreshIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {isEditModalOpen && editingRow && formState ? (
        <div className="qa-admin-modal-backdrop" onClick={closeEdit}>
          <div className="qa-admin-modal-card qa-params-modal-card" onClick={(event) => event.stopPropagation()}>
            <h2 className="text-xl font-bold text-[var(--qa-text-main)]">Edit parameter</h2>
            <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
              Perubahan disimpan ke database lewat API.
            </p>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="qa-admin-field-label">Key parameter</label>
                <div className="qa-admin-static-field font-mono">{editingRow.key}</div>
              </div>

              <div className="md:col-span-2">
                <label className="qa-admin-field-label">Label</label>
                <input
                  className="qa-admin-field"
                  value={formState.label}
                  onChange={(e) => updateForm('label', e.target.value)}
                />
              </div>

              <div>
                <label className="qa-admin-field-label">Scope</label>
                <div className="qa-admin-static-field">
                  global (terkunci)
                </div>
              </div>

              <div>
                <label className="qa-admin-field-label">Type</label>
                <div className="qa-admin-static-field">{editingRow.type}</div>
              </div>

              <div className="md:col-span-2">
                <label className="qa-admin-field-label">Nilai</label>
                {editingRow.key === 'run.browser' ? (
                  <select
                    className="qa-admin-field"
                    value={PLAYWRIGHT_BROWSERS.includes(formState.valueInput as (typeof PLAYWRIGHT_BROWSERS)[number]) ? formState.valueInput : 'chromium'}
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {PLAYWRIGHT_BROWSERS.map((browser) => (
                      <option key={browser} value={browser}>
                        {browser}
                      </option>
                    ))}
                  </select>
                ) : editingRow.key === 'run.input_mode' ? (
                  <select
                    className="qa-admin-field"
                    value={INPUT_MODES.includes(formState.valueInput as (typeof INPUT_MODES)[number]) ? formState.valueInput : 'auto'}
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {INPUT_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </select>
                ) : editingRow.key === 'capture.storage_backend' ? (
                  <select
                    className="qa-admin-field"
                    value={
                      CAPTURE_STORAGE_BACKENDS.includes(
                        formState.valueInput as (typeof CAPTURE_STORAGE_BACKENDS)[number]
                      )
                        ? formState.valueInput
                        : 'local_disk'
                    }
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {CAPTURE_STORAGE_BACKENDS.map((backend) => (
                      <option key={backend} value={backend}>
                        {backend}
                      </option>
                    ))}
                  </select>
                ) : editingRow.key === 'capture.cleanup_schedule' ? (
                  <select
                    className="qa-admin-field"
                    value={
                      CAPTURE_CLEANUP_SCHEDULES.includes(
                        formState.valueInput as (typeof CAPTURE_CLEANUP_SCHEDULES)[number]
                      )
                        ? formState.valueInput
                        : 'weekly'
                    }
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {CAPTURE_CLEANUP_SCHEDULES.map((schedule) => (
                      <option key={schedule} value={schedule}>
                        {schedule}
                      </option>
                    ))}
                  </select>
                ) : editingRow.key === 'capture.cleanup_mode' ? (
                  <select
                    className="qa-admin-field"
                    value={
                      CAPTURE_CLEANUP_MODES.includes(
                        formState.valueInput as (typeof CAPTURE_CLEANUP_MODES)[number]
                      )
                        ? formState.valueInput
                        : 'hybrid'
                    }
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {CAPTURE_CLEANUP_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </select>
                ) : editingRow.key === 'capture.cleanup_hour_local' ? (
                  <select
                    className="qa-admin-field"
                    value={
                      CAPTURE_CLEANUP_HOURS.includes(formState.valueInput)
                        ? formState.valueInput
                        : '02:00'
                    }
                    onChange={(e) => updateForm('valueInput', e.target.value)}
                  >
                    {CAPTURE_CLEANUP_HOURS.map((hour) => (
                      <option key={hour} value={hour}>
                        {hour}
                      </option>
                    ))}
                  </select>
                ) : editingRow.type === 'boolean' ? (
                  <select className="qa-admin-field" value={formState.valueInput.toLowerCase() === 'true' ? 'true' : 'false'} onChange={(e) => updateForm('valueInput', e.target.value)}>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <input className="qa-admin-field" value={formState.valueInput} onChange={(e) => updateForm('valueInput', e.target.value)} />
                )}
                {PARAM_VALUE_HINTS[editingRow.key] ? (
                  <div
                    className={`mt-2 rounded-[10px] px-3 py-2 text-xs ${
                      CRITICAL_PARAM_KEYS.has(editingRow.key)
                        ? 'bg-[var(--qa-rose-soft)] text-[var(--qa-rose-deep)]'
                        : 'bg-[var(--qa-mist-soft)] text-[var(--qa-text-sub)]'
                    }`}
                  >
                    {CRITICAL_PARAM_KEYS.has(editingRow.key) ? '⚠ ' : 'ℹ '}
                    {PARAM_VALUE_HINTS[editingRow.key]}
                  </div>
                ) : null}
              </div>

              <div>
                <label className="qa-admin-field-label">Status</label>
                <select className="qa-admin-field" value={formState.status} onChange={(e) => updateForm('status', e.target.value as StatusType)}>
                  <option value="active">aktif</option>
                  <option value="inactive">tidak aktif</option>
                </select>
              </div>

              <div>
                <label className="qa-admin-field-label">Waktu penerapan</label>
                <select className="qa-admin-field" value={formState.applyMode} onChange={(e) => updateForm('applyMode', e.target.value as ApplyMode)}>
                  <option value="immediate">langsung diterapkan</option>
                  <option value="next_run">diterapkan di run berikutnya</option>
                </select>
              </div>

              <div className="md:col-span-2 qa-admin-checkbox-card">
                <label className="flex items-center gap-3">
                  <input id="is-secret" type="checkbox" checked={formState.isSecret} onChange={(e) => updateForm('isSecret', e.target.checked)} className="qa-scenarios-checkbox h-4 w-4" />
                  <span className="text-sm text-[var(--qa-text-main)]">Sembunyikan nilai sebagai secret di UI</span>
                </label>
              </div>

              <div className="md:col-span-2">
                <label className="qa-admin-field-label">Alasan perubahan (opsional)</label>
                <textarea className="qa-admin-field min-h-[88px] py-3" value={formState.changeReason} onChange={(e) => updateForm('changeReason', e.target.value)} />
              </div>

              <div className="md:col-span-2">
                <label className="qa-admin-field-label">Alasan perubahan terakhir</label>
                <div className="qa-admin-static-field">
                  {editingRow.lastChangeReason || '-'}
                  {editingRow.lastChangedAt ? (
                    <span className="ml-2 text-xs text-[var(--qa-text-light)]">
                      ({formatDateLabel(editingRow.lastChangedAt)})
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {saveError ? (
              <ActionableErrorBox
                compact
                className="mt-4"
                title="Parameter belum tersimpan"
                message={saveError}
              />
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button className="qa-history-secondary-btn rounded-[12px] px-4 py-2 text-sm font-medium" onClick={closeEdit} disabled={isSaving}>Batal</button>
              <button className="qa-primary-btn rounded-[12px] px-4 py-2 text-sm font-semibold disabled:opacity-60" onClick={saveEdit} disabled={isSaving || showPermissionState}>{isSaving ? 'Menyimpan parameter...' : 'Simpan parameter'}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

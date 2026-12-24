'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

// ── sessionStorage helpers ──────────────────────────────────────────────────

const MODULES_CACHE_KEY = 'tc_modules_v1';
const LAST_MODULE_KEY = 'tc_last_module_v1';
const MODULES_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function readCachedModules(): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(MODULES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { modules: string[]; ts: number };
    if (!Array.isArray(parsed?.modules) || Date.now() - (parsed.ts ?? 0) > MODULES_CACHE_TTL_MS) {
      sessionStorage.removeItem(MODULES_CACHE_KEY);
      return null;
    }
    return parsed.modules;
  } catch {
    return null;
  }
}

function writeCachedModules(modules: string[]): void {
  try {
    sessionStorage.setItem(MODULES_CACHE_KEY, JSON.stringify({ modules, ts: Date.now() }));
  } catch { /* quota exceeded or storage unavailable */ }
}

function readLastModule(): string {
  if (typeof window === 'undefined') return '';
  try { return sessionStorage.getItem(LAST_MODULE_KEY) ?? ''; } catch { return ''; }
}

function writeLastModule(module: string): void {
  try {
    if (module) sessionStorage.setItem(LAST_MODULE_KEY, module);
    else sessionStorage.removeItem(LAST_MODULE_KEY);
  } catch { /* ignore */ }
}

import {
  FilterIcon,
  PlayIcon,
  RefreshIcon,
  SearchIcon,
} from '@/components/common/icons';
import { fetchTestScenariosData } from '@/features/test-cases/services/test-cases-service';
import type { TestScenarioListItem } from '@/features/test-cases/types';
import { isAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

import type { TestCasesDeleteDialogProps } from './test-cases-delete-dialog';
import type { TestCasesEditDialogProps } from './test-cases-edit-dialog';
import type { TestCasesModuleGateProps } from './test-cases-module-gate';
import type { TestCasesScenarioListProps } from './test-cases-scenario-list';
import {
  describeActionError,
  normalizePriority,
  normalizeStatus,
} from './test-cases-ui';
import type { EditScenarioForm } from './test-cases-ui';

const TestCasesModuleGate = dynamic<TestCasesModuleGateProps>(
  () => import('./test-cases-module-gate').then((module) => module.TestCasesModuleGate),
  {
    loading: () => <ModuleGateFallback />,
  }
);

const TestCasesScenarioList = dynamic<TestCasesScenarioListProps>(
  () => import('./test-cases-scenario-list').then((module) => module.TestCasesScenarioList),
  {
    loading: () => <ScenarioListFallback />,
  }
);

const TestCasesEditDialog = dynamic<TestCasesEditDialogProps>(
  () => import('./test-cases-edit-dialog').then((module) => module.TestCasesEditDialog),
  {
    loading: () => <EditDialogFallback />,
  }
);

const TestCasesDeleteDialog = dynamic<TestCasesDeleteDialogProps>(
  () => import('./test-cases-delete-dialog').then((module) => module.TestCasesDeleteDialog),
  { ssr: false }
);

function ModuleGateFallback() {
  return (
    <div className="qa-scenario-gate">
      <div className="qa-scenario-gate-card">
        <div className="qa-scenario-gate-kicker">Module Gate</div>
        <h2 className="qa-scenario-gate-title">Menyiapkan pilihan module</h2>
        <div className="qa-scenario-gate-state">Memuat module gate...</div>
      </div>
    </div>
  );
}

function ScenarioListFallback() {
  return (
    <div className="qa-history-list-shell">
      <div className="qa-scenarios-empty-row">Menyiapkan daftar scenario...</div>
    </div>
  );
}

function EditDialogFallback() {
  return (
    <div className="qa-admin-modal-backdrop">
      <div className="qa-admin-modal-card">
        <div className="qa-scenario-gate-kicker">Edit scenario</div>
        <div className="qa-scenarios-empty-row mt-4">Memuat form edit...</div>
      </div>
    </div>
  );
}

export default function TestCasesPage() {
  const [role, setRole] = useState('');
  const [modules, setModules] = useState<string[]>([]);
  const [testCases, setTestCases] = useState<TestScenarioListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedModule, setSelectedModule] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [modulePickerOpen, setModulePickerOpen] = useState(true);
  const [modulesLoading, setModulesLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [editScenario, setEditScenario] = useState<EditScenarioForm | null>(null);
  const [isUpdatingScenario, setIsUpdatingScenario] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TestScenarioListItem | null>(null);
  const [isDeletingScenario, setIsDeletingScenario] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'priority' | 'updated_at'>('updated_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const canManageScenarioNames = isAdminRole(role);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
  }, []);

  // Point 2: restore last selected module on mount — dynamic() import takes longer than this effect,
  // so gate never visibly shows even though useEffect runs after paint
  useEffect(() => {
    const last = readLastModule();
    if (last) {
      setSelectedModule(last);
      setModulePickerOpen(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadModules() {
      // Point 1: serve cached module list instantly (5-minute TTL)
      const cached = readCachedModules();
      if (cached) {
        setModules(cached);
        setModulesLoading(false);
        return;
      }

      setModulesLoading(true);
      const authId = getStoredSession()?.authId || '';
      const result = await fetchTestScenariosData(authId, {
        modulesOnly: true,
      });
      if (cancelled) return;

      const filtered = result.modules.filter((module) => module !== 'All');
      setModules(filtered);
      setLoadError(result.error ?? '');
      setModulesLoading(false);

      if (!result.error && filtered.length > 0) {
        writeCachedModules(filtered);
      }
    }

    loadModules();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedModule) return;

    let cancelled = false;

    async function loadScenarios() {
      setLoading(true);
      const authId = getStoredSession()?.authId || '';
      const result = await fetchTestScenariosData(authId, {
        selectedModule,
        searchTerm: debouncedSearchTerm,
        page,
        pageSize,
        priorityFilter,
        sortBy,
        sortDir,
      });
      if (cancelled) return;

      setTestCases(result.scenarios);
      setModules(result.modules.filter((module) => module !== 'All'));
      setLoadError(result.error ?? '');
      setTotalCount(result.pagination?.totalCount ?? result.scenarios.length);
      setTotalPages(result.pagination?.totalPages ?? 0);
      setLoading(false);
    }

    loadScenarios();

    return () => {
      cancelled = true;
    };
  }, [selectedModule, debouncedSearchTerm, page, pageSize, refreshNonce, priorityFilter, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [selectedModule, debouncedSearchTerm, pageSize, priorityFilter, sortBy, sortDir]);

  useEffect(() => {
    setSelectedTests([]);
  }, [selectedModule]);

  const filteredTests = useMemo(() => {
    if (!statusFilter) return testCases;
    return testCases.filter((tc) => normalizeStatus(tc.status) === statusFilter);
  }, [testCases, statusFilter]);
  const editScenarioBindings = useMemo(() => {
    if (!editScenario) return [];
    return testCases.find((item) => item.id === editScenario.id)?.testDataBindings || [];
  }, [editScenario, testCases]);
  const canSubmitEditScenario = useMemo(() => {
    if (!editScenario || isUpdatingScenario) return false;

    const nextName = editScenario.name.trim();
    const currentScenario = testCases.find((item) => item.id === editScenario.id);
    const currentPriority = currentScenario
      ? normalizePriority(currentScenario.priority)
      : editScenario.priority;

    return Boolean(
      nextName &&
        currentScenario &&
        (nextName !== currentScenario.name || editScenario.priority !== currentPriority)
    );
  }, [editScenario, isUpdatingScenario, testCases]);

  const statusSummary = useMemo(() => {
    return filteredTests.reduce(
      (summary, item) => {
        const normalized = normalizeStatus(item.status);
        summary[normalized] += 1;
        return summary;
      },
      {
        pass: 0,
        fail: 0,
        running: 0,
        pending: 0,
      }
    );
  }, [filteredTests]);

  const toggleTest = (id: string) => {
    setSelectedTests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allSelected =
    filteredTests.length > 0 && filteredTests.every((test) => selectedTests.includes(test.id));
  const runBatchHref =
    selectedTests.length > 0
      ? `/run-test?runType=selected&scenarioIds=${encodeURIComponent(selectedTests.join(','))}`
      : '/run-test';

  const toggleAll = () => {
    if (allSelected) {
      setSelectedTests((prev) =>
        prev.filter((id) => !filteredTests.some((test) => test.id === id))
      );
      return;
    }

    const merged = new Set([...selectedTests, ...filteredTests.map((test) => test.id)]);
    setSelectedTests(Array.from(merged));
  };

  const selectedRangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const selectedRangeEnd = totalCount === 0 ? 0 : Math.min(page * pageSize, totalCount);

  function handlePickModule(module: string) {
    setSelectedModule(module);
    setModulePickerOpen(false);
    setSearchTerm('');
    setPage(1);
    setPriorityFilter('');
    setStatusFilter('');
    writeLastModule(module); // Point 2: remember for next visit
  }

  function handleSort(col: 'name' | 'priority' | 'updated_at') {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  }

  function handleRefreshModule() {
    if (!selectedModule) return;
    setActionError('');
    setActionSuccess('');
    setRefreshNonce((current) => current + 1);
  }

  function openEditScenario(test: TestScenarioListItem) {
    setActionError('');
    setActionSuccess('');
    setEditScenario({
      id: test.id,
      originalName: test.name,
      name: test.name,
      priority: normalizePriority(test.priority),
    });
  }

  function closeEditScenario() {
    if (isUpdatingScenario) return;
    setEditScenario(null);
  }

  async function handleUpdateScenario() {
    if (!canManageScenarioNames || !selectedModule || !editScenario) {
      return;
    }

    const nextName = editScenario.name.trim();
    const nextPriority = editScenario.priority;
    const currentScenario = testCases.find((item) => item.id === editScenario.id);
    const currentPriority = currentScenario
      ? normalizePriority(currentScenario.priority)
      : nextPriority;
    const hasChanges =
      currentScenario &&
      (nextName !== currentScenario.name || nextPriority !== currentPriority);

    if (!nextName || !hasChanges) {
      return;
    }

    setActionError('');
    setActionSuccess('');
    setIsUpdatingScenario(true);

    try {
      const session = getStoredSession();
      const res = await fetch('/api/test-scenarios', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders({ idempotencyPrefix: 'test-scenario-update' }),
          'x-user-role': session?.role || '',
          'x-user-auth-id': session?.authId || '',
          'x-user-workspace-code': session?.workspaceCode || '',
        },
        body: JSON.stringify({
          scenarioId: editScenario.id,
          name: nextName,
          priority: nextPriority,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(describeActionError(payload?.error));
      }

      const updatedName =
        typeof payload?.item?.name === 'string' && payload.item.name.trim()
          ? payload.item.name.trim()
          : nextName;
      const updatedPriority =
        typeof payload?.item?.priority === 'string' && payload.item.priority.trim()
          ? normalizePriority(payload.item.priority)
          : nextPriority;

      setTestCases((prev) =>
        prev.map((item) =>
          item.id === editScenario.id
            ? {
                ...item,
                name: updatedName,
                priority: updatedPriority,
              }
            : item
        )
      );
      setRefreshNonce((current) => current + 1);
      setActionSuccess(
        `Scenario berhasil diubah menjadi "${updatedName}" dengan priority ${updatedPriority}.`
      );
      setEditScenario(null);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Gagal memperbarui scenario'
      );
    } finally {
      setIsUpdatingScenario(false);
    }
  }

  async function handleDeleteScenario() {
    if (!canManageScenarioNames || !deleteTarget) return;

    setActionError('');
    setActionSuccess('');
    setIsDeletingScenario(true);

    try {
      const session = getStoredSession();
      const res = await fetch(`/api/test-scenarios/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        headers: {
          ...buildMutationHeaders({ idempotencyPrefix: 'scenario-delete' }),
          'x-user-role': session?.role || '',
          'x-user-auth-id': session?.authId || '',
          'x-user-workspace-code': session?.workspaceCode || '',
        },
      });

      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal menghapus scenario');
      }

      setTestCases((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setActionSuccess(`Scenario "${deleteTarget.name}" berhasil dihapus dan dipindahkan ke arsip.`);
      setDeleteTarget(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal menghapus scenario');
    } finally {
      setIsDeletingScenario(false);
    }
  }

  return (
    <div className="qa-scenarios-page qa-fade-up">
      {modulePickerOpen ? (
        <TestCasesModuleGate
          modules={modules}
          modulesLoading={modulesLoading}
          loadError={loadError}
          onPickModule={handlePickModule}
          onClose={selectedModule ? () => setModulePickerOpen(false) : undefined}
        />
      ) : null}

      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Daftar test scenario</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Daftar test scenario</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Review scenario per module, centang beberapa scenario, atau jalankan satu
            scenario langsung dari baris aksi.
          </p>
        </div>

        <div className="qa-topbar-right">
          <button
            type="button"
            onClick={() => setModulePickerOpen(true)}
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            <FilterIcon className="h-4 w-4" />
            Pilih module lain
          </button>
          <Link
            href={runBatchHref}
            className={`qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium ${
              selectedTests.length === 0 ? 'pointer-events-none opacity-55' : ''
            }`}
          >
            <PlayIcon className="h-4 w-4" />
            {selectedTests.length > 0
              ? `Jalankan ${selectedTests.length} scenario terpilih`
              : 'Jalankan beberapa scenario'}
          </Link>
        </div>
      </div>

      <div className="qa-scenarios-summary-grid">
        <article className="qa-scenarios-summary-card">
          <div className="qa-scenarios-summary-value">{selectedModule || '--'}</div>
          <div className="qa-scenarios-summary-label">Module aktif</div>
        </article>
        <article className="qa-scenarios-summary-card is-sage">
          <div className="qa-scenarios-summary-value">
            {totalCount.toLocaleString('id-ID')}
          </div>
          <div className="qa-scenarios-summary-label">Total scenario</div>
        </article>
        <article className="qa-scenarios-summary-card is-mist">
          <div className="qa-scenarios-summary-value">
            {selectedTests.length.toLocaleString('id-ID')}
          </div>
          <div className="qa-scenarios-summary-label">Scenario terpilih</div>
        </article>
        <article className="qa-scenarios-summary-card is-amber">
          <div className="qa-scenarios-summary-value">
            {selectedModule ? `${selectedRangeStart}-${selectedRangeEnd}` : '--'}
          </div>
          <div className="qa-scenarios-summary-label">Rentang tampil</div>
        </article>
        <article className="qa-scenarios-summary-card is-rose">
          <div className="qa-scenarios-summary-statuses">
            <span className="qa-scenarios-status-chip pass">{statusSummary.pass} pass</span>
            <span className="qa-scenarios-status-chip fail">{statusSummary.fail} fail</span>
            <span className="qa-scenarios-status-chip pending">
              {statusSummary.running + statusSummary.pending} pending
            </span>
          </div>
          <div className="qa-scenarios-summary-label">Status terakhir</div>
        </article>
      </div>

      <div className="qa-history-filter-bar qa-scenarios-filter-bar">
        <div className="qa-history-search-wrap">
          <SearchIcon className="qa-history-search-icon h-4 w-4" />
          <input
            type="text"
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
              setPage(1);
            }}
            disabled={!selectedModule}
            className="qa-history-search-input"
            placeholder="Cari nama scenario..."
          />
        </div>

        <select
          value={String(pageSize)}
          onChange={(event) => setPageSize(Number(event.target.value))}
          disabled={!selectedModule}
          className="qa-history-select"
        >
          {[10, 25, 50].map((size) => (
            <option key={size} value={size}>
              {size} / halaman
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleRefreshModule}
          disabled={!selectedModule || loading}
          className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-55"
        >
          <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh daftar scenario
        </button>
      </div>

      <div className="qa-scenarios-filter-chips-row">
        <div className="qa-scenarios-filter-chips-group">
          <span className="qa-scenarios-filter-chips-label">Prioritas:</span>
          {['', 'Low', 'Medium', 'High', 'Very High'].map((p) => (
            <button
              key={p || 'all-priority'}
              type="button"
              disabled={!selectedModule}
              onClick={() => setPriorityFilter(p)}
              className={`qa-scenarios-filter-chip${priorityFilter === p ? ' is-active' : ''}${!selectedModule ? ' is-disabled' : ''}`}
            >
              {p || 'Semua'}
            </button>
          ))}
        </div>
        <div className="qa-scenarios-filter-chips-group">
          <span className="qa-scenarios-filter-chips-label">Status:</span>
          {[
            { value: '', label: 'Semua' },
            { value: 'pass', label: `Lulus (${statusSummary.pass})` },
            { value: 'fail', label: `Gagal (${statusSummary.fail})` },
            { value: 'running', label: `Berjalan (${statusSummary.running})` },
            { value: 'pending', label: `Menunggu (${statusSummary.pending})` },
          ].map(({ value, label }) => (
            <button
              key={value || 'all-status'}
              type="button"
              disabled={!selectedModule}
              onClick={() => setStatusFilter(value)}
              className={`qa-scenarios-filter-chip${statusFilter === value ? ' is-active' : ''}${!selectedModule ? ' is-disabled' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <TestCasesScenarioList
        actionError={actionError}
        actionSuccess={actionSuccess}
        selectedModule={selectedModule}
        totalCount={totalCount}
        selectedRangeStart={selectedRangeStart}
        selectedRangeEnd={selectedRangeEnd}
        filteredTests={filteredTests}
        selectedTests={selectedTests}
        allSelected={allSelected}
        loading={loading}
        loadError={loadError}
        page={page}
        totalPages={totalPages}
        canManageScenarioNames={canManageScenarioNames}
        sortBy={sortBy}
        sortDir={sortDir}
        statusFilter={statusFilter}
        onSort={handleSort}
        onToggleAll={toggleAll}
        onToggleTest={toggleTest}
        onOpenEditScenario={openEditScenario}
        onDeleteScenario={(test) => {
          setActionError('');
          setActionSuccess('');
          setDeleteTarget(test);
        }}
        onPreviousPage={() => setPage((current) => Math.max(1, current - 1))}
        onNextPage={() => setPage((current) => current + 1)}
      />

      {editScenario ? (
        <TestCasesEditDialog
          editScenario={editScenario}
          editScenarioBindings={editScenarioBindings}
          selectedModule={selectedModule}
          isUpdatingScenario={isUpdatingScenario}
          canSubmit={canSubmitEditScenario}
          onClose={closeEditScenario}
          onChange={setEditScenario}
          onSubmit={() => {
            void handleUpdateScenario();
          }}
        />
      ) : null}

      {deleteTarget ? (
        <TestCasesDeleteDialog
          scenarioName={deleteTarget.name}
          isDeleting={isDeletingScenario}
          onConfirm={() => { void handleDeleteScenario(); }}
          onCancel={() => { if (!isDeletingScenario) setDeleteTarget(null); }}
        />
      ) : null}
    </div>
  );
}

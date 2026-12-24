'use client';

import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import {
  CheckIcon,
  ClockIcon,
  FileTextIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from '@/components/common/icons';
import { isAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';
import { getRunOptions, getRunUiParameterConfig } from '@/features/run-test/services/run-test-service';
import type { RunEnvironment } from '@/features/run-test/types';
import {
  createTestSuite,
  deactivateTestSuite,
  fetchTestSuiteDetail,
  fetchTestSuites,
  recordTestSuiteReliabilityEvidence,
  restoreTestSuite,
  runTestSuite,
  updateTestSuite,
} from '@/features/test-suites/services/test-suites-service';
import type {
  TestSuiteItem,
  TestSuiteRunResult,
  TestSuiteScenario,
  TestSuiteStatusFilter,
} from '@/features/test-suites/types';
import { fetchTestScenariosData } from '@/features/test-cases/services/test-cases-service';
import type { TestScenarioListItem } from '@/features/test-cases/types';
import { TestSuiteSchedulesPanel } from './test-suite-schedules-panel';

type SuiteRunState = 'idle' | 'submitting' | 'success' | 'error';
type EvidenceRecordState = 'idle' | 'submitting' | 'success' | 'error';
type SuiteMutationState = 'idle' | 'saving' | 'deactivating' | 'restoring' | 'loadingDetail';

function normalizeScenario(item: TestScenarioListItem): TestSuiteScenario {
  return {
    id: item.id,
    name: item.name,
    module: item.module,
    priority: item.priority,
    status: item.status,
  };
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Belum pernah run';

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;

  return parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEstimatedTime(totalScenarios: number, minutesPerScenario: number): string {
  const total = Math.max(0, Number(totalScenarios) || 0);
  if (total === 0) return '~0 menit';

  const totalMinutes = Math.max(1, Math.round(total * minutesPerScenario));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) return `~${hours} jam ${minutes} menit`;
  if (hours > 0) return `~${hours} jam`;
  return `~${totalMinutes} menit`;
}

function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '-';
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`;
}

function formatDurationMs(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return '-';
  const seconds = Math.round(value / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}j ${remainingMinutes}m` : `${hours}j`;
}

function isRecentDate(value: string | null, days: number): boolean {
  if (!value) return false;
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) return false;
  return Date.now() - parsed <= days * 24 * 60 * 60 * 1000;
}

function formatRunStatus(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return '-';
  if (normalized.includes('complete') || normalized.includes('pass') || normalized.includes('success')) {
    return 'Selesai';
  }
  if (normalized.includes('fail')) return 'Gagal';
  if (normalized.includes('error')) return 'Error';
  if (normalized.includes('cancel')) return 'Batal';
  if (normalized.includes('running')) return 'Berjalan';
  if (normalized.includes('pending') || normalized.includes('queue')) return 'Menunggu';
  return value;
}

function getSuiteScenarioCount(suite: TestSuiteItem | null): number {
  if (!suite) return 0;
  return Math.max(suite.activeItemCount, suite.scenarios.length);
}

function getScenarioTone(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized.includes('pass')) return 'pass';
  if (normalized.includes('fail') || normalized.includes('error')) return 'fail';
  return 'pending';
}

export default function TestSuitesPage() {
  const runOptions = useMemo(() => getRunOptions(), []);
  const canRecordReliabilityEvidence = useMemo(
    () => isAdminRole(getStoredSession()?.role),
    []
  );
  const [modules, setModules] = useState<string[]>([]);
  const [selectedModule, setSelectedModule] = useState('');
  const [scenarioSearch, setScenarioSearch] = useState('');
  const deferredScenarioSearch = useDeferredValue(scenarioSearch);
  const [scenarios, setScenarios] = useState<TestScenarioListItem[]>([]);
  const [scenarioLoadError, setScenarioLoadError] = useState('');
  const [modulesLoading, setModulesLoading] = useState(false);
  const [scenariosLoading, setScenariosLoading] = useState(false);
  const [estimatedMinutesPerScenario, setEstimatedMinutesPerScenario] = useState(2.5);
  const [suites, setSuites] = useState<TestSuiteItem[]>([]);
  const [suitesLoading, setSuitesLoading] = useState(false);
  const [suitesError, setSuitesError] = useState('');
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [suiteStatusFilter, setSuiteStatusFilter] = useState<TestSuiteStatusFilter>('active');
  const [selectedSuiteId, setSelectedSuiteId] = useState('');
  const [suiteSearch, setSuiteSearch] = useState('');
  const [suiteName, setSuiteName] = useState('');
  const [suiteDescription, setSuiteDescription] = useState('');
  const [suiteEnvironment, setSuiteEnvironment] = useState<RunEnvironment>('staging');
  const [editingSuiteId, setEditingSuiteId] = useState('');
  const [selectedScenarioMap, setSelectedScenarioMap] = useState<Record<string, TestSuiteScenario>>({});
  const [runEnvironment, setRunEnvironment] = useState<RunEnvironment>('staging');
  const [runState, setRunState] = useState<SuiteRunState>('idle');
  const [runError, setRunError] = useState('');
  const [runResult, setRunResult] = useState<TestSuiteRunResult | null>(null);
  const [evidenceState, setEvidenceState] = useState<EvidenceRecordState>('idle');
  const [evidenceMessage, setEvidenceMessage] = useState('');
  const [suiteMutationState, setSuiteMutationState] = useState<SuiteMutationState>('idle');
  const [actionMessage, setActionMessage] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadConfig() {
      const config = await getRunUiParameterConfig();
      if (cancelled) return;

      setEstimatedMinutesPerScenario(config.estimatedMinutesPerScenario);
      setSuiteEnvironment(config.defaultEnvironmentCode);
      setRunEnvironment(config.defaultEnvironmentCode);
    }

    loadConfig();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadSuites() {
      setSuitesLoading(true);
      const result = await fetchTestSuites(suiteStatusFilter);
      if (cancelled) return;

      setFeatureEnabled(result.enabled);
      setSuites(result.suites);
      setSuitesError(
        result.error ||
          (result.enabled === false
            ? `Daftar test siap jalan belum aktif: ${result.reason || 'feature_disabled'}`
            : '')
      );
      setSelectedSuiteId((current) => {
        const nextSelected =
          result.suites.find((suite) => suite.id === current) || result.suites[0] || null;
        return nextSelected?.id || '';
      });
      setRunState('idle');
      setRunResult(null);
      setRunError('');
      setEvidenceState('idle');
      setEvidenceMessage('');
      setSuitesLoading(false);
    }

    loadSuites();

    return () => {
      cancelled = true;
    };
  }, [suiteStatusFilter]);

  useEffect(() => {
    let cancelled = false;

    async function loadModules() {
      setModulesLoading(true);
      const result = await fetchTestScenariosData(undefined, {
        modulesOnly: true,
      });
      if (cancelled) return;

      const nextModules = result.modules.filter((module) => module !== 'All');
      setModules(nextModules);
      setScenarioLoadError(result.error ?? '');
      setSelectedModule((current) => current || nextModules[0] || '');
      setModulesLoading(false);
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
      setScenariosLoading(true);
      const result = await fetchTestScenariosData(undefined, {
        selectedModule,
        searchTerm: deferredScenarioSearch,
        page: 1,
        pageSize: 25,
      });
      if (cancelled) return;

      setScenarios(result.scenarios);
      setScenarioLoadError(result.error ?? '');
      setScenariosLoading(false);
    }

    loadScenarios();

    return () => {
      cancelled = true;
    };
  }, [selectedModule, deferredScenarioSearch]);

  const selectedScenarios = useMemo(
    () => Object.values(selectedScenarioMap),
    [selectedScenarioMap]
  );

  const filteredSuites = useMemo(() => {
    const query = suiteSearch.trim().toLowerCase();
    if (!query) return suites;

    return suites.filter((suite) => {
      return (
        suite.suiteName.toLowerCase().includes(query) ||
        suite.description.toLowerCase().includes(query)
      );
    });
  }, [suiteSearch, suites]);

  const selectedSuite = suites.find((suite) => suite.id === selectedSuiteId) || suites[0] || null;
  const totalSuiteScenarios = suites.reduce(
    (total, suite) => total + getSuiteScenarioCount(suite),
    0
  );
  const latestRunSuite = suites.find((suite) => suite.lastRunAt);
  const totalRecordedRuns = suites.reduce(
    (total, suite) => total + suite.analytics.runCount,
    0
  );
  const activeSuitesLast7Days = suites.filter((suite) =>
    isRecentDate(suite.analytics.lastRecordedRunAt || suite.lastRunAt, 7)
  ).length;
  const suitesWithLastRunSuccess = suites.filter(
    (suite) => suite.analytics.lastRunSuccessRate !== null
  );
  const averageLastRunSuccess =
    suitesWithLastRunSuccess.length > 0
      ? Math.round(
          suitesWithLastRunSuccess.reduce(
            (total, suite) => total + (suite.analytics.lastRunSuccessRate || 0),
            0
          ) / suitesWithLastRunSuccess.length
        )
      : null;
  const mostUsedSuite = suites.reduce<TestSuiteItem | null>((current, suite) => {
    if (!current) return suite;
    return suite.analytics.runCount > current.analytics.runCount ? suite : current;
  }, null);
  const selectedSuiteEstimate = selectedSuite
    ? formatEstimatedTime(getSuiteScenarioCount(selectedSuite), estimatedMinutesPerScenario)
    : '-';
  const isEditingSuite = Boolean(editingSuiteId);
  const isShowingInactiveSuites = suiteStatusFilter === 'inactive';
  const canSaveSuite =
    featureEnabled &&
    suiteName.trim().length > 0 &&
    selectedScenarios.length > 0 &&
    suiteMutationState === 'idle';
  const canRunSuite = Boolean(
    featureEnabled &&
      selectedSuite &&
      selectedSuite.isActive &&
      getSuiteScenarioCount(selectedSuite) > 0 &&
      runState !== 'submitting'
  );

  useEffect(() => {
    if (!selectedSuite?.defaultEnvironmentCode) return;
    setRunEnvironment(selectedSuite.defaultEnvironmentCode);
  }, [selectedSuite?.id, selectedSuite?.defaultEnvironmentCode]);

  function buildScenarioMap(items: TestSuiteScenario[]) {
    return items.reduce<Record<string, TestSuiteScenario>>((accumulator, scenario) => {
      accumulator[scenario.id] = scenario;
      return accumulator;
    }, {});
  }

  function resetSuiteForm() {
    setEditingSuiteId('');
    setSuiteName('');
    setSuiteDescription('');
    setSelectedScenarioMap({});
    setSuiteEnvironment(runEnvironment || runOptions.environments[0]?.value || 'staging');
  }

  async function startEditSuite(suite: TestSuiteItem) {
    setSuiteMutationState('loadingDetail');
    setRunError('');
    const detail = await fetchTestSuiteDetail(suite.id);
    setSuiteMutationState('idle');

    if (!detail.success || !detail.suite) {
      setRunError(detail.error || 'Gagal memuat detail daftar test.');
      return;
    }

    const editableSuite = detail.suite;
    setSuites((currentSuites) =>
      currentSuites.map((item) => (item.id === editableSuite.id ? editableSuite : item))
    );
    setEditingSuiteId(editableSuite.id);
    setSuiteName(editableSuite.suiteName);
    setSuiteDescription(editableSuite.description);
    setSuiteEnvironment(editableSuite.defaultEnvironmentCode);
    setSelectedScenarioMap(buildScenarioMap(editableSuite.scenarios));
    setActionMessage(`Mode edit aktif untuk "${editableSuite.suiteName}".`);
  }

  function toggleScenario(item: TestScenarioListItem) {
    const scenario = normalizeScenario(item);
    setSelectedScenarioMap((current) => {
      const next = { ...current };
      if (next[scenario.id]) {
        delete next[scenario.id];
        return next;
      }
      next[scenario.id] = scenario;
      return next;
    });
  }

  function removeSelectedScenario(id: string) {
    setSelectedScenarioMap((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function handleSaveSuite() {
    setActionMessage('');
    setRunError('');

    if (!featureEnabled) {
      setActionMessage('Daftar test siap jalan belum aktif untuk workspace ini.');
      return;
    }

    if (!canSaveSuite) {
      setActionMessage('Isi nama daftar test dan pilih minimal 1 test.');
      return;
    }

    setSuiteMutationState('saving');
    setActionMessage(isEditingSuite ? 'Menyimpan perubahan daftar test...' : 'Menyimpan daftar test...');
    const input = {
      suiteName: suiteName.trim(),
      description: suiteDescription.trim(),
      defaultEnvironmentCode: suiteEnvironment,
      scenarioIds: selectedScenarios.map((scenario) => scenario.id),
    };
    const result = isEditingSuite
      ? await updateTestSuite(editingSuiteId, input)
      : await createTestSuite(input);
    setSuiteMutationState('idle');

    const savedSuite = result.suite;
    if (!result.success || !savedSuite) {
      setActionMessage(
        result.error ||
          (isEditingSuite ? 'Gagal menyimpan perubahan daftar test.' : 'Gagal menyimpan daftar test.')
      );
      return;
    }

    setSuites((current) =>
      isEditingSuite
        ? current.map((suite) => (suite.id === savedSuite.id ? savedSuite : suite))
        : [savedSuite, ...current]
    );
    setSelectedSuiteId(savedSuite.id);
    setRunEnvironment(savedSuite.defaultEnvironmentCode);
    resetSuiteForm();
    if (!isEditingSuite && isShowingInactiveSuites) {
      setSuiteStatusFilter('active');
    }
    setActionMessage(
      isEditingSuite
        ? `Perubahan "${savedSuite.suiteName}" tersimpan dengan ${getSuiteScenarioCount(savedSuite)} test.`
        : `Daftar "${savedSuite.suiteName}" tersimpan dengan ${getSuiteScenarioCount(savedSuite)} test.`
    );
  }

  async function handleDeactivateSuite() {
    if (!selectedSuite) {
      setRunError('Pilih daftar test terlebih dahulu.');
      return;
    }
    if (!selectedSuite.isActive) {
      setRunError('Daftar ini sudah nonaktif.');
      return;
    }

    const confirmed = window.confirm(`Nonaktifkan daftar "${selectedSuite.suiteName}"?`);
    if (!confirmed) return;

    setSuiteMutationState('deactivating');
    setActionMessage('');
    setRunError('');
    const result = await deactivateTestSuite(selectedSuite.id);
    setSuiteMutationState('idle');

    if (!result.success) {
      setRunError(result.error || 'Gagal menonaktifkan daftar test.');
      return;
    }

    const nextSuites = suites.filter((suite) => suite.id !== selectedSuite.id);
    setSuites(nextSuites);
    const nextSelected = nextSuites[0] || null;
    setSelectedSuiteId(nextSelected?.id || '');
    if (nextSelected) {
      setRunEnvironment(nextSelected.defaultEnvironmentCode);
    }
    if (editingSuiteId === selectedSuite.id) {
      resetSuiteForm();
    }
    setRunResult(null);
    setRunState('idle');
    setEvidenceState('idle');
    setEvidenceMessage('');
    setActionMessage(`Daftar "${selectedSuite.suiteName}" sudah dinonaktifkan.`);
  }

  async function handleRestoreSuite() {
    if (!selectedSuite) {
      setRunError('Pilih daftar test terlebih dahulu.');
      return;
    }

    const confirmed = window.confirm(`Aktifkan kembali daftar "${selectedSuite.suiteName}"?`);
    if (!confirmed) return;

    setSuiteMutationState('restoring');
    setActionMessage('');
    setRunError('');
    const result = await restoreTestSuite(selectedSuite.id);
    setSuiteMutationState('idle');

    if (!result.success || !result.suite) {
      setRunError(result.error || 'Gagal mengaktifkan kembali daftar test.');
      return;
    }

    setSuites((currentSuites) => currentSuites.filter((suite) => suite.id !== selectedSuite.id));
    setSelectedSuiteId(result.suite.id);
    setRunEnvironment(result.suite.defaultEnvironmentCode);
    if (suiteStatusFilter !== 'active') {
      setSuiteStatusFilter('active');
    }
    setRunResult(null);
    setRunState('idle');
    setEvidenceState('idle');
    setEvidenceMessage('');
    setActionMessage(`Daftar "${result.suite.suiteName}" sudah aktif kembali.`);
  }

  async function handleRunSuite() {
    setRunError('');
    setRunResult(null);
    setActionMessage('');
    setEvidenceState('idle');
    setEvidenceMessage('');

    if (!selectedSuite) {
      setRunState('error');
      setRunError('Pilih daftar test terlebih dahulu.');
      return;
    }

    if (!selectedSuite.isActive) {
      setRunState('error');
      setRunError('Daftar ini nonaktif. Aktifkan kembali sebelum dijalankan.');
      return;
    }

    if (getSuiteScenarioCount(selectedSuite) === 0) {
      setRunState('error');
      setRunError('Daftar ini harus punya minimal 1 test aktif.');
      return;
    }

    if (!featureEnabled) {
      setRunState('error');
      setRunError('Daftar test siap jalan belum aktif untuk workspace ini.');
      return;
    }

    setRunState('submitting');
    const result = await runTestSuite({
      suiteId: selectedSuite.id,
      environmentCode: runEnvironment,
      runName: selectedSuite.suiteName,
    });

    if (!result.success) {
      setRunState('error');
      setRunError(result.error || 'Gagal mulai menjalankan daftar test.');
      return;
    }

    const runStartedAt = new Date().toISOString();
    setSuites((current) =>
      current.map((suite) =>
        suite.id === selectedSuite.id
          ? {
              ...suite,
              lastRunAt: runStartedAt,
              lastRunBatchId: result.batchId,
              lastRunDetailUrl: result.detailUrl,
              analytics: {
                ...suite.analytics,
                runCount: suite.analytics.runCount + 1,
                lastRecordedRunAt: runStartedAt,
                lastRunStatus: result.status,
              },
            }
          : suite
      )
    );
    setRunResult({
      batchId: result.batchId,
      queuedCount: result.queuedCount,
      status: result.status,
      detailUrl: result.detailUrl,
      success: true,
    });
    setRunState('success');
  }

  async function handleRecordReliabilityEvidence() {
    if (!selectedSuite) {
      setEvidenceState('error');
      setEvidenceMessage('Pilih daftar test terlebih dahulu.');
      return;
    }

    if (!selectedSuite.lastRunBatchId) {
      setEvidenceState('error');
      setEvidenceMessage('Jalankan daftar test terlebih dahulu sebelum mencatat evidence.');
      return;
    }

    setEvidenceState('submitting');
    setEvidenceMessage('');
    const result = await recordTestSuiteReliabilityEvidence(selectedSuite.id);
    if (!result.success) {
      setEvidenceState('error');
      setEvidenceMessage(result.error || 'Gagal mencatat evidence reliability.');
      return;
    }

    setEvidenceState('success');
    setEvidenceMessage('Evidence reliability tercatat untuk run terakhir daftar ini.');
  }

  return (
    <div className="qa-test-suites-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Daftar Test</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Daftar Test Siap Jalan</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Simpan daftar test yang sering dipakai, lalu jalankan lagi tanpa memilih satu per satu.
          </p>
        </div>

        <div className="qa-topbar-right">
          <Link
            href="/run-test"
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            <PlayIcon className="h-4 w-4" />
            Jalankan test satuan
          </Link>
          <Link
            href="/test-cases"
            className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            <FileTextIcon className="h-4 w-4" />
            Kelola test
          </Link>
        </div>
      </div>

      <div className="qa-history-summary-grid">
        <article className="qa-history-mini-card">
          <div className="qa-history-mini-value">{suites.length}</div>
          <div className="qa-history-mini-label">
            {isShowingInactiveSuites ? 'Daftar nonaktif' : 'Daftar aktif'}
          </div>
        </article>
        <article className="qa-history-mini-card is-sage">
          <div className="qa-history-mini-value text-[var(--qa-sage-500)]">{totalRecordedRuns}</div>
          <div className="qa-history-mini-label">Run tercatat</div>
        </article>
        <article className="qa-history-mini-card is-mist">
          <div className="qa-history-mini-value text-[var(--qa-mist-400)]">
            {activeSuitesLast7Days}
          </div>
          <div className="qa-history-mini-label">Aktif 7 hari</div>
        </article>
        <article className="qa-history-mini-card is-amber">
          <div className="qa-history-mini-value text-[var(--qa-amber-deep)]">
            {formatPercent(averageLastRunSuccess)}
          </div>
          <div className="qa-history-mini-label">Sukses terakhir</div>
        </article>
      </div>

      <section className="qa-panel qa-test-suites-analytics-panel">
        <div>
          <h2 className="qa-scenarios-list-title">Insight penggunaan</h2>
          <p className="qa-scenarios-list-copy">
            Ringkasan ringan dari run suite yang tercatat dan hasil execution terakhir.
          </p>
        </div>
        <div className="qa-test-suites-analytics-grid">
          <div className="qa-test-suites-analytics-tile">
            <span>Daftar paling sering dipakai</span>
            <strong>{mostUsedSuite?.suiteName || '-'}</strong>
            <small>{mostUsedSuite ? `${mostUsedSuite.analytics.runCount} run tercatat` : 'Belum ada run'}</small>
          </div>
          <div className="qa-test-suites-analytics-tile">
            <span>Total test tersimpan</span>
            <strong>{totalSuiteScenarios}</strong>
            <small>Akumulasi test aktif di semua daftar</small>
          </div>
          <div className="qa-test-suites-analytics-tile">
            <span>Run terakhir</span>
            <strong>{latestRunSuite ? formatDateTime(latestRunSuite.lastRunAt) : '-'}</strong>
            <small>{latestRunSuite?.suiteName || 'Belum ada run'}</small>
          </div>
        </div>
      </section>

      <div className="qa-test-suites-layout">
        <section className="qa-history-list-shell qa-test-suites-list-shell">
          <div className="qa-scenarios-list-topbar">
            <div>
              <h2 className="qa-scenarios-list-title">
                {isShowingInactiveSuites ? 'Daftar test nonaktif' : 'Daftar test siap jalan'}
              </h2>
              <p className="qa-scenarios-list-copy">
                {isShowingInactiveSuites
                  ? 'Pilih daftar nonaktif untuk dicek atau diaktifkan kembali.'
                  : 'Pilih daftar untuk melihat isinya dan menjalankan semua test di dalamnya.'}
              </p>
            </div>
            <div className="qa-test-suites-list-tools">
              <div className="qa-test-suites-status-toggle" role="tablist" aria-label="Filter status daftar test">
                <button
                  type="button"
                  role="tab"
                  aria-selected={suiteStatusFilter === 'active'}
                  className={suiteStatusFilter === 'active' ? 'is-active' : ''}
                  onClick={() => setSuiteStatusFilter('active')}
                >
                  Aktif
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={suiteStatusFilter === 'inactive'}
                  className={suiteStatusFilter === 'inactive' ? 'is-active' : ''}
                  onClick={() => setSuiteStatusFilter('inactive')}
                >
                  Nonaktif
                </button>
              </div>
              <div className="qa-history-search-wrap qa-test-suites-search">
                <SearchIcon className="qa-history-search-icon h-4 w-4" />
                <input
                  className="qa-history-search-input"
                  value={suiteSearch}
                  onChange={(event) => setSuiteSearch(event.target.value)}
                  placeholder="Cari daftar test..."
                />
              </div>
            </div>
          </div>

          {suitesError ? (
            <div className="qa-run-inline-alert is-warning mx-5 mb-4">{suitesError}</div>
          ) : null}

          {suitesLoading ? (
            <div className="qa-test-suites-empty">
              <div className="qa-test-suites-empty-title">Memuat daftar test...</div>
              <p className="qa-test-suites-empty-copy">
                Mengambil daftar test tersimpan dari area kerja aktif.
              </p>
            </div>
          ) : filteredSuites.length === 0 ? (
            <div className="qa-test-suites-empty">
              <div className="qa-test-suites-empty-icon">
                <FileTextIcon className="h-5 w-5" />
              </div>
              <div className="qa-test-suites-empty-title">Belum ada daftar test</div>
              <p className="qa-test-suites-empty-copy">
                {isShowingInactiveSuites
                  ? 'Belum ada daftar nonaktif di workspace ini.'
                  : 'Buat daftar pertama dari test yang sudah ada, lalu jalankan kapan saja.'}
              </p>
            </div>
          ) : (
            <div className="qa-test-suites-card-list">
              {filteredSuites.map((suite) => {
                const isActive = selectedSuite?.id === suite.id;
                return (
                  <button
                    key={suite.id}
                    type="button"
                    onClick={() => {
                      setSelectedSuiteId(suite.id);
                      setRunEnvironment(suite.defaultEnvironmentCode);
                      setRunState('idle');
                      setRunResult(null);
                      setRunError('');
                      setEvidenceState('idle');
                      setEvidenceMessage('');
                    }}
                    className={`qa-test-suite-card ${isActive ? 'is-active' : ''}`}
                  >
                    <div className="qa-test-suite-card-main">
                      <div className="qa-test-suite-card-title">{suite.suiteName}</div>
                      <div className="qa-test-suite-card-copy">
                        {suite.description || 'Belum ada catatan penggunaan'}
                      </div>
                      <div className="qa-test-suite-card-meta">
                        <span>{getSuiteScenarioCount(suite)} test</span>
                        <span>{suite.analytics.runCount} run</span>
                        <span>Sukses terakhir: {formatPercent(suite.analytics.lastRunSuccessRate)}</span>
                        <span>{suite.isActive ? 'Aktif' : 'Nonaktif'}</span>
                        <span>Lingkungan: {suite.defaultEnvironmentCode}</span>
                        <span>Terakhir: {formatDateTime(suite.lastRunAt)}</span>
                      </div>
                    </div>
                    <div className="qa-test-suite-card-action">
                      {isActive ? (
                        <CheckIcon className="h-4 w-4" />
                      ) : suite.isActive ? (
                        <PlayIcon className="h-4 w-4" />
                      ) : (
                        <XIcon className="h-4 w-4" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <aside className="qa-test-suites-side">
          <section className="qa-panel qa-test-suites-side-panel p-5">
            <div className="qa-test-suites-panel-header">
              <div>
                <h2 className="qa-scenarios-list-title">
                  {selectedSuite?.isActive === false ? 'Pulihkan daftar test' : 'Jalankan daftar test'}
                </h2>
                <p className="qa-scenarios-list-copy">
                  {selectedSuite?.isActive === false
                    ? 'Daftar nonaktif tidak bisa dijalankan sampai diaktifkan kembali.'
                    : 'Cek lingkungan dan jumlah test sebelum mulai.'}
                </p>
              </div>
            </div>

            {selectedSuite ? (
              <div className="qa-test-suites-run-stack">
                <div className="qa-test-suites-run-hero">
                  <div className="qa-test-suites-run-title">{selectedSuite.suiteName}</div>
                  <div className="qa-test-suites-run-copy">
                    {getSuiteScenarioCount(selectedSuite)} test, estimasi {selectedSuiteEstimate}
                  </div>
                  <div className="qa-test-suites-run-analytics">
                    <span>{selectedSuite.analytics.runCount} run tercatat</span>
                    <span>Status terakhir: {formatRunStatus(selectedSuite.analytics.lastRunStatus)}</span>
                    <span>Sukses terakhir: {formatPercent(selectedSuite.analytics.lastRunSuccessRate)}</span>
                    <span>Durasi terakhir: {formatDurationMs(selectedSuite.analytics.lastRunDurationMs)}</span>
                  </div>
                </div>

                <label className="qa-test-suites-field">
                  <span>Jalankan di lingkungan</span>
                  <select
                    className="qa-history-select"
                    value={runEnvironment}
                    onChange={(event) => setRunEnvironment(event.target.value as RunEnvironment)}
                  >
                    {runOptions.environments.map((environment) => (
                      <option key={environment.value} value={environment.value}>
                        {environment.label}
                      </option>
                    ))}
                  </select>
                </label>

                {runState === 'error' && runError ? (
                  <div className="qa-run-inline-alert is-error">{runError}</div>
                ) : null}

                {runState === 'success' && runResult ? (
                  <div className="qa-run-success-alert">
                    <div className="qa-run-success-title">Test mulai berjalan</div>
                    <div className="qa-run-success-meta mt-1">
                      {runResult.queuedCount} test sudah dikirim untuk dijalankan.
                    </div>
                    {runResult.batchId ? (
                      <Link
                        href={`/execution-history/${runResult.batchId}`}
                        className="qa-test-suites-history-link mt-3 inline-flex"
                      >
                        Lihat progres test
                      </Link>
                    ) : null}
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={!canRunSuite}
                  onClick={handleRunSuite}
                  className="qa-run-start-btn flex w-full items-center justify-center gap-2 rounded-[14px] py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {runState === 'submitting' ? (
                    <ClockIcon className="h-4 w-4 animate-spin" />
                  ) : (
                    <PlayIcon className="h-4 w-4" />
                  )}
                  {runState === 'submitting' ? 'Menyiapkan daftar test...' : 'Jalankan sekarang'}
                </button>

                <div className="qa-test-suites-manage-actions">
                  <button
                    type="button"
                    disabled={suiteMutationState !== 'idle'}
                    onClick={() => void startEditSuite(selectedSuite)}
                    className="qa-history-secondary-btn inline-flex flex-1 items-center justify-center gap-2 rounded-[12px] px-3 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {suiteMutationState === 'loadingDetail' ? (
                      <ClockIcon className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileTextIcon className="h-4 w-4" />
                    )}
                    {suiteMutationState === 'loadingDetail' ? 'Memuat detail...' : 'Ubah daftar'}
                  </button>
                  {selectedSuite.isActive ? null : (
                    <button
                      type="button"
                      disabled={suiteMutationState !== 'idle'}
                      onClick={handleRestoreSuite}
                      className="qa-history-secondary-btn inline-flex flex-1 items-center justify-center gap-2 rounded-[12px] px-3 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      {suiteMutationState === 'restoring' ? (
                        <ClockIcon className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckIcon className="h-4 w-4" />
                      )}
                      Aktifkan kembali
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={suiteMutationState !== 'idle' || !selectedSuite.isActive}
                    onClick={handleDeactivateSuite}
                    className="qa-test-suites-danger-btn inline-flex flex-1 items-center justify-center gap-2 rounded-[12px] px-3 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <XIcon className="h-4 w-4" />
                    Nonaktifkan
                  </button>
                </div>

                {canRecordReliabilityEvidence && selectedSuite.lastRunBatchId ? (
                  <div className="qa-test-suites-evidence-box">
                    <div className="qa-test-suites-evidence-copy">
                      Catat hasil run terakhir sebagai evidence reliability setelah progres test selesai.
                    </div>
                    {evidenceMessage ? (
                      <div
                        className={`qa-run-inline-alert ${
                          evidenceState === 'error' ? 'is-error' : 'is-warning'
                        }`}
                      >
                        {evidenceMessage}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      disabled={evidenceState === 'submitting' || evidenceState === 'success'}
                      onClick={handleRecordReliabilityEvidence}
                      className="qa-history-secondary-btn inline-flex w-full items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      {evidenceState === 'submitting' ? (
                        <ClockIcon className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileTextIcon className="h-4 w-4" />
                      )}
                      {evidenceState === 'submitting'
                        ? 'Mencatat evidence...'
                        : evidenceState === 'success'
                          ? 'Evidence sudah tercatat'
                          : 'Catat evidence reliability'}
                    </button>
                  </div>
                ) : null}

                <TestSuiteSchedulesPanel
                  suiteId={selectedSuite.id}
                  suiteActive={selectedSuite.isActive}
                  environments={runOptions.environments}
                  defaultEnvironment={selectedSuite.defaultEnvironmentCode}
                />

                <div className="qa-test-suites-scenario-preview">
                  {selectedSuite.scenarios.slice(0, 6).map((scenario) => (
                    <div key={scenario.id} className="qa-test-suites-scenario-row">
                      <span className={`qa-scenarios-status-chip ${getScenarioTone(scenario.status)}`}>
                        {scenario.status || 'pending'}
                      </span>
                      <span className="qa-test-suites-scenario-name">{scenario.name}</span>
                    </div>
                  ))}
                  {selectedSuite.scenarios.length > 6 ? (
                    <div className="qa-test-suites-more-row">
                      +{selectedSuite.scenarios.length - 6} test lain
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="qa-test-suites-empty compact">
                <div className="qa-test-suites-empty-title">Pilih atau buat daftar test</div>
                <p className="qa-test-suites-empty-copy">
                  Detail menjalankan test akan muncul setelah ada daftar terpilih.
                </p>
              </div>
            )}
          </section>
        </aside>
      </div>

      <section className="qa-panel qa-test-suites-create-panel p-5">
        <div className="qa-test-suites-panel-header">
          <div>
            <h2 className="qa-scenarios-list-title">
              {isEditingSuite ? 'Ubah daftar test' : 'Buat daftar test baru'}
            </h2>
            <p className="qa-scenarios-list-copy">
              {isEditingSuite
                ? 'Tambah atau hapus test, lalu simpan perubahan untuk run berikutnya.'
                : 'Pilih test yang sering dipakai, beri nama yang mudah dikenali, lalu simpan.'}
            </p>
          </div>
          <div className="qa-test-suites-selected-count">
            {selectedScenarios.length} dipilih
          </div>
        </div>

        <div className="qa-test-suites-create-grid">
          <div className="qa-test-suites-form-column">
            <label className="qa-test-suites-field">
              <span>Nama daftar test</span>
              <input
                className="qa-history-search-input qa-test-suites-input"
                value={suiteName}
                onChange={(event) => setSuiteName(event.target.value)}
                placeholder="Contoh: Cek cepat sebelum rilis"
              />
            </label>

            <label className="qa-test-suites-field">
              <span>Deskripsi</span>
              <textarea
                className="qa-test-suites-textarea"
                value={suiteDescription}
                onChange={(event) => setSuiteDescription(event.target.value)}
                placeholder="Kapan daftar ini dipakai dan area apa yang perlu dicek."
              />
            </label>

            <label className="qa-test-suites-field">
              <span>Lingkungan bawaan</span>
              <select
                className="qa-history-select"
                value={suiteEnvironment}
                onChange={(event) => setSuiteEnvironment(event.target.value as RunEnvironment)}
              >
                {runOptions.environments.map((environment) => (
                  <option key={environment.value} value={environment.value}>
                    {environment.label}
                  </option>
                ))}
              </select>
            </label>

            {actionMessage ? (
              <div className="qa-run-inline-alert is-warning">{actionMessage}</div>
            ) : null}

            <button
              type="button"
              onClick={handleSaveSuite}
              disabled={!canSaveSuite}
              className="qa-primary-btn inline-flex w-full items-center justify-center gap-2 rounded-[12px] px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-55"
            >
              {suiteMutationState === 'saving' ? (
                <ClockIcon className="h-4 w-4 animate-spin" />
              ) : (
                <PlusIcon className="h-4 w-4" />
              )}
              {suiteMutationState === 'saving'
                ? 'Menyimpan...'
                : isEditingSuite
                  ? 'Simpan perubahan'
                  : 'Simpan daftar test'}
            </button>
            {isEditingSuite ? (
              <button
                type="button"
                onClick={() => {
                  resetSuiteForm();
                  setActionMessage('Mode edit dibatalkan.');
                }}
                disabled={suiteMutationState !== 'idle'}
                className="qa-history-secondary-btn inline-flex w-full items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
              >
                <XIcon className="h-4 w-4" />
                Batal edit
              </button>
            ) : null}
          </div>

          <div className="qa-test-suites-picker-column">
            <div className="qa-test-suites-picker-toolbar">
              <select
                className="qa-history-select"
                value={selectedModule}
                onChange={(event) => setSelectedModule(event.target.value)}
                disabled={modulesLoading || modules.length === 0}
              >
                {modules.length === 0 ? <option value="">Area belum tersedia</option> : null}
                {modules.map((module) => (
                  <option key={module} value={module}>
                    {module}
                  </option>
                ))}
              </select>
              <div className="qa-history-search-wrap">
                <SearchIcon className="qa-history-search-icon h-4 w-4" />
                <input
                  className="qa-history-search-input"
                  value={scenarioSearch}
                  onChange={(event) => setScenarioSearch(event.target.value)}
                  disabled={!selectedModule}
                  placeholder="Cari test..."
                />
              </div>
            </div>

            {scenarioLoadError ? (
              <div className="qa-scenarios-empty-row is-error">{scenarioLoadError}</div>
            ) : null}

            <div className="qa-test-suites-picker-list" aria-busy={scenariosLoading}>
              {scenariosLoading ? (
                <div className="qa-scenarios-empty-row">Memuat test...</div>
              ) : null}

              {!scenariosLoading && scenarios.length === 0 ? (
                <div className="qa-scenarios-empty-row">
                  {selectedModule ? 'Tidak ada test di filter ini.' : 'Pilih area terlebih dahulu.'}
                </div>
              ) : null}

              {!scenariosLoading
                ? scenarios.map((scenario) => {
                    const isSelected = Boolean(selectedScenarioMap[scenario.id]);
                    return (
                      <button
                        key={scenario.id}
                        type="button"
                        onClick={() => toggleScenario(scenario)}
                        className={`qa-test-suites-picker-row ${isSelected ? 'is-selected' : ''}`}
                      >
                        <span className="qa-test-suites-picker-check">
                          {isSelected ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
                        </span>
                        <span className="qa-test-suites-picker-main">
                          <span className="qa-test-suites-picker-name">{scenario.name}</span>
                          <span className="qa-test-suites-picker-meta">
                            {scenario.module} / {scenario.priority || 'normal'} / {scenario.status || 'pending'}
                          </span>
                        </span>
                      </button>
                    );
                  })
                : null}
            </div>
          </div>

          <div className="qa-test-suites-selected-column">
            <div className="qa-test-suites-selected-title">Test terpilih</div>
            {selectedScenarios.length === 0 ? (
              <div className="qa-test-suites-selected-empty">
                Pilih test dari daftar untuk membuat daftar siap jalan.
              </div>
            ) : (
              <div className="qa-test-suites-selected-list">
                {selectedScenarios.map((scenario) => (
                  <div key={scenario.id} className="qa-test-suites-selected-row">
                    <div className="min-w-0">
                      <div className="qa-test-suites-selected-name">{scenario.name}</div>
                      <div className="qa-test-suites-selected-meta">{scenario.module}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSelectedScenario(scenario.id)}
                      className="qa-test-suites-remove-btn"
                      aria-label={`Hapus ${scenario.name} dari daftar test`}
                      title="Hapus dari daftar test"
                    >
                      <XIcon className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { ClockIcon, FileTextIcon, HistoryIcon, PlayIcon } from '@/components/common/icons';
import {
  createRun,
  getRunOptions,
  getRunUiParameterConfig,
} from '@/features/run-test/services/run-test-service';
import { RunOptions, RunType } from '@/features/run-test/types';
import { fetchTestScenariosData } from '@/features/test-cases/services/test-cases-service';
import { getStoredSession } from '@/lib/session/storage';

type RunSubmissionState = 'idle' | 'submitting' | 'success' | 'error';

function withAllScenarioCount(
  runOptions: RunOptions,
  totalScenarios: number
): RunOptions {
  const normalizedTotal = Math.max(0, Number(totalScenarios) || 0);

  return {
    ...runOptions,
    runTypes: runOptions.runTypes.map((item) => {
      if (item.value !== 'all') {
        return item;
      }

      return {
        ...item,
        totalToRun: normalizedTotal,
        desc: `Jalankan semua ${normalizedTotal} scenario test yang tersedia`,
      };
    }),
  };
}

function formatEstimatedTimeByScenarioCount(
  totalScenarios: number,
  estimatedMinutesPerScenario: number
): string {
  const normalizedCount = Math.max(0, Number(totalScenarios) || 0);
  if (normalizedCount === 0) {
    return '~0 menit';
  }

  const totalMinutes = Math.max(
    1,
    Math.round(normalizedCount * estimatedMinutesPerScenario)
  );
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) {
    return `~${hours} jam ${minutes} menit`;
  }
  if (hours > 0) {
    return `~${hours} jam`;
  }
  return `~${totalMinutes} menit`;
}

export default function RunTestPageContent() {
  const searchParams = useSearchParams();
  const [runOptions, setRunOptions] = useState<RunOptions>(() => getRunOptions());
  const [environment, setEnvironment] = useState<'staging' | 'production'>('staging');
  const [estimatedMinutesPerScenario, setEstimatedMinutesPerScenario] = useState(2.5);
  const [runType, setRunType] = useState<RunType>('all');
  const [autoHeal, setAutoHeal] = useState(false);
  const [selectedScenarioIds, setSelectedScenarioIds] = useState<string[]>([]);
  const [countLoaded, setCountLoaded] = useState(false);
  const [submissionState, setSubmissionState] =
    useState<RunSubmissionState>('idle');
  const [submissionError, setSubmissionError] = useState('');
  const [submissionResult, setSubmissionResult] = useState<{
    batchId: string;
    queuedCount: number;
    status: string;
    queueInsights?: {
      batchRemaining: number;
      inProgress: number;
      queueAhead: number;
    };
  } | null>(null);

  useEffect(() => {
    const queryRunType = searchParams.get('runType');
    if (queryRunType === 'selected') {
      setRunType('selected');
    }

    const rawScenarioIds = searchParams.get('scenarioIds') || '';
    const parsedScenarioIds = rawScenarioIds
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);

    setSelectedScenarioIds(parsedScenarioIds);
  }, [searchParams]);

  // Point 1: merge two separate effects into one Promise.all
  useEffect(() => {
    let cancelled = false;

    async function syncInitialData() {
      const [scenarioResult, runtimeConfig] = await Promise.all([
        fetchTestScenariosData(),
        getRunUiParameterConfig(),
      ]);
      if (cancelled) return;

      // Point 4: use pagination.totalCount (actual total) not scenarios.length (page slice)
      if (!scenarioResult.error) {
        const total = scenarioResult.pagination?.totalCount ?? scenarioResult.scenarios.length;
        setRunOptions((prev) => withAllScenarioCount(prev, total));
        setCountLoaded(true);
      }

      setEstimatedMinutesPerScenario(runtimeConfig.estimatedMinutesPerScenario);
    }

    syncInitialData();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRun() {
    setSubmissionError('');
    setSubmissionResult(null);

    const session = getStoredSession();
    if (!session?.authId) {
      setSubmissionState('error');
      setSubmissionError('Session tidak valid. Silakan login ulang.');
      return;
    }

    if (runType === 'selected' && selectedScenarioIds.length === 0) {
      setSubmissionState('error');
      setSubmissionError('Pilih minimal 1 scenario untuk dijalankan.');
      return;
    }

    setSubmissionState('submitting');

    const result = await createRun({
      environmentCode: environment,
      runType,
      scenarioIds: runType === 'selected' ? selectedScenarioIds : undefined,
      requestedBy: session.authId,
      workspaceCode: session.workspaceCode,
      autoHeal,
    });

    if (!result.success) {
      setSubmissionState('error');
      setSubmissionError(result.error || 'Gagal membuat antrean test.');
      return;
    }

    setSubmissionResult({
      batchId: result.batchId,
      queuedCount: result.queuedCount,
      status: result.status,
      queueInsights: result.queueInsights,
    });
    setSubmissionState('success');
  }

  const visibleRunTypes = runOptions.runTypes.filter(
    (item) => item.value !== 'failed'
  );
  const selectedRunType =
    visibleRunTypes.find((item) => item.value === runType) ||
    visibleRunTypes[0] ||
    runOptions.runTypes[0];
  const isSelectedWithoutScenarios =
    runType === 'selected' && selectedScenarioIds.length === 0;
  // Point 4: show '--' while count is loading to avoid stale mock number
  const totalToRun =
    runType === 'selected'
      ? selectedScenarioIds.length
      : countLoaded
      ? selectedRunType.totalToRun
      : null;
  const estimatedTime = isSelectedWithoutScenarios
    ? '-'
    : totalToRun === null
    ? '--'
    : formatEstimatedTimeByScenarioCount(
        totalToRun,
        estimatedMinutesPerScenario
      );
  const environmentOptions = runOptions.environments;
  const selectedEnvironmentLabel =
    environmentOptions.find((env) => env.value === environment)?.label ?? environment;

  return (
    <div className="qa-run-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Jalankan test</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Jalankan test</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Pilih environment dan jenis test yang sudah tersedia, lalu kirim ke antrean eksekusi
            tanpa mengubah alur saat ini.
          </p>
        </div>

        <div className="qa-topbar-right">
          <span className="qa-badge qa-badge-green inline-flex items-center gap-1.5">
            <span className="qa-live-dot h-2 w-2 rounded-full bg-[var(--qa-sage-400)]" />
            Siap
          </span>
        </div>
      </div>

      <div className="qa-run-summary-grid">
        <article className="qa-run-summary-card is-sage">
          <div className="qa-run-summary-value">{selectedEnvironmentLabel}</div>
          <div className="qa-run-summary-label">Environment</div>
        </article>
        <article className="qa-run-summary-card is-mist">
          <div className="qa-run-summary-value">{totalToRun ?? '--'}</div>
          <div className="qa-run-summary-label">Scenario yang dijalankan</div>
        </article>
        <article className="qa-run-summary-card is-amber">
          <div className="qa-run-summary-value">{estimatedTime}</div>
          <div className="qa-run-summary-label">Estimasi waktu</div>
        </article>
      </div>

      <div className="qa-run-grid">
        <section className="qa-panel qa-run-panel p-6">
          <div className="mb-5">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Environment test
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Gunakan pilihan environment yang sudah tersedia di sistem.
            </p>
          </div>

          <div className="qa-run-option-list">
            {environmentOptions.map((env) => (
              <label
                key={env.value}
                className={`qa-run-option ${environment === env.value ? 'is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="environment"
                  value={env.value}
                  checked={environment === env.value}
                  onChange={(e) =>
                    setEnvironment(e.target.value as 'staging' | 'production')
                  }
                  className="qa-run-radio h-4 w-4"
                />
                <div className="min-w-0 flex-1">
                  <div className="qa-run-option-title">{env.label}</div>
                  <div className="qa-run-option-copy">{env.description}</div>
                </div>
              </label>
            ))}
          </div>
        </section>

        <section className="qa-panel qa-run-panel p-6">
          <div className="mb-5">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Jenis test
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">
              Jenis test mengikuti opsi yang tersedia tanpa menambah perilaku baru.
            </p>
          </div>

          <div className="qa-run-option-list">
            {visibleRunTypes.map((item) => (
              <label
                key={item.value}
                className={`qa-run-option ${runType === item.value ? 'is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="runType"
                  value={item.value}
                  checked={runType === item.value}
                  onChange={(e) => setRunType(e.target.value as RunType)}
                  className="qa-run-radio h-4 w-4"
                />
                <div className="min-w-0 flex-1">
                  <div className="qa-run-option-title">{item.title}</div>
                  <div className="qa-run-option-copy">{item.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </section>
      </div>

      <section className="qa-panel qa-run-summary-panel p-6">
        <div className="mb-5">
          <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
            Ringkasan test
          </h2>
          <p className="qa-section-subtitle mt-1 text-xs">
            Ringkasan pengiriman saat ini berdasarkan pilihan environment dan jenis test.
          </p>
        </div>

        <div className="qa-run-metric-grid">
          <div className="qa-run-metric-card">
            <div className="qa-run-metric-label">Environment</div>
            <div className="qa-run-metric-value">{selectedEnvironmentLabel}</div>
          </div>
          <div className="qa-run-metric-card">
            <div className="qa-run-metric-label">Scenario yang dijalankan</div>
            <div className="qa-run-metric-value">{totalToRun ?? '--'}</div>
          </div>
          <div className="qa-run-metric-card">
            <div className="qa-run-metric-label">Estimasi waktu</div>
            <div className="qa-run-metric-value">{estimatedTime}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAutoHeal((prev) => !prev)}
          aria-pressed={autoHeal}
          className={`mt-5 flex w-full items-start gap-3 rounded-[12px] border p-4 text-left transition-colors ${
            autoHeal
              ? 'border-[var(--qa-sage-400)] bg-[var(--qa-sage-50)]'
              : 'border-[var(--qa-sage-100)] bg-white hover:border-[var(--qa-sage-300)]'
          }`}
        >
          <span
            className={`relative mt-0.5 inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${
              autoHeal ? 'bg-[var(--qa-sage-500)]' : 'bg-[var(--qa-sage-100)]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                autoHeal ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--qa-text-main)]">
              Jalankan dengan auto-heal
              <span className="qa-badge qa-badge-amber text-[10px]">Eksperimental</span>
            </span>
            <span className="mt-0.5 block text-[11.5px] text-[var(--qa-text-light)]">
              Saat sebuah langkah gagal, worker akan menutup pop-up/alert tak terduga lalu mencoba
              ulang otomatis, dan mencatat tiap penyembuhan untuk ditinjau. Tidak mengubah scenario
              tersimpan.
            </span>
          </span>
        </button>

        <div className="mt-6 space-y-4">
          {runType === 'selected' && selectedScenarioIds.length === 0 ? (
            <div className="qa-run-inline-alert is-warning">
              Pilihan ini membutuhkan scenario dari halaman daftar test scenario.
            </div>
          ) : null}

          {submissionState === 'error' && submissionError ? (
            <ActionableErrorBox
              compact
              title="Test belum bisa dikirim"
              message={submissionError}
              description="Periksa pilihan environment dan scenario, lalu coba kirim ulang."
            />
          ) : null}

          {submissionState === 'success' && submissionResult ? (
            <div className="qa-run-success-alert">
              <div className="qa-run-success-title">Test berhasil masuk antrean</div>
              <div className="qa-run-success-meta mt-1">
                ID antrean: {submissionResult.batchId || '-'}
              </div>
              <div className="qa-run-success-meta">
                Antrean di depan: {submissionResult.queueInsights?.queueAhead ?? '-'}
              </div>
              <div className="qa-run-success-meta">
                Sedang berjalan: {submissionResult.queueInsights?.inProgress ?? '-'}
              </div>
              <div className="qa-run-success-meta">
                Sisa test Anda: {submissionResult.queueInsights?.batchRemaining ?? submissionResult.queuedCount}
              </div>
              <div className="qa-run-success-meta">
                Status: {submissionResult.status}
              </div>
              {submissionResult.batchId ? (
                <Link
                  href={`/execution-history/${encodeURIComponent(submissionResult.batchId)}`}
                  className="qa-run-start-btn mt-3 flex w-full items-center justify-center gap-2 rounded-[12px] py-3 text-sm font-semibold"
                >
                  <HistoryIcon className="h-4 w-4" />
                  Lihat progress eksekusi
                </Link>
              ) : null}
            </div>
          ) : null}

          <button
            onClick={handleRun}
            disabled={submissionState === 'submitting'}
            className="qa-run-start-btn flex w-full items-center justify-center gap-2 rounded-[14px] py-4 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submissionState === 'submitting' ? (
              <ClockIcon className="h-5 w-5 animate-spin" />
            ) : (
              <PlayIcon className="h-5 w-5" />
            )}
            {submissionState === 'submitting' ? 'Mengirim test...' : 'Mulai jalankan test'}
          </button>

          {runType === 'selected' && selectedScenarioIds.length === 0 ? (
            <Link
              href="/test-cases"
              className="qa-run-secondary-btn flex w-full items-center justify-center gap-2 rounded-[14px] py-3 text-sm font-semibold"
            >
              <FileTextIcon className="h-4 w-4" />
              Pilih scenario terlebih dahulu
            </Link>
          ) : null}

          {submissionState === 'submitting' ? (
            <div className="qa-run-progress-note">
              <ClockIcon className="h-4 w-4 animate-spin" />
              <span>Menyiapkan eksekusi test...</span>
            </div>
          ) : null}

          {runType === 'selected' && selectedScenarioIds.length > 0 ? (
            <div className="qa-run-selection-note">
              Scenario terpilih dari tautan: {selectedScenarioIds.length}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

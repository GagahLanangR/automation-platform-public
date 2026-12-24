'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  DownloadIcon,
  PlayIcon,
  SearchIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import {
  ExecutionHistoryPaginationLoading,
  ExecutionHistoryRowsLoading,
  ExecutionHistorySummaryLoading,
} from '@/components/execution-history/execution-history-page-loading';
import {
  getExecutionHistoryEnvironmentOptions,
  getExecutionHistoryBundle,
} from '@/features/execution-history/services/execution-history-service';
import {
  ExecutionHistoryListItem,
  ExecutionHistoryResponse,
  ExecutionHistorySummary,
  ExecutionResultSummary,
} from '@/features/execution-history/types';
import { getStoredSession } from '@/lib/session/storage';

const STATUS_OPTIONS = ['all', 'pass', 'fail', 'running', 'pending'] as const;
const DEFAULT_PAGINATION: NonNullable<ExecutionHistoryResponse['pagination']> = {
  page: 1,
  pageSize: 10,
  totalCount: 0,
  totalPages: 0,
  hasNextPage: false,
  hasPreviousPage: false,
};

function toTitleWords(value: string): string {
  return value
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildSessionIdentity() {
  const session = getStoredSession();
  const rawName = session?.loginId || session?.userId || session?.authId || 'QA Team';
  const displayName = toTitleWords(rawName) || 'QA Team';
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'QA';

  return {
    authId: session?.authId || '',
    displayName,
    initials,
  };
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeStatus(status: string): 'pass' | 'fail' | 'running' | 'pending' {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'pass' || normalized === 'passed' || normalized === 'completed') {
    return 'pass';
  }
  if (normalized === 'fail' || normalized === 'failed' || normalized === 'error') {
    return 'fail';
  }
  if (normalized === 'running' || normalized === 'in_progress') {
    return 'running';
  }
  return 'pending';
}

function getEnvironmentTone(environment: string): 'blue' | 'green' | 'amber' {
  const normalized = environment.trim().toLowerCase();
  if (normalized.includes('prod')) return 'green';
  if (normalized.includes('uat') || normalized.includes('demo')) return 'amber';
  return 'blue';
}

function parseDurationToSeconds(value: string): number | null {
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === '-') return null;
  if (normalized.includes('running')) return null;

  const minuteMatch = normalized.match(/(\d+(?:\.\d+)?)m/);
  const secondMatch = normalized.match(/(\d+(?:\.\d+)?)s/);
  const minutes = minuteMatch ? Number.parseFloat(minuteMatch[1]) * 60 : 0;
  const seconds = secondMatch ? Number.parseFloat(secondMatch[1]) : 0;
  const total = minutes + seconds;
  return Number.isFinite(total) && total > 0 ? total : null;
}

function getDurationBarWidth(duration: string): number {
  const seconds = parseDurationToSeconds(duration);
  if (seconds === null) return 24;
  return Math.max(16, Math.min(86, Math.round((seconds / 5) * 100)));
}

function getDurationTone(duration: string, status: string): 'sage' | 'amber' | 'rose' {
  const normalizedStatus = normalizeStatus(status);
  if (normalizedStatus === 'fail') return 'rose';
  const seconds = parseDurationToSeconds(duration);
  if (seconds !== null && seconds >= 3) return 'amber';
  return 'sage';
}

function getStatusPillClass(status: string): string {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'qa-badge qa-badge-green';
  if (normalized === 'fail') return 'qa-badge qa-badge-rose';
  if (normalized === 'running') return 'qa-badge qa-badge-blue';
  return 'qa-badge qa-badge-amber';
}

function getStatusLabel(status: string): string {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'Lulus';
  if (normalized === 'fail') return 'Gagal';
  if (normalized === 'running') return 'Berjalan';
  return 'Menunggu';
}

function buildSummary(executions: ExecutionHistoryListItem[]) {
  const totalRuns = executions.length;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  const durationValues: number[] = [];

  for (const execution of executions) {
    totalPassed += toNumber(execution.results?.passed);
    totalFailed +=
      toNumber(execution.results?.failed) + toNumber(execution.results?.error);
    totalSkipped +=
      toNumber(execution.results?.skipped) + toNumber(execution.results?.cancelled);

    const seconds = parseDurationToSeconds(execution.duration);
    if (seconds !== null) {
      durationValues.push(seconds);
    }
  }

  const considered = totalPassed + totalFailed + totalSkipped + executions.reduce((sum, item) => {
    return sum + toNumber(item.results?.pending) + toNumber(item.results?.running);
  }, 0);
  const passRate = considered > 0 ? (totalPassed / considered) * 100 : 0;
  const avgDurationSeconds =
    durationValues.length > 0
      ? durationValues.reduce((sum, value) => sum + value, 0) / durationValues.length
      : 0;

  return {
    totalRuns,
    passRate,
    totalFailed,
    avgDurationSeconds,
    skipped: totalSkipped,
    results: executions.reduce(
      (acc, execution) => ({
        passed: acc.passed + toNumber(execution.results?.passed),
        failed: acc.failed + toNumber(execution.results?.failed),
        pending: acc.pending + toNumber(execution.results?.pending),
        running: acc.running + toNumber(execution.results?.running),
        error: acc.error + toNumber(execution.results?.error),
        skipped: acc.skipped + toNumber(execution.results?.skipped),
        cancelled: acc.cancelled + toNumber(execution.results?.cancelled),
      }),
      {
        passed: 0,
        failed: 0,
        pending: 0,
        running: 0,
        error: 0,
        skipped: 0,
        cancelled: 0,
      }
    ),
  };
}

function formatAverageDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--';
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}m ${String(remainder).padStart(2, '0')}s`;
}

function formatResultMeta(results: ExecutionResultSummary): string {
  const parts: string[] = [];
  if (toNumber(results.passed) > 0) parts.push(`${results.passed} lulus`);
  if (toNumber(results.failed) > 0) parts.push(`${results.failed} gagal`);
  if (toNumber(results.error) > 0) parts.push(`${results.error} error`);
  if (toNumber(results.pending) > 0) parts.push(`${results.pending} menunggu`);
  if (toNumber(results.running) > 0) parts.push(`${results.running} berjalan`);
  if (toNumber(results.skipped) > 0) parts.push(`${results.skipped} dilewati`);
  if (toNumber(results.cancelled) > 0) parts.push(`${results.cancelled} dibatalkan`);
  return parts.join(' • ') || 'Belum ada ringkasan hasil';
}

function toCsvRows(items: ExecutionHistoryListItem[]): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [
    ['Nama Run', 'Environment', 'Dijalankan Oleh', 'Durasi', 'Waktu Mulai', 'Status', 'Hasil'].join(','),
    ...items.map((item) =>
      [
        escape(item.runName),
        escape(item.environment),
        escape(item.requestedBy || '-'),
        escape(item.duration),
        escape(item.startTime),
        escape(getStatusLabel(item.status)),
        escape(formatResultMeta(item.results)),
      ].join(',')
    ),
  ];
  return lines.join('\n');
}

export default function ExecutionHistoryPageContent() {
  const router = useRouter();
  const pageSizeOptions = [10, 25, 50];
  const [identity, setIdentity] = useState(() => buildSessionIdentity());
  const [executions, setExecutions] = useState<ExecutionHistoryListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [debouncedDateFrom, setDebouncedDateFrom] = useState('');
  const [debouncedDateTo, setDebouncedDateTo] = useState('');
  const [statusFilter, setStatusFilter] =
    useState<(typeof STATUS_OPTIONS)[number]>('all');
  const [environmentFilter, setEnvironmentFilter] = useState('all');
  const [environmentOptions, setEnvironmentOptions] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [environmentOptionsError, setEnvironmentOptionsError] = useState('');
  const [environmentOptionsReloadToken, setEnvironmentOptionsReloadToken] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [pagination, setPagination] =
    useState<NonNullable<ExecutionHistoryResponse['pagination']>>(DEFAULT_PAGINATION);
  const [summary, setSummary] = useState<ExecutionHistorySummary>(() => buildSummary([]));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedDateFrom(dateFrom.trim());
      setDebouncedDateTo(dateTo.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [dateFrom, dateTo]);

  useEffect(() => {
    let cancelled = false;

    async function loadEnvironmentOptions() {
      const sessionIdentity = buildSessionIdentity();
      if (!sessionIdentity.authId) {
        if (!cancelled) {
          setEnvironmentOptions([]);
          setEnvironmentOptionsError('');
        }
        return;
      }

      const result = await getExecutionHistoryEnvironmentOptions(sessionIdentity.authId, {
        scope: 'workspace',
      });

      if (cancelled) return;

      if (result.error) {
        setEnvironmentOptionsError(result.error);
        return;
      }

      setEnvironmentOptionsError('');
      setEnvironmentOptions(result.environments);
      setEnvironmentFilter((current) => {
        if (current === 'all') return current;
        return result.environments.some((environment) => environment.id === current)
          ? current
          : 'all';
      });
    }

    loadEnvironmentOptions();

    return () => {
      cancelled = true;
    };
  }, [environmentOptionsReloadToken]);

  useEffect(() => {
    let cancelled = false;

    async function loadExecutions() {
      setIsLoading(true);
      setError('');

      const sessionIdentity = buildSessionIdentity();
      setIdentity(sessionIdentity);

      if (!sessionIdentity.authId) {
        if (!cancelled) {
          setExecutions([]);
          setPagination(DEFAULT_PAGINATION);
          setSummary(buildSummary([]));
          setError('Session tidak ditemukan. Silakan login ulang.');
          setIsLoading(false);
        }
        return;
      }

      const requestOptions = {
        page: currentPage,
        pageSize,
        query: debouncedQuery,
        status: statusFilter,
        environmentId: environmentFilter,
        dateFrom: debouncedDateFrom,
        dateTo: debouncedDateTo,
        // Request workspace scope; the API downgrades per role — QA Admin sees all
        // workspace runs, QA falls back to self (own runs + scheduled suite runs).
        scope: 'workspace' as const,
      };
      const { history: result, summary: summaryResult } = await getExecutionHistoryBundle(
        sessionIdentity.authId,
        requestOptions
      );

      if (cancelled) return;

      setExecutions(result.executions);
      setError(result.error || '');
      setSummary(
        summaryResult.enabled && summaryResult.summary
          ? summaryResult.summary
          : buildSummary(result.executions)
      );
      setPagination(result.pagination || {
        ...DEFAULT_PAGINATION,
        page: currentPage,
        pageSize,
      });
      if (result.filterOptions?.environments?.length) {
        setEnvironmentOptions((current) =>
          current.length > 0 ? current : result.filterOptions?.environments || []
        );
      }
      setIsLoading(false);
    }

    loadExecutions();

    return () => {
      cancelled = true;
    };
  }, [
    currentPage,
    debouncedDateFrom,
    debouncedDateTo,
    debouncedQuery,
    environmentFilter,
    pageSize,
    reloadToken,
    statusFilter,
  ]);

  const totalPages = Math.max(1, pagination.totalPages || 1);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedExecutions = executions;
  const totalCount = pagination.totalCount;
  const showingFrom = totalCount === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const showingTo =
    paginatedExecutions.length === 0
      ? 0
      : Math.min(showingFrom + paginatedExecutions.length - 1, totalCount);
  const showInitialSummaryLoading = isLoading && executions.length === 0 && !error;

  function handleExportCsv() {
    const csv = toCsvRows(paginatedExecutions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'execution-history.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="qa-history-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Riwayat eksekusi</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Riwayat Eksekusi</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Seluruh history test run yang sudah terfilter dan tersortir rapi.
          </p>
        </div>

        <div className="qa-topbar-right">
          <button
            type="button"
            onClick={handleExportCsv}
            title={`Unduh ${paginatedExecutions.length} baris halaman ini sebagai CSV`}
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            <DownloadIcon className="h-4 w-4" />
            Unduh CSV halaman ini
          </button>
          <button
            type="button"
            onClick={() => router.push('/run-test')}
            className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
          >
            <PlayIcon className="h-4 w-4" />Jalankan test baru
          </button>
        </div>
      </div>

      {showInitialSummaryLoading ? (
        <ExecutionHistorySummaryLoading />
      ) : (
        <div className="qa-history-summary-grid">
          <div className="qa-history-mini-card">
            <div className="qa-history-mini-value">
              {summary.totalRuns.toLocaleString('id-ID')}
            </div>
            <div className="qa-history-mini-label">Run ditemukan</div>
          </div>
          <div className="qa-history-mini-card is-sage">
            <div className="qa-history-mini-value text-[var(--qa-sage-500)]">
              {summary.passRate.toFixed(1)}%
            </div>
            <div className="qa-history-mini-label">Rasio lulus</div>
          </div>
          <div className="qa-history-mini-card is-rose">
            <div className="qa-history-mini-value text-[var(--qa-rose-deep)]">
              {summary.totalFailed.toLocaleString('id-ID')}
            </div>
            <div className="qa-history-mini-label">Total gagal</div>
          </div>
          <div className="qa-history-mini-card is-mist">
            <div className="qa-history-mini-value text-[var(--qa-mist-400)]">
              {formatAverageDuration(summary.avgDurationSeconds)}
            </div>
            <div className="qa-history-mini-label">Rata-rata durasi</div>
          </div>
          <div className="qa-history-mini-card is-amber">
            <div className="qa-history-mini-value text-[var(--qa-amber-deep)]">
              {summary.skipped.toLocaleString('id-ID')}
            </div>
            <div className="qa-history-mini-label">Dilewati</div>
          </div>
        </div>
      )}

      <div className="qa-history-filter-bar">
        <div className="qa-history-search-wrap">
          <SearchIcon className="qa-history-search-icon h-4 w-4" />
          <input
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setCurrentPage(1);
            }}
            className="qa-history-search-input"
            placeholder="Cari nama run..."
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as (typeof STATUS_OPTIONS)[number]);
            setCurrentPage(1);
          }}
          className="qa-history-select"
        >
          <option value="all">Semua Status</option>
          <option value="pass">Lulus</option>
          <option value="fail">Gagal</option>
          <option value="running">Berjalan</option>
          <option value="pending">Menunggu</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(event) => {
            setDateFrom(event.target.value);
            setCurrentPage(1);
          }}
          className="qa-history-select"
          aria-label="Tanggal mulai"
        />

        <input
          type="date"
          value={dateTo}
          onChange={(event) => {
            setDateTo(event.target.value);
            setCurrentPage(1);
          }}
          className="qa-history-select"
          aria-label="Tanggal akhir"
        />

        <select
          value={environmentFilter}
          onChange={(event) => {
            setEnvironmentFilter(event.target.value);
            setCurrentPage(1);
          }}
          className="qa-history-select"
        >
          <option value="all">Semua environment</option>
          {environmentOptions.map((environment) => (
            <option key={environment.id} value={environment.id}>
              {environment.label}
            </option>
          ))}
        </select>

        <select
          value={String(pageSize)}
          onChange={(event) => {
            setPageSize(Number(event.target.value));
            setCurrentPage(1);
          }}
          className="qa-history-select"
        >
          {pageSizeOptions.map((option) => (
            <option key={option} value={option}>
              {option} per halaman
            </option>
          ))}
        </select>

      </div>

      {environmentOptionsError ? (
        <ActionableErrorBox
          compact
          tone="warning"
          className="mb-4"
          title="Daftar environment belum bisa dimuat"
          message={environmentOptionsError}
          description="Filter tetap bisa dipakai dari data halaman saat ini, tetapi opsi global workspace belum lengkap."
          actions={[
            {
              label: 'Muat ulang opsi',
              variant: 'primary',
              onClick: () => setEnvironmentOptionsReloadToken((value) => value + 1),
            },
          ]}
        />
      ) : null}

      <div className="qa-history-list-shell" aria-busy={isLoading}>
        <div className="qa-history-row-header">
          <div>Nama scenario</div>
          <div>Environment</div>
          <div>Dijalankan Oleh</div>
          <div>Durasi</div>
          <div>Timestamp</div>
          <div>Status</div>
        </div>

        {isLoading ? (
          <>
            <div className="sr-only" role="status">
              Memuat riwayat eksekusi...
            </div>
            <ExecutionHistoryRowsLoading />
          </>
        ) : null}

        {!isLoading && error ? (
          <ActionableErrorBox
            className="m-5"
            title="Riwayat eksekusi gagal dimuat"
            message={error}
            description="Coba muat ulang data. Jika masih gagal, gunakan filter tanggal/status yang lebih sempit."
            actions={[
              {
                label: 'Muat ulang',
                variant: 'primary',
                onClick: () => setReloadToken((value) => value + 1),
              },
            ]}
          />
        ) : null}

        {!isLoading && !error && paginatedExecutions.length === 0 ? (
          <div className="qa-history-empty-row" style={{ flexDirection: 'column', gap: '8px', padding: '32px 20px' }}>
            <span>Tidak ada hasil yang cocok dengan filter aktif.</span>
            {(debouncedQuery || statusFilter !== 'all' || environmentFilter !== 'all' || debouncedDateFrom || debouncedDateTo) ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('all');
                  setEnvironmentFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setCurrentPage(1);
                }}
                className="qa-history-secondary-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-medium"
              >
                Hapus semua filter
              </button>
            ) : null}
          </div>
        ) : null}

        {!isLoading && !error
          ? paginatedExecutions.map((execution) => {
              const environmentTone = getEnvironmentTone(execution.environment);
              const durationTone = getDurationTone(execution.duration, execution.status);
              const durationWidth = getDurationBarWidth(execution.duration);

              return (
                <button
                  key={execution.id}
                  type="button"
                  onClick={() => router.push(`/execution-history/${execution.id}`)}
                  aria-label="Lihat detail hasil test"
                  title="Lihat detail hasil test"
                  className="qa-history-row"
                >
                  <div>
                    <div className="qa-history-scenario">{execution.runName}</div>
                    <div className="qa-history-meta-line">
                      {execution.total > 0 ? (
                        <>
                          <span>{execution.total} scenario</span>
                          <span>&bull;</span>
                        </>
                      ) : null}
                      <span>{formatResultMeta(execution.results)}</span>
                    </div>
                  </div>

                  <div>
                    <span className={`qa-env-pill ${environmentTone} inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                      {execution.environment}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="qa-history-avatar">
                      {execution.requestedBy
                        ? execution.requestedBy.charAt(0).toUpperCase()
                        : identity.initials}
                    </div>
                    <span className="qa-history-meta-text">
                      {execution.requestedBy || identity.displayName}
                    </span>
                  </div>

                  <div>
                    <div className="qa-history-meta-text">{execution.duration || '-'}</div>
                    <div
                      className={`qa-history-duration-bar ${durationTone}`}
                      style={{ width: `${durationWidth}%` }}
                    />
                  </div>

                  <div className="qa-history-meta-text">{execution.startTime}</div>

                  <div className="flex flex-col items-start gap-1">
                    <span className={getStatusPillClass(execution.status)}>
                      {getStatusLabel(execution.status)}
                    </span>
                    {execution.healedAfter ? (
                      <span
                        className="qa-badge qa-badge-amber text-[10px]"
                        title="Run ini lulus, tapi perlu perbaikan otomatis (auto-heal). Tinjau agar bukan 'hijau palsu'."
                      >
                        🩹 Lulus setelah perbaikan
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })
          : null}

        {isLoading ? (
          <ExecutionHistoryPaginationLoading />
        ) : (
          <div className="qa-history-pagination">
            <div className="qa-history-pagination-text">
              Menampilkan {showingFrom}-{showingTo} dari {totalCount} hasil
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={!pagination.hasPreviousPage}
                className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                &larr; Sebelumnya
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={!pagination.hasNextPage}
                className="qa-primary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                Berikutnya &rarr;
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

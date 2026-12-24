const EXECUTION_HISTORY_LOADING_STATS = [
  'runs',
  'pass-rate',
  'failed',
  'duration',
  'skipped',
] as const;

const EXECUTION_HISTORY_LOADING_FILTERS = ['search', 'status', 'environment', 'page-size', 'advanced'] as const;
const EXECUTION_HISTORY_LOADING_ROWS = ['row-1', 'row-2', 'row-3', 'row-4', 'row-5', 'row-6'] as const;

export function ExecutionHistorySummaryLoading() {
  return (
    <div className="qa-history-summary-grid">
      {EXECUTION_HISTORY_LOADING_STATS.map((item, index) => (
        <div
          key={item}
          className="qa-history-mini-card qa-skeleton-card qa-fade-up"
          style={{ animationDelay: `${40 + index * 45}ms` }}
        >
          <span className="qa-skeleton-line h-7 w-20" />
          <span className="qa-skeleton-line mt-3 h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

export function ExecutionHistoryFilterLoading() {
  return (
    <div className="qa-history-filter-bar">
      {EXECUTION_HISTORY_LOADING_FILTERS.map((item, index) => (
        <span
          key={item}
          className={index === 0 ? 'qa-skeleton-pill h-11 min-w-[240px] flex-1' : 'qa-skeleton-pill h-11 w-40'}
        />
      ))}
    </div>
  );
}

export function ExecutionHistoryRowsLoading() {
  return (
    <>
      {EXECUTION_HISTORY_LOADING_ROWS.map((row, index) => (
        <div
          key={row}
          aria-hidden="true"
          className="qa-history-row qa-fade-up"
          style={{
            animationDelay: `${120 + index * 60}ms`,
            cursor: 'default',
            pointerEvents: 'none',
          }}
        >
          <span className="qa-skeleton-line h-4 w-4/5" />
          <span className="qa-skeleton-pill h-6 w-24" />
          <span className="qa-skeleton-line h-4 w-28" />
          <span className="qa-skeleton-line h-4 w-16" />
          <span className="qa-skeleton-line h-4 w-32" />
          <span className="qa-skeleton-pill h-6 w-20" />
        </div>
      ))}
    </>
  );
}

export function ExecutionHistoryPaginationLoading() {
  return (
    <div className="qa-history-pagination">
      <span className="qa-skeleton-line h-3 w-44" />
      <div className="flex items-center gap-2">
        <span className="qa-skeleton-pill h-9 w-24" />
        <span className="qa-skeleton-pill h-9 w-24" />
      </div>
    </div>
  );
}

export function ExecutionHistoryPageLoading() {
  return (
    <div className="qa-history-page qa-dashboard-loading qa-fade-up" aria-busy="true">
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan riwayat eksekusi...
      </div>

      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Riwayat eksekusi</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Riwayat Eksekusi</h1>
          <p className="qa-page-subtitle mt-1 text-sm">Memuat halaman riwayat eksekusi...</p>
        </div>
      </div>

      <ExecutionHistorySummaryLoading />
      <ExecutionHistoryFilterLoading />

      <div className="qa-history-list-shell">
        <div className="qa-history-row-header">
          <div>Nama scenario</div>
          <div>Environment</div>
          <div>Dijalankan Oleh</div>
          <div>Durasi</div>
          <div>Timestamp</div>
          <div>Status</div>
        </div>

        <ExecutionHistoryRowsLoading />
        <ExecutionHistoryPaginationLoading />
      </div>
    </div>
  );
}

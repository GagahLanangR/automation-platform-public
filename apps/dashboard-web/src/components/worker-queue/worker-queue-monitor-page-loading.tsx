const WORKER_QUEUE_LOADING_STATS = [
  'worker-total',
  'worker-active',
  'worker-offline',
  'queue-pending',
  'queue-running',
  'stuck-job',
] as const;

const WORKER_QUEUE_LOADING_WORKERS = ['worker-1', 'worker-2', 'worker-3'] as const;
const WORKER_QUEUE_LOADING_ROWS = ['queue-1', 'queue-2', 'queue-3', 'queue-4'] as const;
const WORKER_QUEUE_LOADING_STATUS = ['status-1', 'status-2', 'status-3', 'status-4'] as const;

function WorkerQueueRowsLoading({ compact = false }: { compact?: boolean }) {
  return (
    <>
      {(compact ? WORKER_QUEUE_LOADING_ROWS.slice(0, 2) : WORKER_QUEUE_LOADING_ROWS).map((row, index) => (
        <div
          key={row}
          className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0 lg:grid-cols-[1.2fr_0.7fr_0.8fr_0.7fr_1fr_0.9fr]"
          style={{ animationDelay: `${120 + index * 55}ms` }}
          aria-hidden="true"
        >
          <div className="min-w-0 space-y-2">
            <span className="qa-skeleton-line h-4 w-48 max-w-full" />
            <span className="qa-skeleton-line h-3 w-60 max-w-full" />
          </div>
          <span className="qa-skeleton-pill h-6 w-20" />
          <span className="qa-skeleton-line h-4 w-24" />
          <span className="qa-skeleton-line h-4 w-12" />
          <div className="space-y-2">
            <span className="qa-skeleton-line h-3 w-28" />
            <span className="qa-skeleton-line h-3 w-36" />
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="qa-skeleton-pill h-8 w-24" />
            <span className="qa-skeleton-pill h-8 w-28" />
          </div>
        </div>
      ))}
    </>
  );
}

function WorkerFleetLoading() {
  return (
    <>
      {WORKER_QUEUE_LOADING_WORKERS.map((row, index) => (
        <div
          key={row}
          className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0 lg:grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_1fr]"
          style={{ animationDelay: `${100 + index * 50}ms` }}
          aria-hidden="true"
        >
          <div className="min-w-0 space-y-2">
            <span className="qa-skeleton-line h-4 w-44 max-w-full" />
            <span className="qa-skeleton-line h-3 w-56 max-w-full" />
          </div>
          <span className="qa-skeleton-pill h-6 w-20" />
          <span className="qa-skeleton-line h-4 w-16" />
          <span className="qa-skeleton-line h-4 w-20" />
          <div className="space-y-2">
            <span className="qa-skeleton-line h-3 w-28" />
            <span className="qa-skeleton-line h-3 w-36" />
          </div>
        </div>
      ))}
    </>
  );
}

function QueueSummaryLoading() {
  return (
    <div className="space-y-3 p-4">
      {WORKER_QUEUE_LOADING_STATUS.map((item, index) => (
        <div key={item} className="flex items-center justify-between" style={{ animationDelay: `${index * 60}ms` }}>
          <span className="qa-skeleton-pill h-6 w-24" />
          <span className="qa-skeleton-line h-4 w-8" />
        </div>
      ))}
    </div>
  );
}

export function WorkerQueueMonitorPageLoading() {
  return (
    <div className="qa-history-page qa-dashboard-loading qa-fade-up" aria-busy="true">
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan Worker & Queue Monitor...
      </div>

      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Worker & Queue</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Worker & Queue Monitor</h1>
          <p className="qa-page-subtitle mt-1 text-sm">Memuat worker, antrean, dan status operasional...</p>
        </div>
      </div>

      <section className="qa-skeleton-card rounded-xl border border-[var(--qa-sage-100)] bg-white p-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="qa-skeleton-line h-3 w-40" />
            <span className="qa-skeleton-line mt-3 h-4 w-56" />
            <span className="qa-skeleton-line mt-3 h-3 w-full max-w-3xl" />
          </div>
          <span className="qa-skeleton-pill h-6 w-24" />
        </div>
      </section>

      <div className="qa-history-summary-grid">
        {WORKER_QUEUE_LOADING_STATS.map((item, index) => (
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

      <section className="qa-history-list-shell">
        <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] px-4 py-3">
          <div className="font-semibold text-[var(--qa-text)]">Worker Fleet</div>
          <div className="text-xs text-[var(--qa-text-light)]">Memuat worker</div>
        </div>
        <WorkerFleetLoading />
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="qa-history-list-shell">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] px-4 py-3">
            <div>
              <div className="font-semibold text-[var(--qa-text)]">Queue Terbaru</div>
              <div className="mt-0.5 text-xs text-[var(--qa-text-light)]">Memuat antrean terbaru</div>
            </div>
            <div className="text-xs text-[var(--qa-text-light)]">Memuat antrean</div>
          </div>
          <WorkerQueueRowsLoading />
        </div>

        <div className="space-y-4">
          <div className="qa-history-list-shell">
            <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 font-semibold text-[var(--qa-text)]">
              Queue Summary
            </div>
            <QueueSummaryLoading />
          </div>

          <div className="qa-history-list-shell">
            <div className="flex items-center gap-2 border-b border-[var(--qa-sage-100)] px-4 py-3 font-semibold text-[var(--qa-text)]">
              Stuck Job View
            </div>
            <WorkerQueueRowsLoading compact />
          </div>
        </div>
      </section>
    </div>
  );
}

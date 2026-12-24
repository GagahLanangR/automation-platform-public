const ADMIN_OPERABILITY_LOADING_STATS = [
  'active-workers',
  'pending-queue',
  'running-jobs',
  'failed-today',
  'average-duration',
  'artifact-storage',
  'runtime-configs',
  'active-sessions',
] as const;

const ADMIN_OPERABILITY_LOADING_ROWS = ['row-1', 'row-2', 'row-3', 'row-4'] as const;

function AdminOperabilityRowsLoading({ rows = ADMIN_OPERABILITY_LOADING_ROWS }: { rows?: readonly string[] }) {
  return (
    <>
      {rows.map((row, index) => (
        <div
          key={row}
          className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0"
          style={{ animationDelay: `${100 + index * 55}ms` }}
          aria-hidden="true"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="qa-skeleton-line h-4 w-44 max-w-full" />
            <span className="qa-skeleton-pill h-6 w-20" />
          </div>
          <span className="qa-skeleton-line mt-2 h-3 w-56 max-w-full" />
        </div>
      ))}
    </>
  );
}

function AdminOperabilityPanelLoading({ title }: { title: string }) {
  return (
    <section className="qa-history-card rounded-2xl p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="qa-skeleton-pill h-9 w-9 rounded-lg" />
          <div>
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">{title}</h2>
            <span className="qa-skeleton-line mt-2 h-3 w-32" />
          </div>
        </div>
        <span className="qa-skeleton-pill h-9 w-28" />
      </div>
      <div className="rounded-xl border border-[var(--qa-sage-100)]">
        <AdminOperabilityRowsLoading />
      </div>
    </section>
  );
}

export function AdminOperabilityDashboardPageLoading() {
  return (
    <div className="qa-dashboard-loading qa-fade-up space-y-6 p-4 sm:p-6 lg:p-8" aria-busy="true">
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan Admin Operability...
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="qa-section-eyebrow">Admin Operability</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
            Ringkasan operasional
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--qa-text-sub)]">
            Memuat worker, antrean, artifact, runtime config, audit, dan cleanup...
          </p>
        </div>
        <span className="qa-skeleton-pill h-10 w-32" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {ADMIN_OPERABILITY_LOADING_STATS.map((item, index) => (
          <div
            key={item}
            className="qa-history-mini-card qa-skeleton-card qa-fade-up"
            style={{ animationDelay: `${40 + index * 45}ms` }}
          >
            <span className="qa-skeleton-line h-7 w-20" />
            <span className="qa-skeleton-line mt-3 h-3 w-28" />
          </div>
        ))}
      </div>

      <section className="qa-history-card rounded-2xl p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="qa-skeleton-pill h-9 w-9 rounded-lg" />
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">Health</h2>
          </div>
          <span className="qa-skeleton-pill h-6 w-24" />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {[0, 1].map((item) => (
            <div key={item} className="rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4">
              <span className="qa-skeleton-pill h-6 w-28" />
              <span className="qa-skeleton-line mt-3 h-3 w-full" />
              <span className="qa-skeleton-line mt-2 h-3 w-4/5" />
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <AdminOperabilityPanelLoading title="Worker & Queue" />
        <AdminOperabilityPanelLoading title="Runtime Config" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <AdminOperabilityPanelLoading title="Artifact Storage" />
        <AdminOperabilityPanelLoading title="Audit & Cleanup" />
      </div>
    </div>
  );
}

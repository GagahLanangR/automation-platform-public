const DASHBOARD_LOADING_STATS = ['passed', 'failed', 'pending', 'duration'] as const;
const DASHBOARD_LOADING_ROWS = ['row-1', 'row-2', 'row-3', 'row-4'] as const;
const DASHBOARD_LOADING_BARS = [30, 48, 36, 64, 44, 76, 52] as const;
const DASHBOARD_LOADING_ACTIVITY = ['activity-1', 'activity-2', 'activity-3', 'activity-4'] as const;

export function DashboardPanelsLoading() {
  return (
    <>
      <div className="qa-dashboard-grid-2">
        <section className="qa-panel qa-panel-chart qa-fade-up p-6" style={{ animationDelay: '220ms' }}>
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
                Eksekusi Test
              </h2>
              <p className="qa-section-subtitle mt-1 text-xs">Menyiapkan chart dashboard</p>
            </div>
            <span className="qa-skeleton-pill h-6 w-16" />
          </div>

          <div className="qa-skeleton-chart" aria-hidden="true">
            {DASHBOARD_LOADING_BARS.map((height, index) => (
              <span
                key={`${height}-${index}`}
                className="qa-skeleton-bar"
                style={{ height: `${height}%`, animationDelay: `${index * 80}ms` }}
              />
            ))}
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '280ms' }}>
          <div className="mb-5">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Skor kualitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">Menyiapkan distribusi status</p>
          </div>
          <div className="qa-ring-shell">
            <span className="qa-skeleton-ring" aria-hidden="true" />
            <span className="qa-skeleton-line h-3 w-36" />
          </div>
        </section>
      </div>

      <div className="qa-dashboard-grid-3">
        <section className="qa-panel qa-fade-up overflow-hidden p-6" style={{ animationDelay: '340ms' }}>
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Eksekusi Terbaru
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">Menyiapkan snapshot run</p>
          </div>
          <div className="space-y-4">
            {DASHBOARD_LOADING_ROWS.map((row) => (
              <div key={row} className="qa-skeleton-table-row">
                <span className="qa-skeleton-line h-4 w-2/5" />
                <span className="qa-skeleton-pill h-6 w-24" />
                <span className="qa-skeleton-line h-3 w-14" />
                <span className="qa-skeleton-line h-3 w-20" />
              </div>
            ))}
          </div>
        </section>

        <section className="qa-panel qa-fade-up p-6" style={{ animationDelay: '390ms' }}>
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-[var(--qa-text-main)]">
              Ringkasan aktivitas
            </h2>
            <p className="qa-section-subtitle mt-1 text-xs">Menyiapkan catatan aktivitas</p>
          </div>
          <div>
            {DASHBOARD_LOADING_ACTIVITY.map((item) => (
              <div key={item} className="qa-activity-item flex gap-3 py-3">
                <span className="qa-skeleton-avatar" />
                <div className="min-w-0 flex-1">
                  <span className="qa-skeleton-line h-3 w-11/12" />
                  <span className="qa-skeleton-line mt-2 h-2.5 w-28" />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

export function DashboardPageLoading() {
  return (
    <div
      className="qa-dashboard qa-dashboard-loading qa-fade-up relative min-h-[calc(100vh-3rem)] rounded-[30px] bg-[var(--qa-sage-50)] px-5 py-6 md:px-7 md:py-7 xl:px-8 xl:py-8 2xl:px-10"
      aria-busy="true"
    >
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan dashboard...
      </div>

      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Dashboard</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">
            Ringkasan kualitas
          </h1>
          <p className="qa-page-subtitle mt-1 text-sm">Memuat halaman dashboard...</p>
        </div>
      </div>

      <div className="qa-stats-grid">
        {DASHBOARD_LOADING_STATS.map((item, index) => (
          <article
            key={item}
            className="qa-stat-card qa-skeleton-card qa-fade-up p-5"
            style={{ animationDelay: `${40 + index * 50}ms` }}
          >
            <span className="qa-skeleton-pill h-10 w-10 rounded-[10px]" />
            <span className="qa-skeleton-line mt-5 h-7 w-24" />
            <span className="qa-skeleton-line mt-3 h-3 w-32" />
            <span className="qa-skeleton-line mt-6 h-2.5 w-full" />
            <span className="qa-skeleton-line mt-2 h-2.5 w-4/5" />
          </article>
        ))}
      </div>

      <DashboardPanelsLoading />
    </div>
  );
}

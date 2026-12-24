export function AdminReliabilityDashboardPageLoading() {
  return (
    <div className="qa-page-shell qa-font-sans">
      <div className="mb-6">
        <span className="qa-skeleton-line h-4 w-44" aria-hidden="true" />
        <span className="qa-skeleton-line mt-3 h-9 w-56" aria-hidden="true" />
        <span className="qa-skeleton-line mt-2 h-4 w-80 max-w-full" aria-hidden="true" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="qa-history-mini-card">
            <span className="qa-skeleton-line mb-3 h-8 w-20" aria-hidden="true" />
            <span className="qa-skeleton-line h-3 w-28" aria-hidden="true" />
          </div>
        ))}
      </div>
    </div>
  );
}

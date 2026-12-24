export default function Loading() {
  return (
    <div className="qa-dashboard-loading qa-fade-up space-y-6 p-4 sm:p-6 lg:p-8" aria-busy="true">
      <div className="qa-dashboard-loading-strip" role="status" aria-live="polite">
        <span className="qa-loading-pulse-dot" aria-hidden="true" />
        Menyiapkan Super Admin Control Center...
      </div>
      <div>
        <div className="qa-section-eyebrow">Super Admin</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
          Control Center
        </h1>
        <p className="mt-2 text-sm text-[var(--qa-text-sub)]">Memuat workspace health dan quota...</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="qa-history-mini-card qa-skeleton-card">
            <span className="qa-skeleton-line h-7 w-20" />
            <span className="qa-skeleton-line mt-3 h-3 w-28" />
          </div>
        ))}
      </div>
      <section className="qa-history-card rounded-2xl p-4">
        <span className="qa-skeleton-line h-5 w-44" />
        <div className="mt-4 rounded-xl border border-[var(--qa-sage-100)]">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0 lg:grid-cols-4">
              <span className="qa-skeleton-line h-4 w-40" />
              <span className="qa-skeleton-pill h-6 w-20" />
              <span className="qa-skeleton-line h-4 w-24" />
              <span className="qa-skeleton-pill h-8 w-28" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

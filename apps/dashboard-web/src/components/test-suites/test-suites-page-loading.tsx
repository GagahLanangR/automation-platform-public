export function TestSuitesPageLoading() {
  return (
    <div className="qa-test-suites-page qa-fade-up" aria-busy="true">
      <div className="qa-topbar">
        <div>
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Daftar Test</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Daftar Test Siap Jalan</h1>
          <p className="qa-page-subtitle mt-1 text-sm">Menyiapkan daftar test...</p>
        </div>
      </div>

      <div className="qa-history-summary-grid">
        {['saved-tests', 'tests', 'last-run', 'env'].map((item) => (
          <div key={item} className="qa-history-mini-card qa-skeleton-card">
            <div className="qa-history-mini-value">--</div>
            <div className="qa-history-mini-label">Memuat</div>
          </div>
        ))}
      </div>

      <div className="qa-test-suites-layout">
        <section className="qa-history-list-shell">
          <div className="qa-scenarios-empty-row">Menyiapkan daftar test...</div>
        </section>
        <section className="qa-panel qa-test-suites-side-panel p-5">
          <div className="qa-scenarios-empty-row">Menyiapkan form daftar test...</div>
        </section>
      </div>
    </div>
  );
}
